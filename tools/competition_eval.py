"""Two-human, locked-PDF evaluation helper; never generates human labels."""
from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
PDFS = ROOT.parent / "pdf"
CASES = ROOT / "tests" / "competition_cases.json"
OUTPUT = ROOT / "outputs" / "competition_v3"
CODE = [ROOT / name for name in (
    "app.py", "claim_guard.py", "task_workflow.py",
    "document_structure.py", "inline_pdf.py",
)]


def digest(path):
    checksum = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            checksum.update(block)
    return checksum.hexdigest()


def cases():
    data = json.loads(CASES.read_text(encoding="utf-8"))
    if len(data) != 10 or len({row["id"] for row in data}) != 10:
        raise ValueError("必须恰好锁定十道不重复的题")
    for row in data:
        if not row["pdfs"] or any(not (PDFS / name).is_file() for name in row["pdfs"]):
            raise ValueError("PDF 文件缺失：" + row["id"])
    return data


def snapshot():
    items = cases()
    return {
        "status": "human_labels_pending", "cases_sha256": digest(CASES),
        "pdf_sha256": {name: digest(PDFS / name)
                       for row in items for name in row["pdfs"]},
        "code_sha256": {p.name: digest(p) for p in CODE},
        "note": "改动代码或 PDF 后须建立新版本；不复用旧轮标注分数",
    }


def lock():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    path = OUTPUT / "lock.json"
    if path.exists():
        raise ValueError("已封存，不覆盖；要开新轮请换输出目录")
    path.write_text(json.dumps(snapshot(), ensure_ascii=False, indent=2),
                    encoding="utf-8")
    for name in ("rater_a", "rater_b", "adjudicator"):
        template = {"reviewer": "", "cases": [{
            "id": row["id"], "answerable": None,
            "gold_pages_by_pdf": {pdf: [] for pdf in row["pdfs"]},
            "gold_anchors_by_pdf": {pdf: [] for pdf in row["pdfs"]},
            "fact_review": None, "notes": "",
        } for row in cases()]}
        (OUTPUT / (name + ".json")).write_text(
            json.dumps(template, ensure_ascii=False, indent=2), encoding="utf-8")
    print("10 题与 PDF/代码哈希已封存；三份人工标签为空，未生成任何真值或成绩")


def verify():
    recorded = json.loads((OUTPUT / "lock.json").read_text(encoding="utf-8"))
    fresh = snapshot()
    if any(fresh[key] != recorded[key] for key in
           ("cases_sha256", "pdf_sha256", "code_sha256")):
        raise ValueError("PDF/题目/代码哈希变化；不得沿用旧封存结果")
    return recorded


def collect():
    verify()
    import app  # read-only retrieval; never invoke ingest, model or download
    database = ROOT / "data" / "papers.sqlite3"
    with sqlite3.connect(f"file:{database.as_posix()}?mode=ro", uri=True) as conn:
        rows = conn.execute("SELECT id,filename,status FROM papers").fetchall()
    lookup = {filename: pid for pid, filename, status in rows if status == "ready"}
    samples = []
    for case in cases():
        ids = [lookup.get(name) for name in case["pdfs"]]
        entry = {"id": case["id"], "kind": case["kind"], "question": case["question"],
                 "status": "not_run", "pdfs": case["pdfs"], "evidence": [],
                 "model_answer": None, "model_status": "not_requested",
                 "reason": ""}
        if any(pid is None for pid in ids):
            entry["reason"] = "本地库未导入全部指定 PDF；不自动下载或解析，也不把缺失当拒答"
        elif len(ids) == 1:
            entry["status"] = "retrieval_candidates"
            hits = app.overview_evidence(ids[0]) if case["kind"] in ("fact", "ocr") \
                and app.is_author_question(case["question"]) else \
                app.retrieve(case["question"], ids[0], limit=3)
            entry["evidence"] = [{
                "pdf": case["pdfs"][0], "page_no": hit["page_no"],
                "chunk_id": hit["chunk_id"], "excerpt": hit["content"][:260],
            } for hit in hits]
        else:
            entry["status"] = "comparison_candidates"
            output = app.compare_papers(case["question"], ids)
            for pdf, row in zip(case["pdfs"], output["rows"]):
                entry["evidence"].extend({
                    "pdf": pdf, "page_no": hit["page_no"],
                    "chunk_id": hit["chunk_id"], "excerpt": hit["content"][:260],
                } for hit in row["evidence"])
        samples.append(entry)
    output = OUTPUT / "predictions.json"
    output.write_text(json.dumps(samples, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"仅记录本地证据候选 {len(samples)} 题；模型答案未运行，人工真值未生成：{output}")


def report():
    verify()
    a, b, judge = [
        json.loads((OUTPUT / (name + ".json")).read_text(encoding="utf-8"))
        for name in ("rater_a", "rater_b", "adjudicator")
    ]
    if not a["reviewer"] or not b["reviewer"] or a["reviewer"] == b["reviewer"]:
        raise ValueError("需要两名不同的真实评审人独立签名")
    adjudicator = judge.get("reviewer")
    rows = [json.loads((OUTPUT / "predictions.json").read_text(encoding="utf-8"))]
    predictions = {row["id"]: row for row in rows[0]}
    by = [{row["id"]: row for row in annotator["cases"]}
          for annotator in (a, b, judge)]
    totals = {"evidence_hit": [0, 0], "fact_correct": [0, 0],
              "wrong_answer_rejected": [0, 0], "comparison_correct": [0, 0],
              "ocr_correct": [0, 0], "graph_error": [0, 0]}
    conflicts, pending, failures = [], [], []
    valid_reviews = {None, "correct", "incorrect", "partial",
                     "correct_refusal", "uncertain"}
    for case in cases():
        key = case["id"]
        left, right = by[0].get(key), by[1].get(key)
        if not left or not right or left.get("answerable") not in (True, False) \
                or right.get("answerable") not in (True, False) \
                or left.get("fact_review") not in valid_reviews \
                or right.get("fact_review") not in valid_reviews:
            pending.append(key); continue
        fields = ("answerable", "gold_pages_by_pdf", "gold_anchors_by_pdf",
                  "fact_review")
        if any(left.get(field) != right.get(field) for field in fields):
            if not adjudicator or adjudicator in (a["reviewer"], b["reviewer"]) \
                    or not by[2].get(key) \
                    or by[2][key].get("answerable") not in (True, False):
                conflicts.append(key); continue
            gold = by[2][key]
        else:
            gold = left
        prediction = predictions.get(key)
        if not prediction or prediction["status"] == "not_run":
            pending.append(key); continue
        if gold["answerable"]:
            pages = gold.get("gold_pages_by_pdf") or {}
            if not all(pages.get(pdf) for pdf in case["pdfs"]):
                pending.append(key); continue
            actual = {(hit["pdf"], hit["page_no"]) for hit in prediction["evidence"]}
            matched = all(any((pdf, page) in actual for page in pages[pdf])
                          for pdf in case["pdfs"])
            totals["evidence_hit"][1] += 1
            totals["evidence_hit"][0] += int(matched)
            if not matched:
                failures.append({"id": key, "reason": "未命中全部金标准 PDF 物理页"})
        answer = prediction.get("model_answer")
        if answer is not None and gold.get("fact_review") not in (None, "uncertain"):
            metric = ("comparison_correct" if case["kind"] == "comparison"
                      else "ocr_correct" if case["kind"] == "ocr"
                      else "fact_correct")
            totals[metric][1] += 1
            totals[metric][0] += int(gold["fact_review"] == "correct")
            if gold["fact_review"] == "incorrect":
                totals["wrong_answer_rejected"][1] += 1
                totals["wrong_answer_rejected"][0] += int(
                    prediction["model_status"] == "rejected")
                failures.append({"id": key, "reason": "人类标记事实错误"})
    result = {"case_count": len(cases()), "raters": [a["reviewer"], b["reviewer"]],
              "conflicts": conflicts, "pending": sorted(set(pending)),
              "failure_examples": failures, "metrics": {
                  key: {"numerator": value[0], "denominator": value[1],
                        "rate": value[0]/value[1] if value[1] else None}
                  for key, value in totals.items()},
              "note": "没有真人双盲标签/模型输出时指标为 null；未测图谱错误率不可混填"}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=("lock", "verify", "collect", "report"))
    args = parser.parse_args()
    try:
        {"lock": lock, "verify": lambda: print(json.dumps(
            verify(), ensure_ascii=False, indent=2)),
         "collect": collect, "report": report}[args.command]()
    except (OSError, ValueError, sqlite3.Error) as exc:
        sys.exit("评测暂停：" + str(exc))

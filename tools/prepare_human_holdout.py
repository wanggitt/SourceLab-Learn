"""Freeze a *fresh*, unlabeled real-PDF evaluation set before opening candidates.

Reads only local paper metadata and PDF file hashes; never calls compare/retrieve
or writes gold answers.  The output is an ignored local preregistration, not
proof that any human has taken part.  Run once, preserve the output hash, invite
two independent humans to annotate using the site's blind review.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "papers.sqlite3"
OUTPUT = ROOT / "outputs" / "human-holdout" / "preregistration.json"
PAIRS = (
    {
        "id": "nmta",
        "question": "neural machine translation attention alignment",
        "paper_ids": ("114564fbffba42", "3f0ac95be51141"),
        "stratum": "two related NMT papers; both must be read independently",
    },
    {
        "id": "reading",
        "question": "memory mechanisms for machine reading",
        "paper_ids": ("34f124e23ae740", "70fe64ae336742"),
        "stratum": "machine-reading paper plus broader LLM paper; absence must be verified",
    },
    {
        "id": "generation",
        "question": "sequence generation and recurrent neural networks",
        "paper_ids": ("114564fbffba42", "34f124e23ae740"),
        "stratum": "cross-task sequence-model comparison; no automatic claims",
    },
)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def build_manifest(db_path: Path = SOURCE, project: Path = ROOT) -> dict:
    if not db_path.is_file():
        raise ValueError("本地论文库不存在；不要从未核实 PDF 臆造评测")
    listed = sorted({pid for pair in PAIRS for pid in pair["paper_ids"]})
    if any(len(pair["paper_ids"]) != 2 or pair["paper_ids"][0] == pair["paper_ids"][1]
           for pair in PAIRS):
        raise ValueError("评测组合必须两篇不同论文")
    with sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT id,filename,title,arxiv_id,version,filepath,pages,status,ocr_pages "
            "FROM papers WHERE id IN (" + ",".join("?" * len(listed)) + ")",
            listed,
        ).fetchall()
    catalog = {row["id"]: row for row in rows}
    if set(catalog) != set(listed):
        raise ValueError("冻结样本缺少已导入的真实 PDF；不进行后续评测")
    papers = []
    for pid in listed:
        row = catalog[pid]
        pdf = Path(row["filepath"])
        if row["status"] != "ready" or not pdf.is_file():
            raise ValueError(f"评测论文未解析或 PDF 不存在：{pid}")
        actual_pages = len(PdfReader(pdf).pages)
        if actual_pages != row["pages"]:
            raise ValueError(f"数据库页数与源 PDF 物理页数不一致：{pid}")
        papers.append({
            "paper_id": pid, "title": row["title"],
            "filename": row["filename"], "arxiv_id": row["arxiv_id"],
            "version": row["version"], "pages": actual_pages,
            "ocr_pages": row["ocr_pages"], "pdf_sha256": sha256_file(pdf),
        })
    app = project / "app.py"
    frontend = project / "static" / "app.js"
    evaluator = project / "tests" / "method_matrix_eval.py"
    return {
        "schema": "sourcelab-human-holdout-prereg-v1",
        "created_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "pilot_exclusion": ["e9f351c7565142", "4f53aa8ccd0843"],
        "no_predictions_observed": "manifest builder reads only metadata and PDFs; no candidate API call",
        "baseline_file_sha256": {
            str(path.relative_to(project)): sha256_file(path)
            for path in (app, frontend, evaluator)
        },
        "questions": [
            {**pair, "paper_ids": list(pair["paper_ids"])}
            for pair in PAIRS
        ],
        "papers": papers,
        "gold": None,
        "candidate_labels": None,
        "human_completed": False,
        "note": ("仅预注册题目与原 PDF/代码哈希，绝未填答案；不保证样本随机或代表性。"
                 "先经两位真人互不参照、依照盲标协议填写，然后真人第三人裁决分歧。"),
    }


def freeze(db_path: Path = SOURCE, project: Path = ROOT,
           output: Path = OUTPUT) -> Path:
    manifest = build_manifest(db_path, project)
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        raise FileExistsError("预注册文件已存在：拒绝覆盖；如需新一轮须选择新目录并注明原因")
    data = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    with output.open("xb") as handle:
        handle.write(data)
    print(json.dumps({
        "path": str(output), "manifest_sha256": hashlib.sha256(data).hexdigest(),
        "question_count": len(manifest["questions"]),
        "paper_count": len(manifest["papers"]), "human_completed": False,
        "warning": "尚未征集真人，禁止宣传正确率",
    }, ensure_ascii=False, indent=2))
    return output


def verify_preregistration(manifest_path: Path = OUTPUT, db_path: Path = SOURCE,
                           project: Path = ROOT) -> dict:
    """Read-only check of source artifacts and code without looking at labels."""
    content = manifest_path.read_bytes()
    manifest = json.loads(content)
    if (manifest.get("schema") != "sourcelab-human-holdout-prereg-v1"
        or manifest.get("human_completed") is not False
        or manifest.get("gold") is not None
        or manifest.get("candidate_labels") is not None):
        raise ValueError("预注册文件含真值或候选信息；必须保持无标注")
    if len(manifest.get("questions", [])) != 3 or len(manifest.get("papers", [])) != 4:
        raise ValueError("预注册样本大小改变；不应静默替换问题或 PDF")
    expected_pairs = [
        {**entry, "paper_ids": list(entry["paper_ids"])} for entry in PAIRS
    ]
    if manifest["questions"] != expected_pairs:
        raise ValueError("预注册题目或论文 ID 被修改")
    current_code = {
        str(path.relative_to(project)): sha256_file(path)
        for path in (project / "app.py", project / "static" / "app.js",
                     project / "tests" / "method_matrix_eval.py")
    }
    if current_code != manifest["baseline_file_sha256"]:
        raise ValueError("冻结后的算法、界面或评分器代码已变；需记录新版本并另建评测")
    if not db_path.is_file():
        raise ValueError("本地论文库不存在")
    with sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True) as conn:
        papers = {
            row[0]: Path(row[1]) for row in conn.execute(
                "SELECT id,filepath FROM papers WHERE id IN ("
                + ",".join("?" * len(manifest["papers"])) + ")",
                [item["paper_id"] for item in manifest["papers"]],
            )
        }
    for item in manifest["papers"]:
        path = papers.get(item["paper_id"])
        if path is None or not path.is_file() or sha256_file(path) != item["pdf_sha256"]:
            raise ValueError(f"评测 PDF 已变化或缺失：{item['paper_id']}")
        if len(PdfReader(path).pages) != item["pages"]:
            raise ValueError(f"评测 PDF 物理页数不一致：{item['paper_id']}")
    return {
        "manifest_sha256": hashlib.sha256(content).hexdigest(),
        "questions": len(manifest["questions"]),
        "papers": len(manifest["papers"]),
        "baseline_locked": True,
        "pdf_files_unchanged": True,
        "human_completed": False,
        "warning": "仅核对预注册文件、代码和 PDF 哈希；没有真人标注或准确率",
    }


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["verify"]:
        print(json.dumps(verify_preregistration(), ensure_ascii=False, indent=2))
    elif sys.argv[1:] == ["freeze-new"]:
        path = ROOT / "outputs" / "human-holdout-v2" / "preregistration.json"
        print(json.dumps({
            "path": str(freeze(output=path)),
            "message": "新代码版本独立封存；旧 human-holdout 不覆盖",
        }, ensure_ascii=False, indent=2))
    elif sys.argv[1:] == ["verify-new"]:
        path = ROOT / "outputs" / "human-holdout-v2" / "preregistration.json"
        print(json.dumps(verify_preregistration(manifest_path=path),
                         ensure_ascii=False, indent=2))
    elif sys.argv[1:]:
        raise SystemExit("用法: python tools/prepare_human_holdout.py [verify|freeze-new|verify-new]")
    else:
        freeze()

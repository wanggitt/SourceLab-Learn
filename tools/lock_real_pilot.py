"""Freeze two agent-first PDF labels before revealing baseline candidates.

Only reads a two-paper subset of the production SQLite, never writes it.
Outputs go under ignored outputs/real-paper-pilot/ (one isolated DB per rater).
DO NOT call the resulting machine labels a human gold standard.
"""
import argparse
import hashlib
import json
import re
import sqlite3
import sys
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app

IDS = ("e9f351c7565142", "4f53aa8ccd0843")
QUESTION = "layer normalization neural network training"
OUTPUT = ROOT / "outputs" / "real-paper-pilot"
GOLD = ROOT / "tests" / "human_eval"


def validate_anchor(paper, page_no, anchor):
    reader = PdfReader(paper)
    if page_no > len(reader.pages):
        raise ValueError(f"超出 PDF 物理页码：{paper.name} p.{page_no}")
    text = reader.pages[page_no - 1].extract_text() or ""
    normalize = lambda part: re.sub(r"\s+", " ", part).strip().casefold()
    if normalize(anchor) not in normalize(text):
        raise ValueError(f"金标短语不在原始 PDF 所标物理页：{paper.name} p.{page_no}: {anchor!r}")


def gold_for_agent(rater):
    filename = GOLD / f"pilot_rater_{rater.lower()}_gold.json"
    original = filename.read_bytes()
    dataset = json.loads(original)
    if (dataset.get("question") != QUESTION or dataset.get("papers") != list(IDS)
        or dataset.get("reviewer") != f"agent-rater-{rater}"
        or dataset.get("machine_generated") is not True
        or dataset.get("not_human_ground_truth") is not True):
        raise ValueError("标注的题目、论文顺序、代理声明或盲标身份不匹配")
    expected = {(dim, pid) for dim in ("problem", "input", "method", "objective",
                                       "experiment", "limitation") for pid in IDS}
    gold = dataset.get("gold")
    if not isinstance(gold, list) or len(gold) != 12:
        raise ValueError("金标必须完整覆盖 12 个论文×维度格")
    seen = set()
    paths = {}
    with sqlite3.connect(f"file:{app.DB_FILE.resolve().as_posix()}?mode=ro",
                         uri=True) as src:
        for row in src.execute("SELECT id,filepath FROM papers WHERE id IN (?,?)", IDS):
            paths[row[0]] = Path(row[1])
    if set(paths) != set(IDS):
        raise ValueError("原始数据库缺少指定真实论文")
    for item in gold:
        key = item.get("dimension"), item.get("paper_id")
        if key not in expected or key in seen:
            raise ValueError("金标维度/论文缺失或重复")
        seen.add(key)
        label = item.get("gold_presence")
        if label not in ("present", "absent", "uncertain"):
            raise ValueError("不允许未标注或非标准标签")
        if label == "present":
            validate_anchor(paths[key[1]], item["gold_page_no"], item["gold_anchor"])
        elif item.get("gold_page_no") is not None or item.get("gold_anchor") not in ("", None):
            raise ValueError("无证据或无法判断的格子不能附伪造金标页")
    return gold, hashlib.sha256(original).hexdigest(), paths


def copy_subset(target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        raise ValueError("隔离评测库已存在；拒绝覆盖已揭示候选的数据")
    original = app.DATA, app.FILES, app.DB_FILE
    app.DATA = target.parent
    app.FILES = app.DATA / "uploads"
    app.DB_FILE = target
    try:
        app.init_db()
        with sqlite3.connect(f"file:{original[2].resolve().as_posix()}?mode=ro",
                             uri=True) as src, app.db() as dst:
            src.row_factory = sqlite3.Row
            paper_columns = [r["name"] for r in src.execute("PRAGMA table_info(papers)")]
            paper_sql = ("INSERT INTO papers (" + ",".join(paper_columns) + ") VALUES ("
                         + ",".join("?" * len(paper_columns)) + ")")
            for pid in IDS:
                row = src.execute("SELECT * FROM papers WHERE id=? AND status='ready'",
                                  (pid,)).fetchone()
                if row is None:
                    raise ValueError(f"论文尚未解析完成：{pid}")
                dst.execute(paper_sql, tuple(row[name] for name in paper_columns))
                for chunk in src.execute(
                    "SELECT id,paper_id,page_no,content FROM chunks WHERE paper_id=? ORDER BY id",
                    (pid,),
                ):
                    dst.execute(
                        "INSERT INTO chunks(id,paper_id,page_no,content) VALUES(?,?,?,?)",
                        tuple(chunk),
                    )
                    dst.execute(
                        "INSERT INTO chunks_fts(rowid,paper_id,page_no,content) VALUES(?,?,?,?)",
                        tuple(chunk),
                    )
    finally:
        app.DATA, app.FILES, app.DB_FILE = original


def lock(rater):
    gold, digest, papers = gold_for_agent(rater)
    directory = OUTPUT / rater.lower()
    target = directory / "pilot.sqlite3"
    copy_subset(target)
    prior = app.DATA, app.FILES, app.DB_FILE
    app.DATA, app.FILES, app.DB_FILE = directory, directory / "uploads", target
    try:
        session = app.start_blind_comparison(QUESTION, list(IDS))
        revealed = app.reveal_blind_comparison(
            session["id"], [
                {key: item[key] for key in (
                    "dimension", "paper_id", "gold_presence", "gold_page_no", "gold_anchor"
                )} for item in gold
            ],
        )
    finally:
        app.DATA, app.FILES, app.DB_FILE = prior
    metadata = {
        "rater": rater,
        "machine_generated": True, "not_human_ground_truth": True,
        "gold_sha256_before_reveal": digest,
        "paper_pdf_sha256": {
            pid: hashlib.sha256(papers[pid].read_bytes()).hexdigest() for pid in IDS
        },
        "session": session["id"], "database": str(target),
        "gold_anchor_check": "12 PDF physical pages checked with pypdf",
    }
    (directory / "locked-reveal.json").write_text(
        json.dumps({"metadata": metadata, **revealed}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(json.dumps({
        "reveal": str(directory / "locked-reveal.json"),
        "database": str(target), "session": session["id"],
        "candidates": sum(len(cell["candidates"]) for dim in revealed["comparison"]["matrix"]
                          for cell in dim["cells"]),
        "gold_sha256": digest,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rater", choices=("A", "B"))
    lock(parser.parse_args().rater)

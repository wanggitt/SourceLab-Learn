"""Uncut offline demo for the competition defense: two-paper comparison."""
from __future__ import annotations

import json
import sys
import tempfile
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app


def main():
    # Audit events are writes; run the demonstration against a disposable
    # database copy so the live user's history is never mutated.
    temp = tempfile.TemporaryDirectory(prefix="sourcelab-demo-")
    app.DATA = Path(temp.name)
    app.FILES = app.DATA / "uploads"
    app.DB_FILE = app.DATA / "papers.sqlite3"
    shutil.copy2(ROOT / "data" / "papers.sqlite3", app.DB_FILE)
    ready = [row for row in app.papers() if row["status"] == "ready"][:2]
    if len(ready) < 2:
        print(json.dumps({
            "status": "needs_input",
            "message": "请先导入并解析至少两篇论文；演示不会自动下载。",
        }, ensure_ascii=False, indent=2))
        return
    result = app.run_research_task(
        "比较两篇论文的方法差异；分别给出每篇原文证据，并指出无法判断项",
        [row["id"] for row in ready],
        use_model=False,
    )
    print(json.dumps({
        "papers": [{"id": row["id"], "title": row["title"]} for row in ready],
        "status": result["status"],
        "state_trace": result.get("state_trace", []),
        "steps": result["plan"],
        "per_paper_evidence": [
            {
                "title": row.get("title"),
                "pages": sorted({hit["page_no"] for hit in row["evidence"]}),
                "evidence_count": len(row["evidence"]),
                "cannot_answer": (
                    "该篇没有候选证据，不能断言论文未讨论"
                    if not row["evidence"] else
                    "观点、差异方向与强弱仍需人工核对"
                ),
            }
            for row in result["results"][0]["data"]["rows"]
        ] if result["results"] and result["results"][0]["data"] else [],
        "note": (
            "离线演示未调用模型、未下载、未付费；展示的是白名单工具、"
            "证据页码和无法判断项，不展示模型私有思维链。"
        ),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

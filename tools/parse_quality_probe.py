"""Read-only extraction probe; not a claim of accuracy without human boxes."""
import json
import sys
import time
from pathlib import Path
try:
    import resource
except ImportError:
    resource = None

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PDFS = ROOT.parent / "pdf"
EXAMPLES = {
    "vector_two_column": "1706.03762v7.pdf",
    "scanned": "1706.03762v1_img.pdf",
    "long_textbook": "UnderstandingDeepLearning_02_09_26_C.pdf",
}


def main():
    results = []
    for name, filename in EXAMPLES.items():
        path = PDFS / filename
        if not path.is_file():
            results.append({"kind": name, "status": "missing_pdf"})
            continue
        start = time.perf_counter()
        try:
            reader = PdfReader(path)
            total = len(reader.pages)
            samples = sorted({1, min(3, total), max(1, total // 2), total})
            pages = []
            for no in samples:
                started = time.perf_counter()
                text = reader.pages[no - 1].extract_text() or ""
                pages.append({"physical_page": no, "text_characters": len(text),
                              "text_empty": not bool(text.strip()),
                              "seconds": round(time.perf_counter() - started, 3),
                              "formula_verified": False,
                              "table_cells_verified": False})
            results.append({
                "kind": name, "pdf": filename, "physical_pages": total,
                "sampled_pages": pages, "seconds": round(time.perf_counter() - start, 3),
                "status": "text_probe_only",
            })
        except (OSError, ValueError) as exc:
            results.append({"kind": name, "status": "error",
                            "error": type(exc).__name__})
    try:
        # Windows does not supply the POSIX resource module; keep unknown.
        memory = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss if resource else None
    except (AttributeError, OSError):
        memory = None
    print(json.dumps({"sources": results, "peak_rss_platform_units": memory,
                      "note": ("只读抽样与耗时；不是 OCR 成功率、数学公式精度或 Docling 对比。"
                               "扫描页空文本不证明缺少内容；人工须对照整页图。")},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

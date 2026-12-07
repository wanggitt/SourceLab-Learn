"""A selectable text layer aligned to a rasterized original PDF page.

Annotations are browser overlays, never modifications to the source PDF.
"""

import io
import math


def _page(path, page_no):
    import pymupdf

    doc = pymupdf.open(str(path))
    try:
        if page_no < 1 or page_no > len(doc):
            raise ValueError("PDF 页码不存在")
        page = doc[page_no - 1]
        width, height = page.rect.width, page.rect.height
        if (not 30 <= width <= 2000 or not 30 <= height <= 2500
                or width * height > 2_000_000 or page.rotation):
            raise ValueError("此 PDF 页面尺寸或旋转角度不支持原位翻译，请使用原生 PDF 阅读器")
        return doc, page, width, height
    except Exception:
        doc.close()
        raise


def page_text_layer(path, page_no, ocr_lines=()):
    doc, page, width, height = _page(path, page_no)
    try:
        lines = []
        for block in page.get_text("dict")["blocks"]:
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    text = span.get("text", "").strip()
                    box = span.get("bbox", ())
                    if not text or len(box) != 4 or len(lines) >= 2500:
                        continue
                    x0, y0, x1, y1 = map(float, box)
                    if not all(math.isfinite(v) for v in (x0, y0, x1, y1)):
                        continue
                    if x0 < 0 or y0 < 0 or x1 > width or y1 > height or x1 <= x0 or y1 <= y0:
                        continue
                    lines.append({"text": text, "x": x0 / width, "y": y0 / height,
                                  "w": (x1 - x0) / width, "h": (y1 - y0) / height})
        origin = "pdf_text"
        if not lines:
            for row in list(ocr_lines)[:1500]:
                x0, y0, x1, y1 = (float(row[k]) for k in ("x0", "y0", "x1", "y1"))
                if (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1
                        and row["content"].strip()):
                    lines.append({"text": row["content"][:500], "x": x0, "y": y0,
                                  "w": x1 - x0, "h": y1 - y0})
            origin = "ocr" if lines else "none"
        return {"page": page_no, "width": width, "height": height,
                "origin": origin, "spans": lines}
    finally:
        doc.close()


def page_png(path, page_no):
    import pymupdf

    doc, page, width, height = _page(path, page_no)
    try:
        scale = min(1.7, 1700 / width, 2200 / height)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
        return pix.tobytes("png")
    finally:
        doc.close()

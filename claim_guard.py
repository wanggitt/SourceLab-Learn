"""Selective, rule-only claim audit. Never presents heuristics as entailment."""

from __future__ import annotations

import re

_CITATION = re.compile(r"\[(\d+)\]")
_NUMBER = re.compile(r"(?<![A-Za-z\d])\d+(?:\.\d+)?\s*(?:%|％|percent|百分点)?", re.I)
_DIRECTION = {
    "increase": re.compile(r"提高|提升|增加|更快|快了?\s*\d|加速|增长|上升|\bfaster\b|\bquicker\b|\bhigher\b|\bimprov(?:e|ed|ement)\b|\bincreas(?:e|ed)\b", re.I),
    "decrease": re.compile(r"下降|降低|减少|更慢|慢了?\s*\d|减速|变差|\bslower\b|\blower\b|\bdecreas(?:e|ed)\b|\breduc(?:e|ed)\b", re.I),
}
_UNITS = {
    "percent": re.compile(r"%|％|\bpercent(?:age)?\b|百分(?:比|点)?"),
    "gpu": re.compile(r"\bGPUs?\b|显卡", re.I),
    "tpu": re.compile(r"\bTPUs?\b", re.I),
    "seconds": re.compile(r"\b(?:second|sec|s)\b|秒", re.I),
    "bleu": re.compile(r"\bBLEU\b", re.I),
}
_REFERENCE_ONLY = re.compile(r"(?i)^\s*(?:references|bibliography|参考文献)\s*$", re.M)
_ACTION = re.compile(r"\b(?:used|trained|achieved|outperform(?:ed|s)?|"
                     r"report(?:ed|s)?|improv(?:ed|es)?|reduc(?:ed|es)?)\b|"
                     r"使用|训练|达到|优于|报告|提高|降低|减少")


def _sentences(text):
    for part in re.split(r"(?:\n+|[。！？!?]+|\.(?!\d)(?:\s+|$))", text):
        line = part.strip().lstrip("#*- \t").strip()
        if line and not re.fullmatch(
            r"(?i)(?:answer|summary|答复|结论|模型架构|"
            r"方法架构|架构概述|model architecture)\s*[:：]?",
            re.sub(r"\*+", "", line),
        ):
            yield line


def _near_number(text, number):
    match = re.search(r"(?<!\d)" + re.escape(number) + r"(?!\d)", text)
    return text[max(0, match.start()-110):match.end()+110] if match else ""


def audit_answer_claims(answer, evidence):
    """Return claim-level checks; 'supported' here means *literal* only.

    An unknown semantic paraphrase is marked needs_review and cannot be
    silently promoted to a verified academic fact. No model judges itself.
    """
    records = []
    for line in _sentences(answer):
        indexes = [int(x) for x in _CITATION.findall(line)]
        claim = _CITATION.sub("", line).strip()
        sources = [
            evidence[i-1] for i in indexes
            if 1 <= i <= len(evidence) and isinstance(evidence[i-1], dict)
        ]
        record = {"claim": claim[:350], "citation_ids": indexes,
                  "sources": [
                      {"paper_id": s.get("paper_id"), "page_no": s.get("page_no"),
                       "chunk_id": s.get("chunk_id")} for s in sources
                  ], "status": "needs_review", "reason": "改写语义尚未经过独立人工核对",
                  "who": "", "numbers": _NUMBER.findall(claim)[:10],
                  "units": [key for key, pattern in _UNITS.items()
                            if pattern.search(claim)],
                  "direction": [key for key, pattern in _DIRECTION.items()
                                if pattern.search(claim)],
                  "action": _ACTION.findall(claim)[:8]}
        if not sources:
            record.update(status="rejected", reason="缺少该句对应的有效 PDF 来源")
            records.append(record)
            continue
        for source in sources:
            title = str(source.get("title") or "")
            if title and title.lower() in claim.lower():
                record["who"] = title
                break
        source_texts = [str(s.get("content") or "") for s in sources]
        if _REFERENCE_ONLY.search("\n".join(source_texts)):
            source_texts = [
                _REFERENCE_ONLY.split(text, 1)[0] for text in source_texts
            ]
        digits = re.findall(r"\d+(?:\.\d+)?", claim)
        inconsistent = ""
        for number in digits:
            candidates = [_near_number(src, number) for src in source_texts]
            candidates = [window for window in candidates if window]
            if not candidates:
                inconsistent = f"数值 {number} 未在该句来源中定位"
                break
            units = record["units"]
            if units and not any(
                all(_UNITS[unit].search(window) for unit in units)
                for window in candidates
            ):
                inconsistent = f"数值 {number} 的单位／指标与原文邻近内容不符"
                break
            directions = record["direction"]
            if len(directions) == 1 and not any(
                _DIRECTION[directions[0]].search(window)
                for window in candidates
            ):
                opposite = "decrease" if directions[0] == "increase" else "increase"
                inconsistent = (
                    f"数值 {number} 的比较方向与原文相反"
                    if any(_DIRECTION[opposite].search(window) for window in candidates)
                    else f"数值 {number} 的比较方向在原文中未获支持"
                )
                break
        if inconsistent:
            record.update(status="rejected", reason=inconsistent)
        elif any(claim.casefold() in src.casefold() for src in source_texts):
            record.update(status="literal", reason="该句文字可在来源直接定位；语义仍需人工核对")
        elif re.search(r"(?:提到|提及|讨论)(?:了)?\s*([A-Za-z][\w-]{3,})"
                       r"|(?:mentions?|discuss(?:es|ed)?)\s+([A-Za-z][\w-]{3,})", claim, re.I):
            found = re.search(
                r"(?:提到|提及|讨论)(?:了)?\s*([A-Za-z][\w-]{3,})"
                r"|(?:mentions?|discuss(?:es|ed)?)\s+([A-Za-z][\w-]{3,})", claim, re.I,
            )
            term = found.group(1) or found.group(2)
            if any(re.search(r"\b" + re.escape(term) + r"\b", src, re.I)
                   for src in source_texts):
                record.update(status="literal",
                              reason="仅核对该术语出现在来源；不证明其他推断")
        records.append(record)
    failures = [row for row in records if row["status"] != "literal"]
    return {"claims": records, "accepted": bool(records) and not failures,
            "warning": ("；".join(
                f"第{i+1}句：{row['reason']}" for i, row in enumerate(records)
                if row["status"] != "literal"
            )[:500] if failures else ""),
            "note": "仅字面定位及数值／单位／方向规则；不能替代人类语义真值"}

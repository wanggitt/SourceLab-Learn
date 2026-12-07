"""Deterministic, inspectable task routing; no fictional agent reasoning."""

from __future__ import annotations

import re
import json

MODEL_TOOLS = frozenset({
    "retrieve", "compare_papers", "version_comparison",
    "future_work", "citation_graph",
})

def retry_query(instruction, title=""):
    """One bounded local lexical rewrite; original intent and scope retained."""
    if not isinstance(instruction, str):
        return ""
    words = [
        word.lower() for word in re.findall(r"[A-Za-z][A-Za-z0-9-]{3,}", title or "")
        if word.lower() not in {"paper", "study", "using", "with", "from", "this"}
    ][:3]
    if re.search(r"方法|架构|模型|method|architecture", instruction, re.I):
        words.extend(("method", "model"))
    elif re.search(r"实验|结果|experiment|result", instruction, re.I):
        words.extend(("experiment", "results"))
    if not words:
        return ""
    return " ".join(dict.fromkeys(words))[:120]


def bounded_evidence_loop(question, scope, retrieve_fn, terms_fn, emit,
                          title=""):
    """Planner→retriever→lexical verifier→single safe recovery→stop.

    This is a deterministic state machine, not a claim of multi-LLM-agent
    consensus. All transitions are emitted for the caller to persist. A
    fallback cannot broaden a paper-scoped query or turn a zero-overlap hit
    into verified evidence.
    """
    terms = set(terms_fn(question))
    steps = []

    def coverage(hits):
        if not hits or not terms:
            return 0.0
        top = hits[:3]
        return max(
            len(terms & set(terms_fn(row.get("content", ""))))
            / max(1, len(terms))
            for row in top
        )

    emit("planned", "有界任务：先混合检索，再检查词面相关性；最多补检索一次")
    try:
        hits = retrieve_fn(question, scope, method="hybrid")
        steps.append({"strategy":"hybrid","status":"ok"})
    except Exception as exc:
        emit("error", f"混合检索失败：{type(exc).__name__}；仅尝试安全稀疏回退")
        hits = []
        steps.append({"strategy":"hybrid","status":"error"})
    score = coverage(hits)
    emit("assess", f"初次证据候选 {len(hits)} 条；词面覆盖 {score:.2f}（不是语义真值）")
    if hits and (score >= .15 or not terms):
        return hits
    rewritten = retry_query(question,title) or " ".join(sorted(terms)[:6])
    rewritten = rewritten.strip()[:120]
    if not rewritten:
        emit("stopped", "无法安全改写查询；证据不足时拒绝强行生成结论")
        return hits if hits and not terms else []
    emit("retry", f"仅一次本地稀疏重检索；仍限制在原检索范围：{rewritten}")
    try:
        alternative = retrieve_fn(rewritten, scope, method="sparse")
        recovered = coverage(alternative)
        emit("assess", f"补检索候选 {len(alternative)} 条；对原问题词面覆盖 {recovered:.2f}")
    except Exception as exc:
        emit("error", f"补检索失败：{type(exc).__name__}；已安全停止")
        alternative, recovered = [], 0.0
    if alternative and recovered > score and recovered >= .15:
        emit("recovered", "补检索取得更高词面相关性的可核对候选；仍需人工核对 PDF")
        return alternative
    emit("stopped", "两种策略均未达到最低词面覆盖，保留失败事件，不把弱命中冒充答案")
    return []


def is_generic_comparison(instruction):
    """A question about shared properties without a concrete comparison axis."""
    return isinstance(instruction, str) and bool(re.fullmatch(
        r"(?:这|那)?(?:两|二|几|多)?篇?(?:论文|文章|文献)"
        r"(?:有无|有|是否有|有哪些|的)?(?:共同点|相同点|相似点|相似之处|异同|区别)"
        r"[？?。!！]?", instruction.strip()
    ))


def task_plan(instruction):
    if not isinstance(instruction, str) or not 3 <= len(instruction.strip()) <= 400:
        raise ValueError("任务描述须在 3–400 字之间")
    text = instruction.lower()
    steps = []
    if re.search(r"导入|上传|下载|\bimport\b|\bupload\b|\bdownload\b", text):
        steps.append({
            "tool": "import_requires_confirmation",
            "reason": "文件上传及外部下载需要用户明确选择文件或核对论文元数据",
        })
    comparing = bool(re.search(
        r"对比|比较|异同|区别|共同点|相同点|相似之处|相似点|有哪些相同|"
        r"compare|versus|\bvs\.?\b", text
    ))
    if comparing and re.search(r"版本|\bv\d+\b|version", text):
        steps.append({"tool": "version_comparison", "reason": "任务涉及论文版本差异"})
    elif comparing:
        steps.append({"tool": "compare_papers", "reason": "任务要求跨论文证据对照"})
    if re.search(r"future\s*work|future\s*research|未来工作|研究方向|后续研究|前沿", text):
        steps.append({"tool": "future_work", "reason": "任务要求未来工作原文线索"})
    if re.search(r"图谱|引文网络|引用关系|基石论文|citation\s*(?:network|graph)|\bgraph\b", text):
        steps.append({"tool": "citation_graph", "reason": "任务要求局域引用网络"})
    if len(steps) == 0:
        steps.append({"tool": "retrieve", "reason": "未命中复合任务关键词，按证据检索执行"})
    return steps


def parse_model_plan(raw, instruction, selected_count=None):
    """Validate a model suggestion against an explicit non-destructive whitelist."""
    if not isinstance(raw, str) or len(raw) > 3000:
        raise ValueError("模型任务计划为空或过长")
    value = raw.strip()
    if value.startswith("```"):
        value = re.sub(r"^```(?:json)?\s*|\s*```$", "", value).strip()
    try:
        payload = json.loads(value)
    except json.JSONDecodeError as exc:
        raise ValueError("模型未返回合法 JSON 计划") from exc
    proposed = payload.get("tools") if isinstance(payload, dict) else None
    if (not isinstance(proposed, list) or not 1 <= len(proposed) <= 4
            or any(not isinstance(tool, str) or tool not in MODEL_TOOLS
                   for tool in proposed) or len(set(proposed)) != len(proposed)):
        raise ValueError("模型提出越权、重复或过多的工具调用")
    if selected_count is not None:
        if "compare_papers" in proposed and selected_count < 2:
            raise ValueError("模型对照计划缺少至少两篇所选论文")
        if "version_comparison" in proposed and selected_count != 2:
            raise ValueError("模型版本计划须选择恰好两篇文献")
        if "future_work" in proposed and selected_count < 1:
            raise ValueError("模型未来工作计划缺少所选论文")
    if any(step["tool"] == "import_requires_confirmation"
           for step in task_plan(instruction)):
        # A model cannot bypass user confirmation for file/network writes.
        proposed = ["import_requires_confirmation"] + proposed
    return [
        {
            "tool": tool,
            "reason": "需用户确认外部操作" if tool == "import_requires_confirmation"
            else "模型提出；服务端白名单校验通过",
        }
        for tool in proposed
    ]

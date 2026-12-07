/* Explicit arXiv metadata discovery. Original-source import stays user-confirmed. */
(() => {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  const host = $(".product-discovery > div:first-child");
  if (!host) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn light";
  button.id = "discover-arxiv";
  button.textContent = "查找近期相关预印本";
  const status = document.createElement("p");
  status.id = "discover-status";
  status.setAttribute("role", "status");
  const list = document.createElement("div");
  list.id = "discover-items";
  host.append(button, status, list);
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  function show(items) {
    list.replaceChildren();
    if (!items.length) {
      const attempted = window.__discoveryAttemptedQueries || [];
      const reason = window.__discoveryRawCount
        ? `arXiv 返回 ${window.__discoveryRawCount} 条，但当前文献库已过滤 ${window.__discoveryFilteredCount || 0} 条已导入版本。`
        : attempted.length
          ? `已尝试：${attempted.join(" / ")}，arXiv 没有返回匹配候选。`
          : "没有可用的检索词。";
      status.textContent = `${reason} 可换成英文关键词，或使用上方入口人工检索。`;
      return;
    }
    items.slice(0, 6).forEach((paper) => {
      const item = node("article", "", "discover-paper");
      const title = node("strong", paper.title || "未标明题名");
      const date = node("small", `arXiv ${paper.identifier} · ${paper.published || "日期未知"} · ${
        (paper.authors || []).slice(0, 3).join(", ")}`);
      const abstract = node("p", (paper.summary || "").slice(0, 350));
      const actions = node("div", "", "discover-paper-actions");
      const original = node("a", "查看 arXiv 原站 ↗", "btn light");
      original.href = `https://arxiv.org/abs/${encodeURIComponent(paper.identifier)}`;
      original.target = "_blank";
      original.rel = "noopener noreferrer";
      actions.append(original);
      item.append(title, date, abstract, actions);
      list.append(item);
    });
    status.textContent = `已取得 ${items.length} 条 arXiv 元数据候选（展示前 ${Math.min(items.length, 6)} 条），不是已核实的阅读推荐。`;
  }
  async function screenBatch(items) {
    const candidates = items.slice(0, 6).filter((paper) =>
      typeof paper.identifier === "string" &&
      /^\d{4}\.\d{4,5}(?:v[1-9]\d*)?$/.test(paper.identifier));
    if (!candidates.length) return;
    if (!confirm(`为 ${candidates.length} 篇 arXiv 论文生成中文标题、任务/数据/方法与摘要筛选卡？将公开题目和摘要发送给已配置的模型，可能产生费用。`)) {
      status.textContent += " · 已取消 AI 中文筛选，可直接看英文原文或逐篇手动生成。";
      return;
    }
    status.textContent = `正在生成 ${candidates.length} 篇中文筛选卡…`;
    try {
      const response = await fetch("/api/learning/screen-batch", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiers: candidates.map((item) => item.identifier),
          confirm_cost: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      window.dispatchEvent(new CustomEvent("sourcelab-batch-screen-ready", { detail: data }));
      status.textContent = `已生成 ${data.translated_count || data.items?.length || 0}/${candidates.length} 篇中文筛选卡；其他候选仍可查看英文摘要或逐篇生成。`;
    } catch (error) {
      status.textContent = `中文筛选未完成：${error.message}。可逐篇生成或核对英文摘要。`;
    }
  }
  button.addEventListener("click", async () => {
    const topic = $("#profile-topic")?.value?.trim();
    if (!topic || topic.length < 4) {
      status.textContent = "先填写至少四个字符的具体方向。";
      return;
    }
    button.disabled = true;
    status.textContent = "正在向 arXiv 查询近期元数据…";
    try {
      const response = await fetch(`/api/recommendations?topic=${encodeURIComponent(topic)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      window.__discoveryAttemptedQueries = data.attempted_queries || [];
      window.__discoveryRawCount = data.raw_candidate_count || 0;
      window.__discoveryFilteredCount = data.filtered_imported_count || 0;
      const candidates = Array.isArray(data.items) ? data.items : [];
      show(candidates);
      if (candidates.length) await screenBatch(candidates);
    } catch (error) {
      status.textContent = `查询未完成：${error.message}。仍可用上方的手动检索入口。`;
    } finally { button.disabled = false; }
  });
})();

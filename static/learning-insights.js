/* Reading-stage insights: no new paper claims and no background model calls. */
(() => {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const headings = [
    { key: "abstract", name: "摘要", why: "先说清研究问题、目的与主要发现。", query: "论文摘要说明了什么研究目的和主要发现？" },
    { key: "intro", name: "前言", why: "找背景、现有不足与研究动机。", query: "论文前言提出了什么研究背景和不足？" },
    { key: "method", name: "材料与方法", why: "核对输入、步骤、变量与可重复条件。", query: "论文的方法输入、主要步骤与输出分别是什么？" },
    { key: "results", name: "结果与讨论", why: "结合原图表看结果、比较和限制。", query: "论文结果与讨论报告了什么，并由哪张图表支持？" },
    { key: "conclusion", name: "结论", why: "区分作者总结与自己的推断。", query: "论文的结论原文是什么，作者有何限制说明？" },
  ];
  const purposeOrder = {
    background: ["abstract", "conclusion", "intro", "results", "method"],
    direction: ["abstract", "conclusion", "intro", "results", "method"],
    design: ["abstract", "conclusion", "results", "method", "intro"],
    writing: ["abstract", "intro", "results", "conclusion", "method"],
  };
  const getPaper = () => {
    try {
      const paper = state.papers.find((p) => p.id === state.selected);
      return paper?.status === "ready" && /^[a-f0-9]{14}$/.test(paper.id) ? paper : null;
    } catch { return null; }
  };
  const safeText = (value, limit = 240) => typeof value === "string"
    ? value.slice(0, limit).trim() : "";
  const section = $("#insights-section");
  const headline = $("#insights-title");
  const content = $("#insights-content");
  const status = $("#insights-status");
  if (!section || !headline || !content || !status) return;
  let loadedId = "";
  const hint = (text) => { status.textContent = text; };
  function openPage(paperId, page) {
    if (!Number.isInteger(page) || page < 1) return;
    const filename = `/api/papers/${paperId}/file#page=${page}`;
    window.open(filename, "_blank", "noopener,noreferrer");
  }
  function citationCard(paperId, entry) {
    const card = make("article", "", "insight-source");
    const page = Number(entry.source_page);
    const heading = make("div", "", "insight-source-head");
    heading.append(make("strong", `PDF 第 ${page} 页 · 待核查线索`));
    const open = make("button", "查看原页 ↗", "btn light");
    open.type = "button";
    open.addEventListener("click", () => openPage(paperId, page));
    heading.append(open);
    card.append(heading, make("p", safeText(entry.source_excerpt, 400)));
    return card;
  }
  function renderOutline(paperId, structure) {
    const wrap = make("section", "", "insight-result-group");
    wrap.append(make("h4", "结构候选 · 请对照 PDF"));
    const list = make("div", "", "insight-heading-list");
    (structure.heading_tree || []).slice(0, 12).forEach((item) => {
      const page = Number(item.page_no);
      if (!Number.isInteger(page) || page < 1) return;
      const button = make("button", `${safeText(item.title, 110)} · 第 ${page} 页`, "insight-heading");
      button.type = "button";
      button.addEventListener("click", () => openPage(paperId, page));
      list.append(button);
    });
    wrap.append(list.children.length ? list : make("p", "尚未识别出完整章节；请直接阅读 PDF 目录。", "hint"));
    return wrap;
  }
  function readingPlan(paperId) {
    const purpose = $("#profile-purpose")?.value || "background";
    const order = purposeOrder[purpose] || purposeOrder.background;
    const wrapper = make("section", "", "insight-result-group");
    wrapper.append(make("h4", "按目的精读"));
    const grid = make("div", "", "insight-read-grid");
    order.forEach((key, index) => {
      const row = headings.find((entry) => entry.key === key);
      const item = make("button", "", "insight-read-step");
      item.type = "button";
      item.append(make("small", String(index + 1).padStart(2, "0")),
        make("strong", row.name), make("span", row.why));
      item.addEventListener("click", () => {
        const question = $("#question");
        question.value = row.query;
        const scope = $("#scope");
        scope.value = paperId;
        hint(`“${row.name}”的问题已填入右侧。先检索证据，再回 PDF 验证。`);
        question.scrollIntoView?.({ behavior: "smooth", block: "center" });
        question.focus();
      });
      grid.append(item);
    });
    wrapper.append(grid);
    return wrapper;
  }
  function renderFuture(paperId, result) {
    const wrap = make("section", "", "insight-result-group");
    wrap.append(make("h4", "局限与 Future Work · 原文线索"));
    const items = (result.items || []).slice(0, 3);
    if (items.length) items.forEach((item) => wrap.append(citationCard(paperId, item)));
    else wrap.append(make("p", "当前提取器未找到明确候选；不代表论文没有局限，请人工查看结论与讨论。", "hint"));
    wrap.append(make("small", "线索不能证明这个方向尚未研究，也不能自动证明课题可行。"));
    return wrap;
  }
  function renderOneTwoFive() {
    const wrap = make("section", "", "insight-result-group");
    wrap.append(make("h4", "读完留下一份有用的笔记"));
    wrap.append(make("p", "记录背景与目的、关键结果和图表、自己的评价与可借鉴处。再试“1 个可迁移思路、2 个值得核查的图表、5 种可原创改写的表达”。"));
    wrap.append(make("small", "“125”是练习框架，不是量化成绩；不要直接复制受版权保护的文字和图。"));
    return wrap;
  }
  async function update() {
    const paper = getPaper();
    if (!paper) {
      section.hidden = true;
      loadedId = "";
      return;
    }
    if (paper.id === loadedId) return;
    loadedId = paper.id;
    section.hidden = false;
    headline.textContent = `精读 ${safeText(paper.title || paper.filename, 100)}`;
    content.replaceChildren();
    hint("正在整理原文结构和局限线索…");
    try {
      const [structureResponse, futureResponse] = await Promise.all([
        fetch(`/api/papers/${paper.id}/structure`),
        fetch(`/api/papers/${paper.id}/future-work`),
      ]);
      if (!structureResponse.ok || !futureResponse.ok) throw new Error("部分原文结构暂不可用");
      const [structure, future] = await Promise.all([
        structureResponse.json(), futureResponse.json(),
      ]);
      if (getPaper()?.id !== paper.id) return;
      content.append(readingPlan(paper.id), renderOutline(paper.id, structure),
        renderFuture(paper.id, future), renderOneTwoFive());
      hint("所有章节和线索均需回原 PDF 核对。");
    } catch (error) {
      if (getPaper()?.id === paper.id) {
        loadedId = "";
        hint(error.message || "原文结构暂不可用；你仍可直接打开 PDF。");
      }
    }
  }
  const observer = new MutationObserver(() => update());
  observer.observe($("#papers"), { childList: true, subtree: true,
    attributes: true, attributeFilter: ["class"] });
  $("#profile-purpose")?.addEventListener("change", () => { loadedId = ""; update(); });
  update();
})();

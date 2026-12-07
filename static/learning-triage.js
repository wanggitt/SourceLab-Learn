/* Public arXiv metadata -> optional source-bound Chinese triage -> import. */
(() => {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  const list = $("#discover-items");
  const screenResults = new Map();
  const arxivBase = (identifier) => String(identifier || "").replace(/v[1-9]\d*$/, "");

  if (!list) return;
  const create = (tag, cls, text) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const sections = [
    ["task", "研究任务"], ["data", "数据"], ["method", "方法"],
    ["background", "背景"], ["purpose", "目的"], ["result", "结果"], ["limitation", "局限"],
  ];
  function poster(card) {
    let pane = card.querySelector(".triage-pane");
    if (!pane) {
      pane = create("section", "triage-pane");
      card.append(pane);
    }
    return pane;
  }
  function renderSheet(card, paper, result = null) {
    const pane = poster(card);
    pane.replaceChildren();
    if (!result) {
      pane.hidden = true;
      return;
    }
    pane.hidden = false;
    pane.append(create("strong", "triage-heading", "中文三步筛选卡"));
    const stepTitle = create("div", "triage-title");
    stepTitle.append(create("small", "", "01 · 标题"), create("h4", "",
      result?.title_zh || "原文标题尚未翻译"), create("p", "",
      result?.title || paper.title || ""));
    pane.append(stepTitle);
    const group = create("div", "triage-grid");
    sections.forEach(([key, label], index) => {
      const field = result?.fields?.[key];
      const item = create("div", "triage-cell");
      item.append(create("small", "", `${index < 3 ? "02 · 关键词线索" : "03 · 摘要"} / ${label}`),
        create("p", "", field?.zh || "尚未从摘要确认"),
        ...(field?.source ? [create("em", "", `源短句：${field.source}`)] : []));
      group.append(item);
    });
    pane.append(group);
    const original = create("details", "triage-original");
    original.append(create("summary", "", "查看 arXiv 英文摘要"),
      create("p", "", result?.abstract || paper.summary || "原站未提供摘要"));
    pane.append(original);
    pane.append(create("p", "triage-disclaimer", result?.note ||
      "题目和摘要来自 arXiv 元数据；任务、数据、方法及摘要要素需核对原文后才可作为阅读依据。"));
  }
  function arxivId(card) {
    const link = card.querySelector('a[href*="arxiv.org/abs/"]');
    const match = link?.href?.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5}(?:v[1-9]\d*)?)$/);
    return match?.[1] || "";
  }
  function candidate(card, id) {
    const title = card.querySelector("strong")?.textContent || "";
    const summary = card.querySelector("p")?.textContent || "";
    return { identifier: id, title, summary };
  }
  async function translate(card, paper, button) {
    if (!confirm("将公开的 arXiv 标题和摘要发送到已配置模型，生成中文筛选草稿；可能产生费用。确定继续？"))
      return;
    button.disabled = true;
    const status = $("#discover-status");
    status.textContent = `正在为 arXiv ${paper.identifier} 生成中文筛选草稿…`;
    try {
      const response = await fetch("/api/learning/screen", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: paper.identifier, confirm_cost: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      renderSheet(card, paper, result);
      status.textContent = "中文草稿已生成；未找到原文短句的字段保持空白。请核对英文摘要。";
    } catch (error) {
      status.textContent = error.message || "中文筛选未完成";
    } finally { button.disabled = false; }
  }
  async function importPaper(paper, button) {
    const known = (typeof state === "object" ? state.papers : []).some((entry) =>
      (entry.arxiv_id || "") === paper.identifier.replace(/v[1-9]\d*$/, ""));
    if (known) {
      $("#discover-status").textContent = "此 arXiv 编号对应论文已在文献库中；请先查阅左侧文献库。";
      return;
    }
    let verified;
    try {
      const response = await fetch(`/api/arxiv/metadata?identifier=${encodeURIComponent(paper.identifier)}`);
      const payload = await response.json();
      if (!response.ok || !payload.paper) throw new Error(payload.error || "原站元数据不可用");
      verified = payload.paper;
      if (verified.identifier.replace(/v[1-9]\d*$/, "") !==
          paper.identifier.replace(/v[1-9]\d*$/, "")) {
        throw new Error("原站返回了不同 arXiv 编号；拒绝导入");
      }
    } catch (error) {
      $("#discover-status").textContent = `无法核对 arXiv 原站信息：${error.message}`;
      return;
    }
    if (!confirm(`仅下载这篇 arXiv 预印本并导入本地文献库？\n${verified.title}\narXiv ${verified.identifier}\n请确认你有权使用和展示；不会批量下载。`))
      return;
    button.disabled = true;
    $("#discover-status").textContent = `正在导入 ${paper.identifier}，可能需要等待原站响应…`;
    try {
      const response = await fetch("/api/arxiv/download", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: paper.identifier }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      if (typeof refresh === "function") await refresh();
      $("#discover-status").textContent = `已提交导入任务：${paper.identifier}。解析完成后点击“进入单篇阅读”，在左侧选这篇论文。`;
      button.textContent = "导入中 / 已提交";
    } catch (error) {
      button.disabled = false;
      $("#discover-status").textContent = `导入失败：${error.message}`;
    }
  }
  function decorate() {
    list.querySelectorAll(".discover-paper").forEach((card) => {
      if (card.dataset.triageReady === "1") return;
      const id = arxivId(card);
      if (!id) return;
      const paper = candidate(card, id);
      card.dataset.triageReady = "1";
      const actions = card.querySelector(".discover-paper-actions");
      if (!actions) return;
      const translateButton = create("button", "btn light", "生成中文三步筛选卡");
      translateButton.type = "button";
      translateButton.addEventListener("click", () => translate(card, paper, translateButton));
      const importButton = create("button", "btn primary", "确认后导入文献库");
      importButton.type = "button";
      importButton.addEventListener("click", () => importPaper(paper, importButton));
      actions.append(translateButton, importButton);
      renderSheet(card, paper, screenResults.get(arxivBase(id)) || null);
    });
  }
  new MutationObserver(decorate).observe(list, { childList: true });
  window.addEventListener("sourcelab-batch-screen-ready", (event) => {
    if (!Array.isArray(event.detail?.items)) return;
    event.detail.items.forEach((item) => {
      if (typeof item?.identifier !== "string") return;
      screenResults.set(arxivBase(item.identifier), item);
      const card = Array.from(list.querySelectorAll(".discover-paper")).find(
        (node) => arxivBase(arxivId(node)) === arxivBase(item.identifier));
      if (card) renderSheet(card, candidate(card, item.identifier), item);
    });
  });
  decorate();
})();

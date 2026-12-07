/* Clickable section guide: illustrative pages, real PDF only when located. */
(() => {
  "use strict";
  const guide = {
    "摘要": {
      en: "ABSTRACT", focus: "问题 · 目的 · 主要发现",
      description: "通常位于论文首页。先读研究背景与目的，再找作者明确报告的结果；摘要未提及的局限不要自行补出。",
      marker: "摘要示意", match: /^(?:abstract|摘\s*要)\b/i,
    },
    "结论": {
      en: "CONCLUSION", focus: "结论 · 适用范围 · 局限",
      description: "常在文末。先分清实验观察与作者推断，再核对限制、展望和结论是否有图表或实验支撑。",
      marker: "结论示意", match: /\b(?:conclusions?|summary)\b|结\s*论/i,
    },
    "前言": {
      en: "INTRODUCTION", focus: "研究背景 · 已有不足 · 本文目的",
      description: "常在摘要之后。留意作者怎样从背景过渡到尚待解决的问题；动机不等于已经证实的创新。",
      marker: "前言示意", match: /\b(?:introduction|background)\b|前\s*言|引\s*言/i,
    },
    "结果与讨论": {
      en: "RESULTS / DISCUSSION", focus: "图表 · 对照 · 作者解释",
      description: "找图表及其图注，核对样本、指标和比较对象。图表、正文解释与自己的推测要分开。",
      marker: "结果与讨论示意", match: /\b(?:results?|discussion|experiments?)\b|结\s*果|讨\s*论/i,
    },
    "材料与方法": {
      en: "METHODS", focus: "材料 · 方法步骤 · 验证条件",
      description: "找数据与材料、方法输入、过程和输出。对照结果再回来读细节，不凭流程图推断实验有效。",
      marker: "方法示意", match: /\b(?:methods?|materials?|approach|methodology)\b|材\s*料|方\s*法/i,
    },
    "局限与未来工作": {
      en: "LIMITATIONS / FUTURE WORK", focus: "已知局限 · 后续提议",
      description: "区分作者明确承认的限制和未来计划；未来计划并不证明方向尚未被别人研究或已经可行。",
      marker: "局限示意", match: /\b(?:limitations?|future work|outlook)\b|局\s*限|展\s*望/i,
    },
  };
  const $ = (selector) => document.querySelector(selector);
  const create = (tag, cls, text) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  let current = [], chosen = 0, livePages = {};
  let activePaperId = "", requestNo = 0;
  let touchStart = null;
  const root = $("#product-plan");
  if (!root) return;
  function getSelectedPaper() {
    try {
      const paper = state.papers.find((item) => item.id === state.selected);
      return paper?.status === "ready" && /^[a-f0-9]{14}$/.test(paper.id) ? paper : null;
    } catch { return null; }
  }
  async function findRealPages() {
    const paper = getSelectedPaper();
    activePaperId = paper?.id || "";
    livePages = {};
    const request = ++requestNo;
    if (!paper) { show(); return; }
    try {
      const response = await fetch(`/api/papers/${paper.id}/structure`);
      if (!response.ok) return;
      const data = await response.json();
      if (request !== requestNo || getSelectedPaper()?.id !== paper.id) return;
      const headings = data.heading_tree || [];
      for (const title of current) {
        const match = headings.find((item) =>
          guide[title]?.match.test(item.title || "") && Number(item.page_no) > 0);
        if (match) livePages[title] = Number(match.page_no);
      }
      // Abstract is ordinarily page 1 but its heading may be unrecognized.
      if (!livePages["摘要"] && current.includes("摘要")) livePages["摘要"] = 1;
      show();
    } catch { /* The illustration works without PDF structure detection. */ }
  }
  function show() {
    const list = root.querySelector("#reading-section-list");
    const preview = root.querySelector("#reading-section-preview");
    if (!list || !preview || !current.length) return;
    list.querySelectorAll("button").forEach((button, i) => {
      button.setAttribute("aria-current", String(i === chosen));
      button.tabIndex = i === chosen ? 0 : -1;
    });
    const name = current[chosen];
    const config = guide[name] || guide["摘要"];
    const paper = getSelectedPaper();
    const page = paper?.id === activePaperId ? livePages[name] : null;
    preview.replaceChildren();
    const visual = create("div", "carousel-visual");
    const paperSheet = create("div", "carousel-sheet");
    const header = create("div", "carousel-sheet-header");
    header.append(create("span", "", "SOURCE LAB / FIELD GUIDE"),
      create("span", "", `0${chosen + 1} / 0${current.length}`));
    paperSheet.append(header);
    if (page) {
      const screenshot = create("img", "carousel-real-page");
      screenshot.src = `/api/papers/${paper.id}/inline-image?n=${page}`;
      screenshot.alt = `所选论文 PDF 第 ${page} 页，页内标题仍须人工核对`;
      screenshot.loading = "lazy";
      screenshot.addEventListener("error", () => {
        screenshot.remove();
        paperSheet.append(create("h3", "", config.en));
        addSchematic(paperSheet, config);
        visual.querySelector(".carousel-caption").textContent = "页面预览失败，显示结构示意";
      });
      paperSheet.append(screenshot);
    } else {
      paperSheet.append(create("h3", "", config.en));
      addSchematic(paperSheet, config);
    }
    visual.append(paperSheet, create("small", "carousel-caption",
      page ? `所选论文 PDF 第 ${page} 页 · 章节位置候选，请核对标题`
        : `${config.marker} · 非所选论文截图`));
    const info = create("div", "carousel-info");
    info.append(create("span", "product-kicker", `HOW TO READ / ${config.en}`),
      create("h3", "", name),
      create("p", "carousel-focus", `重点看：${config.focus}`),
      create("p", "", config.description));
    if (paper) {
      const open = create("a", "carousel-open-pdf", `打开所选论文${page ? `第 ${page} 页` : ""} ↗`);
      open.href = `/api/papers/${paper.id}/file${page ? `#page=${page}` : ""}`;
      open.target = "_blank";
      open.rel = "noopener noreferrer";
      info.append(open);
    }
    preview.append(visual, info);
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) preview.animate?.([{ opacity: .35, transform: "translateX(10px)" },
      { opacity: 1, transform: "translateX(0)" }], { duration: 220, easing: "ease-out" });
    const count = root.querySelector("#reading-section-count");
    if (count) count.textContent = `${chosen + 1} / ${current.length}`;
  }
  function addSchematic(sheet, config) {
    const label = create("p", "carousel-sheet-label", config.marker);
    sheet.append(label);
    for (let i = 0; i < 7; i++) {
      const line = create("div", "carousel-line");
      line.style.width = `${[98, 86, 93, 62, 96, 81, 74][i]}%`;
      if (i === 2 || i === 5) line.classList.add("carousel-line-focus");
      sheet.append(line);
    }
    sheet.append(create("div", "carousel-sheet-figure", "FIGURE / EVIDENCE"));
    sheet.append(create("div", "carousel-line"));
  }
  function go(index) {
    chosen = (index + current.length) % current.length;
    show();
  }
  function renderCarousel(result) {
    const order = Array.isArray(result.reading_order) ? result.reading_order : [];
    current = order.filter((section) => guide[section]);
    chosen = 0;
    if (!current.length) return;
    const original = root.querySelector(".product-list");
    if (!original) return;
    const section = create("section", "reading-carousel");
    section.id = "reading-carousel";
    const top = create("div", "reading-carousel-heading");
    top.append(create("strong", "", "点选章节 · 看它通常长什么样"),
      create("span", "", "可左右滑动，或使用方向键"));
    const layout = create("div", "reading-carousel-layout");
    const list = create("div", "reading-section-list");
    list.id = "reading-section-list";
    list.setAttribute("role", "tablist");
    list.setAttribute("aria-label", "阅读顺序中的章节");
    current.forEach((label, index) => {
      const button = create("button", "reading-section-choice", `${String(index + 1).padStart(2, "0")}　${label}`);
      button.type = "button";
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => go(index));
      button.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        go(chosen + (event.key === "ArrowRight" ? 1 : -1));
        list.children[chosen]?.focus();
      });
      list.append(button);
    });
    const viewer = create("div", "reading-section-viewer");
    const preview = create("div", "reading-section-preview");
    preview.id = "reading-section-preview";
    const controls = create("div", "reading-carousel-controls");
    const back = create("button", "carousel-arrow", "←");
    back.type = "button";
    back.setAttribute("aria-label", "上一章节");
    back.addEventListener("click", () => go(chosen - 1));
    const count = create("span", "", "");
    count.id = "reading-section-count";
    const next = create("button", "carousel-arrow", "→");
    next.type = "button";
    next.setAttribute("aria-label", "下一章节");
    next.addEventListener("click", () => go(chosen + 1));
    controls.append(back, count, next);
    viewer.append(preview, controls);
    viewer.addEventListener("touchstart", (event) => {
      touchStart = event.touches?.[0]?.clientX ?? null;
    }, { passive: true });
    viewer.addEventListener("touchend", (event) => {
      const end = event.changedTouches?.[0]?.clientX;
      if (touchStart === null || typeof end !== "number") return;
      const delta = end - touchStart;
      touchStart = null;
      if (Math.abs(delta) > 45) go(chosen + (delta < 0 ? 1 : -1));
    }, { passive: true });
    layout.append(list, viewer);
    section.append(top, layout);
    original.replaceWith(section);
    show();
    findRealPages();
  }
  window.addEventListener("sourcelab-reading-plan-ready", (event) => renderCarousel(event.detail || {}));
})();

"use strict";
const $ = (sel) => document.querySelector(sel);
const state = {
  papers: [], selected: "", csvRows: null, csvSummary: null, csvGroups: null,
  paperProfiles: new Map(),
  paperTopicSuggestions: {},
  paperTopics: {}, topicOptions: ["待分类", "自然语言处理", "计算机视觉",
    "多模态", "机器学习基础", "医疗健康", "遥感与地理", "教育与学习", "其他"],
  navigationLoadedId: "",
  graphData: null, graphFocus: "", graphQuery: "", graphEdgeFilter: "all",
  translationJobId: "", translationPage: 1, modelConfigured: false,
  translationConfigured: false, translationMode: "unconfigured"
};
const graphFuturePapers = new Set();
let futureSelectionRequest = 0;
function renderGraphFutureChoice() {
  const box = $("#graph-future-choice");
  box.replaceChildren(el("strong", "", "Future Work 分析范围："));
  if (state.selected) box.append(el("span", "graph-future-chip locked",
    `当前《${paperDisplayName(state.selected)}》（固定）`));
  for (const id of graphFuturePapers) {
    const remove = el("button", "graph-future-chip",
      `＋《${paperDisplayName(id)}》 ×`);
    remove.type = "button";
    remove.onclick = () => toggleGraphFuturePaper(id);
    box.append(remove);
  }
  if (!graphFuturePapers.size)
    box.append(el("p", "hint", "点击图中的其他论文追加分析，再点一次取消；不会改变当前阅读论文。"));
}
async function loadGraphFuturePapers() {
  const box = $("#future-extra-results");
  const serial = ++futureSelectionRequest;
  box.replaceChildren();
  for (const id of graphFuturePapers) {
    const paper = state.papers.find(item => item.id === id && item.status === "ready");
    if (!paper || id === state.selected) continue;
    const section = el("section", "future-graph-paper");
    section.append(el("h4", "", `《${paper.title || paper.filename}》的 Future Work 原文`));
    box.append(section);
    try {
      const data = await api(`/api/papers/${id}/future-work`);
      if (serial !== futureSelectionRequest || !graphFuturePapers.has(id)) return;
      section.append(el("p", "hint", data.note));
      if (!data.items.length) section.append(el("p", "paper-alert",
        "未识别到 Future Work 候选；不代表原论文没有讨论，也不代表方向已解决。"));
      for (const entry of data.items) {
        const jump = el("button", "nav-link",
          `原文 PDF p.${entry.source_page} · ${entry.signal} ↗`);
        jump.onclick = () => jumpPaperOrNewWorkspace(id, entry.source_page);
        section.append(jump, el("p", "future-quote", entry.source_excerpt),
          el("p", "hint", entry.status));
      }
    } catch (error) {
      if (serial === futureSelectionRequest)
        section.append(el("p", "paper-alert", error.message));
    }
  }
}
function toggleGraphFuturePaper(id) {
  if (!state.selected || !state.papers.some(
    paper => paper.id === state.selected && paper.status === "ready"))
    return toast("请先从左侧文献库选定当前论文，再在图中增减分析论文");
  const paper = state.papers.find(item => item.id === id && item.status === "ready");
  if (!paper) return toast("图谱所选论文不在已解析的本地库中");
  if (id === state.selected) return toast("当前阅读论文始终纳入分析；请切换当前论文后再调整");
  if (graphFuturePapers.has(id)) graphFuturePapers.delete(id);
  else if (graphFuturePapers.size >= 6)
    return toast("额外最多选 6 篇；请先取消其他图谱节点");
  else graphFuturePapers.add(id);
  state.graphFocus = id;
  renderGraph();
  loadGraphFuturePapers();
}
const statusText = { ready: "已解析", processing: "解析中", error: "失败", ocr_required: "需 OCR" };
const toast = (msg) => {
  const el = $("#toast"); el.textContent = msg; el.classList.add("visible");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("visible"), 4600);
};
async function api(path, options = {}) {
  const res = await fetch(path, options);
  let data; try { data = await res.json(); } catch { throw new Error(`请求失败 (${res.status})`); }
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
function paperWorkspaceHref(paperId, page = 1, chunkId = null) {
  if (!/^[0-9a-f]{14}$/.test(String(paperId))) return "";
  const params = new URLSearchParams({paper: paperId, page: String(
    Number.isInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1
  )});
  if (Number.isSafeInteger(Number(chunkId)) && Number(chunkId) > 0)
    params.set("chunk", String(chunkId));
  const question = $("#question")?.value?.trim();
  if (question && question.length <= 300) params.set("question", question);
  return `/?${params.toString()}`;
}
function openPaperWorkspace(paperId, page = 1, chunkId = null) {
  const paper = state.papers.find(item => item.id === paperId);
  if (!paper || paper.status !== "ready") {
    toast("目标论文未完成解析，暂不能打开独立阅读工作区");
    return false;
  }
  const href = paperWorkspaceHref(paperId, page, chunkId);
  if (!href) return false;
  const link = el("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.click();
  toast(`已在新标签打开：《${paper.title || paper.filename}》${page ? ` · PDF 第 ${page} 页` : ""}`);
  return true;
}
function paperDisplayName(paperId) {
  const paper = state.papers.find(item => item.id === paperId);
  return paper ? (paper.title || paper.filename) : "目标论文";
}
function setPaperDocumentTitle(paper) {
  document.title = paper?.title
    ? `SourceLab · ${paper.title}`
    : "SourceLab · 科研助手";
}
$("#references-close").onclick = () => {
  $("#reference-drilldown-panel").open = false;
};
function jumpPaperOrNewWorkspace(paperId, page = 1, chunkId = null) {
  // Cross-paper links never silently destroy the user's current reading
  // context. Local same-paper page navigation keeps the existing workspace.
  if (state.selected && paperId !== state.selected) {
    return openPaperWorkspace(paperId, page, chunkId);
  }
  if (chunkId) return showEvidence({paper_id: paperId, page_no: page, chunk_id: chunkId});
  return selectPaper(paperId, page);
}
const visualViewer = {name: "", scale: 1, baseWidth: 900};
function visualCanvas() {
  return $("#visual-preview").querySelector("svg");
}
function applyVisualScale() {
  const svg = visualCanvas();
  if (!svg) return;
  svg.style.width = `${Math.round(visualViewer.baseWidth * visualViewer.scale)}px`;
  svg.style.height = "auto";
  $("#visual-scale").textContent = `${Math.round(visualViewer.scale * 100)}%`;
}
function openVisual(name, source, hint) {
  if (!source) return toast("请先生成图形");
  visualViewer.name = name;
  visualViewer.scale = 1;
  const vb = source.getAttribute("viewBox")?.split(/\s+/).map(Number) || [];
  visualViewer.baseWidth = Math.max(680, Math.min(1900, vb[2] || 900));
  $("#visual-title").textContent = name === "citation" ?
    "局域引用关系 · 点击小图节点可选中原文" : "方法拓扑 · 来源与拟议设计";
  $("#visual-caption").textContent = hint;
  const copy = source.cloneNode(true);
  if (name === "citation" && typeof copy.querySelectorAll === "function") {
    copy.querySelectorAll("[data-paper-id]").forEach(node => {
      node.style.cursor = "pointer";
      node.onclick = () => {
        closeVisual();
        const id = node.getAttribute("data-paper-id");
        state.graphFocus = id;
        renderGraph();
        jumpPaperOrNewWorkspace(id);
      };
    });
    copy.querySelectorAll("[data-edge-source]").forEach(line => {
      line.style.cursor = "pointer";
      line.onclick = () => {
        closeVisual();
        jumpPaperOrNewWorkspace(line.getAttribute("data-edge-source"),
          Number(line.getAttribute("data-edge-page")) || 1);
      };
    });
  }
  $("#visual-preview").replaceChildren(copy);
  $("#visual-window").hidden = false;
  $("#page-layout").inert = true;
  applyVisualScale();
  $("#visual-close").focus();
}
function closeVisual() {
  $("#visual-window").hidden = true;
  $("#page-layout").inert = false;
  (visualViewer.name === "citation" ? $("#graph-expand") : $("#diagram-expand")).focus();
}
function downloadSvg(svg, name) {
  if (!svg) return;
  const raw = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([raw], {
    type: "image/svg+xml;charset=utf-8",
  }));
  const anchor = el("a");
  anchor.href = url; anchor.download = name + ".svg"; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
$("#visual-close").onclick = closeVisual;
$("#visual-smaller").onclick = () => {
  visualViewer.scale = Math.max(.5, visualViewer.scale - .25); applyVisualScale();
};
$("#visual-larger").onclick = () => {
  visualViewer.scale = Math.min(3, visualViewer.scale + .25); applyVisualScale();
};
$("#visual-reset").onclick = () => {
  visualViewer.scale = 1; applyVisualScale();
};
$("#visual-download").onclick = () =>
  downloadSvg(visualCanvas(), visualViewer.name === "citation" ?
    "sourcelab_local_citation_graph" : "sourcelab_method_topology");
$("#graph-expand").onclick = () => openVisual(
  "citation", $("#graph").querySelector("svg"),
  "局域引用边仅代表所导入文献的 References 匹配；请在下方来源列表核对 PDF 页。");
$("#diagram-expand").onclick = () => openVisual(
  "topology", $("#diagram-preview").querySelector("svg"),
  "来源节点只具备页码定位；拟议节点和箭头不是实验验证。");
$("#diagram-download").onclick = () =>
  downloadSvg($("#diagram-preview").querySelector("svg"), "sourcelab_method_topology");
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#visual-window").hidden) closeVisual();
});
const LAYOUT_KEY = "sourcelab-layout-v1";
const layoutDefaults = { left: 310, right: 370, scale: 1, hideLeft: false, hideRight: false, focus: false };
let layout = { ...layoutDefaults };
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
function layoutLimits() {
  const available = Math.max(0, window.innerWidth / clamp(Number(layout.scale) || 1, .85, 1.6) - 90);
  return {
    leftMax: Math.max(260, Math.min(640, available - (layout.hideRight ? 0 : layout.right) - 380)),
    rightMax: Math.max(320, Math.min(850, available - (layout.hideLeft ? 0 : layout.left) - 380))
  };
}
function applyLayout(save = true) {
  layout.scale = clamp(Number(layout.scale) || 1, .85, 1.6);
  layout.left = clamp(Number(layout.left) || 310, 260, 640);
  layout.right = clamp(Number(layout.right) || 370, 320, 850);
  const stacked = window.innerWidth / layout.scale < 1080;
  if (!stacked) {
    layout.left = clamp(layout.left, 260, layoutLimits().leftMax);
    layout.right = clamp(layout.right, 320, layoutLimits().rightMax);
  }
  const root = document.documentElement;
  root.style.setProperty("--ui-scale", String(layout.scale));
  root.style.setProperty("--left-width", `${layout.left}px`);
  root.style.setProperty("--right-width", `${layout.right}px`);
  const page = $("#page-layout");
  const hideLeft = layout.hideLeft || layout.focus;
  const hideRight = layout.hideRight && !layout.focus;
  page.classList.toggle("hide-library", hideLeft);
  page.classList.toggle("hide-assistant", hideRight);
  page.classList.toggle("focus-assistant", layout.focus);
  page.classList.toggle("stacked-layout", stacked);
  $("#library-panel").hidden = hideLeft;
  $("#assistant-panel").hidden = hideRight;
  $("#library-resizer").hidden = hideLeft;
  $("#assistant-resizer").hidden = hideRight || layout.focus;
  $("#toggle-library").textContent = hideLeft ? "展开文献库" : "收起文献库";
  $("#toggle-library").setAttribute("aria-expanded", String(!hideLeft));
  $("#toggle-assistant").textContent = hideRight ? "展开 Agent 栏" : "收起 Agent 栏";
  $("#toggle-assistant").setAttribute("aria-expanded", String(!hideRight));
  $("#focus-assistant").textContent = layout.focus ? "退出 Agent 专注" : "Agent 专注模式";
  $("#focus-assistant").setAttribute("aria-pressed", String(layout.focus));
  $("#font-level").textContent = `${Math.round(layout.scale * 100)}%`;
  for (const [name, width] of [["library", layout.left], ["assistant", layout.right]]) {
    const handle = $(`#${name}-resizer`);
    handle.setAttribute("aria-valuenow", String(width));
    handle.setAttribute("aria-valuetext", `${width} 像素`);
  }
  if (save) {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* private mode */ }
  }
}
function initLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY));
    if (saved && typeof saved === "object") layout = { ...layoutDefaults, ...saved };
  } catch { /* invalid or blocked storage */ }
  applyLayout(false);
  $("#toggle-library").onclick = () => {
    if (layout.focus) { layout.focus = false; layout.hideLeft = false; }
    else layout.hideLeft = !layout.hideLeft;
    applyLayout();
  };
  $("#toggle-assistant").onclick = () => {
    if (layout.focus) { layout.focus = false; layout.hideRight = false; }
    else layout.hideRight = !layout.hideRight;
    applyLayout();
  };
  $("#focus-assistant").onclick = () => { layout.focus = !layout.focus; applyLayout(); };
  $("#font-smaller").onclick = () => { layout.scale = clamp(Math.round(layout.scale * 10 - 1) / 10, .85, 1.6); applyLayout(); };
  $("#font-larger").onclick = () => { layout.scale = clamp(Math.round(layout.scale * 10 + 1) / 10, .85, 1.6); applyLayout(); };
  $("#layout-reset").onclick = () => { layout = { ...layoutDefaults }; applyLayout(); };
  for (const [name, side] of [["library", "left"], ["assistant", "right"]]) {
    const handle = $(`#${name}-resizer`);
    handle.addEventListener("pointerdown", event => {
      if (window.innerWidth / layout.scale < 1080) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX, startWidth = layout[side];
      const move = pointer => {
        const bounds = layoutLimits();
        layout[side] = clamp(startWidth + (side === "left" ? 1 : -1) *
          (pointer.clientX - startX), side === "left" ? 260 : 320,
        side === "left" ? bounds.leftMax : bounds.rightMax);
        applyLayout();
      };
      const stop = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", stop);
        handle.removeEventListener("pointercancel", stop);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", stop);
      handle.addEventListener("pointercancel", stop);
    });
    handle.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const limits = layoutLimits();
      const min = side === "left" ? 260 : 320;
      const max = side === "left" ? limits.leftMax : limits.rightMax;
      if (event.key === "Home") layout[side] = min;
      else if (event.key === "End") layout[side] = max;
      else layout[side] = clamp(layout[side] + (event.key === "ArrowRight" ? 1 : -1) *
        (side === "left" ? 20 : -20), min, max);
      applyLayout();
    });
  }
  window.addEventListener("resize", () => applyLayout(false));
}
initLayout();
$("#library-search").oninput = () => refresh(true);
$("#library-topic-filter").onchange = () => refresh(true);
const openedLibraryFolders = new Set();
function suggestedPaperTopic(paper) {
  // Conservative, title-only directory suggestions; never cite as verified
  // metadata or write to SQLite without an explicit user action.
  const title = String(paper.title || "").toLowerCase();
  const filename = String(paper.filename || "").toLowerCase();
  if (/\b(vision[\W_]{0,3}language|image[\s-]+text|multimodal|multi[\s-]+modal|cross[\s-]+modal)\b/.test(title))
    return "多模态";
  if (/\b(remote sensing|satellite|geospatial)\b|遥感|地理空间/.test(title))
    return "遥感与地理";
  if (/\b(medical|clinical|biomedical|healthcare)\b|医学|医疗|临床/.test(title))
    return "医疗健康";
  if (/\b(computer vision|image classification|object detection|segmentation)\b|计算机视觉|图像分类|目标检测/.test(title))
    return "计算机视觉";
  if (/\b(layer normalization|deep learning|neural network optimization)\b|深度学习基础/.test(title) ||
      (title.length < 18 && /understanding[\s_-]*deep[\s_-]*learning/.test(filename)))
    return "机器学习基础";
  if (/\b(transformers?|language models?|machine translation|machine reading|text generation|natural language|attention is all you need)\b|自然语言处理|机器翻译/.test(title))
    return "自然语言处理";
  return "待分类";
}
function displayPaperTopic(paper) {
  const saved = state.paperTopics[paper.id];
  // An explicit human choice always wins. Other folders are driven by the
  // parsed abstract, never by guessed titles.
  return saved || state.paperTopicSuggestions[paper.id]?.topic || "待分类";
}
$("#library-accept-suggestions").onclick = async () => {
  const suggestions = state.papers.filter(paper =>
    paper.status === "ready" && !Object.hasOwn(state.paperTopics, paper.id) &&
    state.paperTopicSuggestions[paper.id]?.topic !== "待分类" &&
    state.paperTopicSuggestions[paper.id]?.topic);
  if (!suggestions.length) return;
  if (!window.confirm(`将 ${suggestions.length} 篇“摘要分类建议”保存到本地目录？请先逐篇核对，不确定可继续留在待确认状态。`))
    return;
  const button = $("#library-accept-suggestions");
  button.disabled = true;
  let saved = 0;
  for (const paper of suggestions) {
    try {
      const topic = state.paperTopicSuggestions[paper.id].topic;
      await api(`/api/papers/${paper.id}/topic`, {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({topic}),
      });
      state.paperTopics[paper.id] = topic;
      saved++;
    } catch (error) { toast(`保存《${paper.title || paper.filename}》失败：${error.message}`); }
  }
  await refresh(true);
  button.disabled = false;
  toast(`已确认 ${saved}/${suggestions.length} 条目录建议；其余仍待确认。`);
};
async function refresh(localOnly = false) {
  if (!localOnly) {
    state.papers = (await api("/api/papers")).papers;
    try {
      const catalog = await api("/api/papers/topics");
      state.paperTopics = catalog.topics || {};
      state.paperTopicSuggestions = catalog.suggestions || {};
      state.topicOptions = catalog.options || state.topicOptions;
    } catch (error) { toast("文献目录未加载，仍可按原列表阅读：" + error.message); }
  }
  $("#count").textContent = `${state.papers.length} 篇`;
  const list = $("#papers"); list.replaceChildren();
  const filter = $("#library-topic-filter");
  const keepFilter = filter.value;
  filter.replaceChildren(new Option("全部主题", ""));
  const counts = new Map();
  state.papers.forEach(paper => {
    const name = displayPaperTopic(paper);
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  state.topicOptions.forEach(topic => {
    if (counts.has(topic)) filter.append(new Option(`${topic}（${counts.get(topic)} 篇）`, topic));
  });
  // A stale selected value must never turn an otherwise populated library
  // into an unexplained empty list after a paper was moved or deleted.
  filter.value = counts.has(keepFilter) ? keepFilter : "";
  if (!state.papers.length) list.append(el("p", "empty", "暂无论文。先上传一篇，或导入官方样例。"));
  const query = $("#library-search").value.trim().toLowerCase();
  const visible = state.papers.filter(paper =>
    (!filter.value || displayPaperTopic(paper) === filter.value) &&
    (!query || `${paper.title} ${paper.filename}`.toLowerCase().includes(query))
  ).sort((a, b) => {
    const topic = state.topicOptions.indexOf(displayPaperTopic(a)) -
      state.topicOptions.indexOf(displayPaperTopic(b));
    return topic || (a.title || a.filename).localeCompare(b.title || b.filename, "zh-CN");
  });
  const suggestions = state.papers.filter(paper =>
    paper.status === "ready" && !Object.hasOwn(state.paperTopics, paper.id) &&
    state.paperTopicSuggestions[paper.id]?.topic !== "待分类" &&
    state.paperTopicSuggestions[paper.id]?.topic);
  $("#library-accept-suggestions").hidden = !suggestions.length;
  $("#library-accept-suggestions").textContent = `确认全部摘要建议（${suggestions.length} 篇）`;
  if (state.papers.length && !visible.length)
    list.append(el("p", "empty", "当前主题／检索词没有匹配论文；原文件未删除。"));
  let previousTopic = "";
  let folder = null;
  for (const paper of visible) {
    const topic = displayPaperTopic(paper);
    if (topic !== previousTopic) {
      folder = el("details", "library-topic-folder");
      // Fresh login starts with a compact directory; only an explicit search
      // or topic filter expands the matching folders.
      folder.open = Boolean(query || filter.value || openedLibraryFolders.has(topic));
      folder.addEventListener("toggle", () => {
        if (query || filter.value) return;
        if (folder.open) openedLibraryFolders.add(topic);
        else openedLibraryFolders.delete(topic);
      });
      folder.append(el("summary", "", `📁 ${topic === "待分类" ? "待分类（摘要缺失或领域交叉）" : topic} · ${visible.filter(
        item => displayPaperTopic(item) === topic).length} 篇`));
      list.append(folder);
      previousTopic = topic;
    }
    const item = el("div", "paper" + (paper.id === state.selected ? " active" : ""));
    item.tabIndex = 0;
    item.append(el("div", "paper-title", paper.title || paper.filename));
    const meta = el("div", "paper-meta");
    meta.append(el("span", "state " + paper.status, statusText[paper.status] || paper.status));
    meta.append(el("span", "", paper.status === "processing"
      ? `${paper.processed_pages || 0}/${paper.pages || "?"} 页已处理`
      : `${paper.pages || "—"} 页 · ${paper.ocr_pages || 0} 页OCR · ${paper.chunks || 0} 片段`));
    if (paper.created_at) {
      const when = new Date(paper.created_at);
      if (!Number.isNaN(when.getTime()))
        meta.append(el("span", "paper-imported-at",
          `导入 ${when.toLocaleString("zh-CN", {hour12: false})}`));
    }
    if (paper.version) meta.append(el("span", "", "v" + paper.version));
    if (paper.status === "ocr_required" || paper.status === "error"
        || (paper.status === "ready" && paper.ocr_pages && !paper.ocr_boxes)) {
      const retry = el("button", "retry",
        paper.status === "ready" ? "重建OCR定位" : "重新解析");
      retry.type = "button";
      retry.onclick = async (event) => {
        event.stopPropagation();
        try {
          await api(`/api/papers/${paper.id}/retry`, { method: "POST" });
          await refresh(); toast("已开始重新解析");
        } catch (error) { toast(error.message); }
      };
      meta.append(retry);
    }
    const del = el("button", "delete", "删除"); del.type = "button"; del.title = "从本地文献库删除";
    del.onclick = async (event) => {
      event.stopPropagation();
      if (!window.confirm(`从文献库删除「${paper.filename}」？`)) return;
      try {
        await api(`/api/papers/${paper.id}`, { method: "DELETE" });
        if (state.selected === paper.id) { state.selected = ""; showReader(null); }
        await refresh(); toast("已从文献库删除");
      } catch (error) { toast(error.message); }
    };
    meta.append(del); item.append(meta);
    if (paper.status === "ready") {
      const proposal = state.paperTopicSuggestions[paper.id];
      if (proposal) {
        const label = proposal.source === "llm" ? "AI 摘要建议 · 待核对"
          : proposal.topic === "待分类" ? "摘要暂无法归类"
          : "摘要规则建议 · 待核对";
        item.append(el("span", "paper-topic-proposal",
          `${label}：${proposal.topic}`));
        if (proposal.rationale) item.append(el("p", "hint", proposal.rationale));
      }
      const category = el("select", "paper-topic-select");
      category.setAttribute("aria-label", `为《${paper.title || paper.filename}》设置领域主题`);
      state.topicOptions.forEach(name => category.append(new Option(name, name)));
      category.value = topic;
      category.onclick = event => event.stopPropagation();
      category.onchange = async event => {
        event.stopPropagation();
        try {
          await api(`/api/papers/${paper.id}/topic`, {
            method: "POST", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({topic: category.value}),
          });
          state.paperTopics[paper.id] = category.value;
          await refresh(true);
        } catch (error) { category.value = state.paperTopics[paper.id] || "待分类"; toast(error.message); }
      };
      if (proposal?.topic !== "待分类" && proposal?.topic &&
          state.paperTopics[paper.id] !== proposal.topic) {
        const accept = el("button", "paper-topic-accept", "采用摘要建议");
        accept.type = "button";
        accept.onclick = async event => {
          event.stopPropagation();
          accept.disabled = true;
          try {
            await api(`/api/papers/${paper.id}/topic`, {
              method: "POST", headers: {"Content-Type":"application/json"},
              body: JSON.stringify({topic: proposal.topic}),
            });
            state.paperTopics[paper.id] = proposal.topic;
            await refresh(true);
          } catch (error) { accept.disabled = false; toast(error.message); }
        };
        item.append(accept);
      }
      if (proposal?.topic === "待分类") {
        const classify = el("button", "paper-topic-accept", "AI 依据摘要辅助归类");
        classify.type = "button";
        classify.disabled = !state.modelConfigured;
        classify.title = state.modelConfigured
          ? "将摘要或首页短片段发送至模型，确认后可能计费"
          : "未配置模型；请在主题下拉框手动归类";
        classify.onclick = async event => {
          event.stopPropagation();
          if (!window.confirm("将论文题名和最多 1200 字的摘要"
            + "（无摘要时发送首页原文片段）给已配置模型，可能计费。"
            + "结果仅是待确认的目录建议，不改动人工分类。继续吗？")) return;
          classify.disabled = true;
          try {
            const result = await api(`/api/papers/${paper.id}/topic-suggestion`, {
              method:"POST", headers:{"Content-Type":"application/json"},
              body: JSON.stringify({confirm_cost:true}),
            });
            state.paperTopicSuggestions[paper.id] = {
              topic:result.topic, source:result.source, rationale:result.rationale
            };
            await refresh(true);
            toast(`AI 建议：${result.topic}。请核对并按需点击“采用摘要建议”。`);
          } catch (error) { classify.disabled = false; toast(error.message); }
        };
        item.append(classify);
      }
      item.append(category);
    }
    if (paper.duplicate_of && paper.duplicate_resolution === "pending") {
      const old = state.papers.find(x => x.id === paper.duplicate_of);
      const advice = old?.version && paper.version
        ? `；${old.version > paper.version ? "库中版本更新，建议保留旧记录" : "本次版本更新，可人工选择保留或删除旧记录"}`
        : "；请人工核对版本";
      item.append(el("div", "paper-alert", `⚠ 正文相似度 ${Math.round(paper.similarity * 100)}%，疑似与 ${old?.filename || "另一篇论文"} 重复${advice}`));
      if (old && paper.status === "ready" && old.status === "ready") {
        const actions = el("div", "duplicate-actions");
        for (const [action, label] of [
          ["keep_existing", "保留库中版本"],
          ["replace_existing", "用本次版本替换"],
          ["keep_both", "两版都保留"]
        ]) {
          const button = el("button", "btn light", label);
          button.type = "button";
          button.onclick = async (event) => {
            event.stopPropagation();
            const removed = action === "keep_existing" ? paper
              : action === "replace_existing" ? old : null;
            if (!window.confirm(
              `${label}？${removed ? `将从文献库移除「${removed.filename}」及其索引。` : "不移除任何论文。"}`
            )) return;
            let confirmOlder = false;
            if (action === "replace_existing" && (
              !paper.version || !old.version || paper.version < old.version
            )) {
              if (!window.confirm(
                `警告：本次上传 ${paper.filename} 较库中 ${old.filename} 更旧或版本未知。`
                + "确认仍要移除库中记录并替换吗？"
              )) return;
              confirmOlder = true;
            }
            button.disabled = true;
            try {
              const response = await api(
                `/api/papers/${paper.id}/resolve-duplicate`, {
                  method: "POST", headers: {"Content-Type": "application/json"},
                  body: JSON.stringify({
                    existing_id: old.id, action, confirm_older: confirmOlder
                  })
                }
              );
              if (state.selected === response.removed_id) {
                state.selected = ""; showReader(null);
              }
              await refresh();
              toast(`${label}已完成。${response.removed_id ? "已移除旧索引。" : ""}`);
            } catch (error) {
              button.disabled = false; toast(error.message);
            }
          };
          actions.append(button);
        }
        item.append(actions);
      }
    }
    if (paper.duplicate_resolution === "kept_both")
      item.append(el("p", "hint", "已确认：两版均保留。"));
    if (paper.error) item.append(el("div", "paper-alert", paper.error));
    item.onclick = () => selectPaper(paper.id);
    item.onkeydown = (event) => { if (event.key === "Enter") selectPaper(paper.id); };
    folder.append(item);
  }
  if (localOnly) return;
  const scope = $("#scope"), prior = scope.value;
  scope.replaceChildren(new Option("全部已解析文献", ""));
  for (const paper of state.papers.filter(x => x.status === "ready")) {
    scope.append(new Option(paper.title || paper.filename, paper.id));
  }
  if ([...scope.options].some(x => x.value === prior)) scope.value = prior;
  if (state.selected && !state.papers.some(x => x.id === state.selected)) {
    state.selected = ""; showReader(null);
  }
  if (state.selected && state.navigationLoadedId !== state.selected
      && state.papers.some(x => x.id === state.selected && x.status === "ready")) {
    loadNavigation(state.selected);
  }
  showVersionPanel();
  updateCompareChoices();
  updateChatPaperChoices();
  updateTaskChoices();
  updateWritingChoices();
}
function versionPeer(paper) {
  if (!paper || paper.status !== "ready" || !paper.arxiv_id) return null;
  const candidates = state.papers.filter(p => p.status === "ready" && p.id !== paper.id
    && p.arxiv_id === paper.arxiv_id && p.version !== paper.version);
  return candidates.sort((a, b) => (b.version || 0) - (a.version || 0))[0] || null;
}
function showVersionPanel() {
  const paper = state.papers.find(p => p.id === state.selected), other = versionPeer(paper);
  $("#version-panel").hidden = !other;
  if (!other) return;
  const relation = (paper.version || 0) > (other.version || 0) ? "更早" : "更新";
  $("#version-description").textContent =
    `同一 arXiv ID：当前 ${paper.filename}；库中还有 ${other.filename}（${relation}）。对比不会删除任何版本。`;
}
$("#version-compare").onclick = async () => {
  const current = state.papers.find(x => x.id === state.selected), other = versionPeer(current);
  if (!current || !other) return;
  const old = (current.version || 0) < (other.version || 0) ? current : other;
  const latest = old === current ? other : current;
  const box = $("#version-results"); box.replaceChildren(el("p", "hint", "正在对比正文词序列…"));
  try {
    const data = await api(`/api/versions/compare?first=${old.id}&second=${latest.id}`);
    box.replaceChildren();
    box.append(el("p", "hint", `${data.first.filename} → ${data.second.filename}；词序列相似比值 ${Math.round(data.similarity * 100)}%。${data.note}`));
    if (!data.candidates.length) box.append(el("p", "hint", "未发现达到筛选长度的候选差异。"));
    data.candidates.forEach((item, index) => {
      const block = el("div", "diff-block");
      block.append(el("strong", "", `候选 ${index + 1} · ${item.priority} · ${item.kind}`));
      for (const [paper, page, text, prefix] of [
        [old, item.before_page, item.before, "旧"], [latest, item.after_page, item.after, "新"]
      ]) {
        if (!page || !text) continue;
        const link = el("button", "diff-source", `${prefix}版 第 ${page} 页 ↗`);
        link.type = "button"; link.onclick = () => jumpPaperOrNewWorkspace(paper.id, page);
        block.append(link, el("p", "", text));
      }
      box.append(block);
    });
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
};
function showReader(paper, page = 1) {
  const iframe = $("#pdf-view"), empty = $("#reader-empty"), link = $("#open-pdf");
  setPaperDocumentTitle(paper);
  $("#open-workspace").hidden = !paper || paper.status !== "ready";
  $("#inline-reader-toggle").hidden = !paper || paper.status !== "ready";
  $("#source-preview").hidden = true;
  $("#bilingual-reading").hidden = true;
  $("#bilingual-panel").hidden = !paper;
  if (!paper) {
    iframe.hidden = true; iframe.removeAttribute("src"); empty.hidden = false;
    $("#inline-reader").hidden = true;
    inlineReader.active = true;
    ++inlineReader.request;
    inlineReader.layout = null;
    $("#inline-reader-toggle").textContent = "切换原生 PDF 阅读器";
    $("#reader-title").textContent = "选择一篇论文阅读";
    $("#reader-paper-name").textContent = "当前论文：未选择";
    $("#structure-paper-info").replaceChildren(
      el("p", "hint", "选择一篇已解析论文后显示结构化论文信息和摘要中文。"));
    $("#reader-page").textContent = "—"; link.removeAttribute("href");
    state.navigationLoadedId = "";
    $("#reader-navigation").hidden = true;
    $("#structure-panel").hidden = true;
    $("#explain-all-equations").hidden = true;
    $("#equations-all-results").replaceChildren();
    $("#reference-drilldown-panel").hidden = true;
    return;
  }
  $("#structure-panel").hidden = false;
  $("#reference-drilldown-panel").hidden = false;
  const source = `/api/papers/${paper.id}/file#page=${page}`;
  $("#inline-reader").hidden = !inlineReader.active;
  $("#inline-reader-toggle").textContent = inlineReader.active
    ? "切换原生 PDF 阅读器" : "返回带译注 PDF 页面";
  iframe.hidden = inlineReader.active;
  if (inlineReader.active) iframe.removeAttribute("src");
  else iframe.src = source;
  empty.hidden = true;
  link.href = source;
  $("#reader-title").textContent = paper.title || paper.filename;
  $("#reader-paper-name").textContent = `当前论文：${paper.title || paper.filename}`;
  $("#reader-page").textContent = `第 ${page} / ${paper.pages || "?"} 页`;
  state.currentPage = page;
  if (inlineReader.active) loadInlinePage(paper.id, page);
}
const READER_NAV_KEY = "sourcelab-reader-nav-collapsed-v1";
function setReaderNavCollapsed(value) {
  const collapsed = Boolean(value);
  $(".reader-stage").classList.toggle("nav-collapsed", collapsed);
  const button = $("#reader-nav-collapse");
  button.textContent = collapsed ? "→ 展开目录" : "← 收起目录";
  button.setAttribute("aria-expanded", String(!collapsed));
  button.title = collapsed ? "从左侧展开章节目录" : "向左收起章节目录";
  // Keep the chapter tree mounted and its scroll position intact.
  try { localStorage.setItem(READER_NAV_KEY, collapsed ? "1" : "0"); } catch {}
}
$("#reader-nav-collapse").onclick = () =>
  setReaderNavCollapsed(!$(".reader-stage").classList.contains("nav-collapsed"));
try { setReaderNavCollapsed(localStorage.getItem(READER_NAV_KEY) === "1"); }
catch { setReaderNavCollapsed(false); }
const inlineReader = {
  active: true, request: 0, notes: new Map(), autoNotes: new Map(),
  selection: null, layout: null, pageJob: new Map(), dismissed: new Set(),
  notePositions: new Map(), noteSizes: new Map(), noteScroll: new Map(),
  dragging: null, source: "", expandedNotes: new Set()
};
async function exportPaperTranslations(format) {
  if (!state.selected) return toast("请先在文献库选择一篇论文");
  const target = state.selected;
  const button = $(`#inline-export-${format}`);
  button.disabled = true;
  try {
    const response = await fetch(
      `/api/papers/${target}/translations/export?format=${format}`);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "导出失败");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = el("a");
    link.href = url;
    link.download = `sourcelab-translations-${target}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
}
$("#inline-export-md").onclick = () => exportPaperTranslations("md");
$("#inline-export-html").onclick = () => exportPaperTranslations("html");
let inlineResizeTimer = 0, inlineViewportWidth = 0;
const inlinePalette = {
  amber: {mark: "242 202 63", note: "255 238 173"},
  mint: {mark: "92 200 155", note: "209 248 227"},
  sky: {mark: "100 181 239", note: "212 237 255"},
  lilac: {mark: "190 153 228", note: "237 222 252"}
};
function applyInlineAppearance() {
  const shell = $("#inline-page-shell");
  const mark = inlinePalette[$("#inline-mark-color").value] || inlinePalette.amber;
  const note = inlinePalette[$("#inline-note-color").value] || inlinePalette.amber;
  shell.style.setProperty("--inline-mark-rgb", mark.mark);
  shell.style.setProperty("--inline-note-rgb", note.note);
  shell.style.setProperty("--inline-mark-opacity", $("#inline-mark-opacity").value);
  shell.style.setProperty("--inline-note-opacity", $("#inline-note-opacity").value);
  shell.classList.toggle("mark-hidden", $("#inline-mark-hidden").checked);
}
for (const id of ["#inline-mark-color", "#inline-mark-opacity",
  "#inline-mark-hidden", "#inline-note-color", "#inline-note-opacity"]) {
  $(id).addEventListener("input", applyInlineAppearance);
  $(id).addEventListener("change", applyInlineAppearance);
}
applyInlineAppearance();
window.addEventListener("resize", () => {
  if (!inlineReader.active || !state.selected || $("#inline-reader").hidden) return;
  const width = $("#inline-reader").clientWidth;
  if (Math.abs(width - inlineViewportWidth) < 8) return;
  clearTimeout(inlineResizeTimer);
  inlineResizeTimer = setTimeout(() => {
    if (inlineReader.active && state.selected && !$("#inline-reader").hidden)
      loadInlinePage(state.selected, state.currentPage || 1);
  }, 180);
});
function inlineNoteKey(paperId, page) { return `${paperId}:${page}`; }
function hideInlineSelection() {
  inlineReader.selection = null;
  $("#inline-translate-selection").hidden = true;
  $("#inline-ask-selection").hidden = true;
}
function drawInlineNotes(paperId, page) {
  // A refresh may arrive mid-drag; keep the pointer target alive until release.
  if (inlineReader.dragging) return;
  const layer = $("#inline-notes-layer");
  for (const existing of layer.querySelectorAll(".inline-note")) {
    const oldItem = existing._sourceItem;
    const oldContent = existing.querySelector(".inline-note-content");
    if (!oldItem || !oldContent) continue;
    if (oldItem.autoId)
      inlineReader.noteScroll.set(oldItem.autoId, oldContent.scrollTop);
    else oldItem.scrollTop = oldContent.scrollTop;
  }
  layer.replaceChildren();
  const key = inlineNoteKey(paperId, page);
  const items = [
    ...(inlineReader.autoNotes.get(key) || []),
    ...(inlineReader.notes.get(key) || [])
  ];
  for (const item of items) {
    for (const rect of item.rects || []) {
      const mark = el("div", "inline-source-highlight");
      mark.style.left = `${rect.x * 100}%`;
      mark.style.top = `${rect.y * 100}%`;
      mark.style.width = `${rect.w * 100}%`;
      mark.style.height = `${rect.h * 100}%`;
      layer.append(mark);
    }
    const note = el("div", "inline-note");
    note._sourceItem = item;
    const noteKey = item.autoId || item.noteId || "";
    const expanded = inlineReader.expandedNotes.has(noteKey);
    note.classList.toggle("collapsed", !expanded);
    const position = item.autoId ? inlineReader.notePositions.get(item.autoId) : null;
    note.style.left = `${Math.min(98, Math.max(0, (position?.x ?? item.x) * 100))}%`;
    note.style.top = `${Math.min(98, Math.max(0, (position?.y ?? item.y) * 100))}%`;
    const size = item.autoId ? inlineReader.noteSizes.get(item.autoId) : item.size;
    if (size) {
      note.style.width = `${size.width}px`;
      note.style.height = `${size.height}px`;
    }
    const handle = el("div", "inline-note-handle", "⋮⋮ 拖动译注");
    handle.setAttribute("aria-label", "拖动此译注至 PDF 页内其他位置");
    handle.title = "按住拖动译注；原文高亮不移动";
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || inlineReader.dragging ||
          event.target.closest?.("button")) return;
      event.preventDefault();
      event.stopPropagation();
      const shell = $("#inline-page-shell");
      const pageBox = shell.getBoundingClientRect();
      const noteBox = note.getBoundingClientRect();
      if (!pageBox.width || !pageBox.height) return;
      const pointerId = event.pointerId;
      const originX = event.clientX, originY = event.clientY;
      const startX = noteBox.left - pageBox.left, startY = noteBox.top - pageBox.top;
      inlineReader.dragging = {paperId, page};
      note.classList.add("dragging");
      const move = moving => {
        if (moving.pointerId !== pointerId || !inlineReader.dragging) return;
        moving.preventDefault();
        const x = Math.max(0, Math.min(
          Math.max(0, pageBox.width - noteBox.width),
          startX + moving.clientX - originX
        ));
        const y = Math.max(0, Math.min(
          Math.max(0, pageBox.height - noteBox.height),
          startY + moving.clientY - originY
        ));
        const next = {x: x / pageBox.width, y: y / pageBox.height};
        note.style.left = `${next.x * 100}%`;
        note.style.top = `${next.y * 100}%`;
        if (item.autoId) inlineReader.notePositions.set(item.autoId, next);
        else { item.x = next.x; item.y = next.y; }
      };
      const done = ending => {
        if (ending.pointerId !== pointerId) return;
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", done);
        document.removeEventListener("pointercancel", done);
        note.classList.remove("dragging");
        inlineReader.dragging = null;
        if (inlineReader.active && state.selected === paperId
            && state.currentPage === page) drawInlineNotes(paperId, page);
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", done);
      document.addEventListener("pointercancel", done);
    });
    const close = el("button", "inline-note-close", "收起");
    close.type = "button";
    close.title = "收起此段译文，不删除已保存的翻译";
    close.onclick = () => {
      inlineReader.expandedNotes.delete(noteKey);
      drawInlineNotes(paperId, page);
    };
    const content = el("div", "inline-note-content");
    content.append(el("strong", "", "译注 · 请对照原文"),
      el("p", "", item.translation));
    if (item.autoId) {
      content.addEventListener("scroll", () => {
        inlineReader.noteScroll.set(item.autoId, content.scrollTop);
      });
    } else {
      content.addEventListener("scroll", () => { item.scrollTop = content.scrollTop; });
    }
    // Never let a wheel gesture on a translation card scroll/reposition the
    // underlying PDF, even after reaching the top/bottom of the annotation.
    // Handles and the close/resize controls scroll the translation too.
    note.addEventListener("wheel", event => {
      event.preventDefault();
      event.stopPropagation();
      const max = Math.max(0, content.scrollHeight - content.clientHeight);
      if (max > 0) {
        const distance = event.deltaY * (
          event.deltaMode === 1 ? 20 : event.deltaMode === 2
            ? content.clientHeight : 1
        );
        content.scrollTop = Math.max(0, Math.min(max, content.scrollTop + distance));
      }
    }, {passive: false});
    const resize = el("button", "inline-note-resize", "◢");
    resize.type = "button";
    resize.title = "拖动调整译注宽度和高度";
    resize.setAttribute("aria-label", "拖动调整译注宽度和高度");
    resize.addEventListener("pointerdown", event => {
      if (event.button !== 0 || inlineReader.dragging) return;
      event.preventDefault();
      event.stopPropagation();
      const pageBox = $("#inline-page-shell").getBoundingClientRect();
      const box = note.getBoundingClientRect();
      if (!pageBox.width || !pageBox.height) return;
      const startX = event.clientX, startY = event.clientY, pointerId = event.pointerId;
      inlineReader.dragging = {paperId, page};
      note.classList.add("dragging");
      const move = moving => {
        if (moving.pointerId !== pointerId || !inlineReader.dragging) return;
        moving.preventDefault();
        const maxWidth = Math.max(110, pageBox.right - box.left);
        const maxHeight = Math.max(70, pageBox.bottom - box.top);
        const next = {
          width: Math.round(Math.max(Math.min(140, maxWidth),
            Math.min(maxWidth, box.width + moving.clientX - startX))),
          height: Math.round(Math.max(Math.min(78, maxHeight),
            Math.min(maxHeight, box.height + moving.clientY - startY)))
        };
        note.style.width = `${next.width}px`;
        note.style.height = `${next.height}px`;
        if (item.autoId) inlineReader.noteSizes.set(item.autoId, next);
        else item.size = next;
      };
      const done = ending => {
        if (ending.pointerId !== pointerId) return;
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", done);
        document.removeEventListener("pointercancel", done);
        note.classList.remove("dragging");
        inlineReader.dragging = null;
        if (inlineReader.active && state.selected === paperId
            && state.currentPage === page) drawInlineNotes(paperId, page);
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", done);
      document.addEventListener("pointercancel", done);
    });
    const open = el("button", "inline-note-tab",
      `译注 · ${item.translation.slice(0, 18)}${item.translation.length > 18 ? "…" : ""}`);
    open.type = "button";
    open.title = "点击展开已保存的本段译文";
    open.setAttribute("aria-expanded", String(expanded));
    open.onclick = event => {
      event.stopPropagation();
      if (inlineReader.expandedNotes.has(noteKey)) inlineReader.expandedNotes.delete(noteKey);
      else inlineReader.expandedNotes.add(noteKey);
      drawInlineNotes(paperId, page);
    };
    handle.append(close);
    note.append(handle, content, resize);
    note.prepend(open);
    note.title = item.original;
    layer.append(note);
    content.scrollTop = item.autoId
      ? inlineReader.noteScroll.get(item.autoId) || 0
      : item.scrollTop || 0;
  }
}
async function refreshInlineTranslatedNotes(paperId, page) {
  if (!inlineReader.active || state.selected !== paperId || state.currentPage !== page)
    return;
  const key = inlineNoteKey(paperId, page);
  const note = $("#inline-translation-status");
  try {
    const [{jobs}, savedSelections] = await Promise.all([
      api(`/api/translation-jobs?paper_id=${paperId}`),
      api(`/api/papers/${paperId}/inline-translation-notes?page=${page}`),
    ]);
    if (!inlineReader.active || state.selected !== paperId || state.currentPage !== page)
      return;
    const width = inlineReader.layout?.width, height = inlineReader.layout?.height;
    if (!width || !height) return;
    const ownNotes = (savedSelections.notes || []).map(item => {
      const rect = item.rects[0];
      return {noteId: item.id, original: item.source,
        translation: item.translated, rects: item.rects,
        x: Math.min(.82, rect.x + rect.w + .006),
        y: Math.min(.94, rect.y)};
    });
    inlineReader.notes.set(key, [
      ...ownNotes, ...(inlineReader.notes.get(key) || []).filter(item =>
        !item.noteId || !ownNotes.some(current => current.noteId === item.noteId)),
    ]);
    const relevant = jobs.filter(row => row.first_page <= page && page <= row.last_page
      && row.target_language === "zh-CN" && row.processed_units > 0)
      .sort((a, b) => Number(a.demo_ordinal >= 0) - Number(b.demo_ordinal >= 0))
      .slice(0, 100);
    const pages = await Promise.all(relevant.map(row =>
      api(`/api/translation-jobs/${row.id}/page?n=${page}`).catch(() => null)));
    if (!inlineReader.active || state.selected !== paperId || state.currentPage !== page)
      return;
    const saved = [];
    const ordinalSeen = new Set();
    let unplaced = 0;
    for (let index = 0; index < relevant.length; index++) {
      const job = relevant[index], data = pages[index];
      for (const unit of data?.units || []) {
      if (!unit.translated || !Array.isArray(unit.bbox) || unit.bbox.length !== 4)
        continue;
      if (ordinalSeen.has(unit.ordinal)) continue;
      const [x0,y0,x1,y1] = unit.bbox;
      const rect = {x: x0 / width, y: y0 / height,
        w: (x1 - x0) / width, h: (y1 - y0) / height};
      if (![rect.x,rect.y,rect.w,rect.h].every(Number.isFinite)
          || rect.x < 0 || rect.y < 0 || rect.w <= 0 || rect.h <= 0
          || rect.x + rect.w > 1.01 || rect.y + rect.h > 1.01) {
        unplaced++;
        continue;
      }
      ordinalSeen.add(unit.ordinal);
      const autoId = `${job.id}:${page}:${unit.ordinal}`;
      saved.push({autoId, original: unit.original, translation: unit.translated,
        x: Math.min(.82, rect.x + rect.w + .006),
        y: Math.min(.94, rect.y), rects: [rect]});
      }
    }
    inlineReader.autoNotes.set(key, saved);
    drawInlineNotes(paperId, page);
    note.textContent = `本页保留 ${saved.length + ownNotes.length} 条译注标签；`
      + (relevant.some(job => job.status === "running" || job.status === "queued")
        ? "后台翻译中，已完成译文持续保存。" : "点击标签展开，翻页返回仍可查看。");
    const failed = jobs.filter(job => job.first_page <= page && page <= job.last_page
      && job.target_language === "zh-CN" && job.demo_ordinal < 0
      && job.status === "error");
    if (failed.length) note.textContent += ` 当前整页任务 ${failed[0].processed_units}/${
      failed[0].total_units} 块已译，${failed[0].failed_units || "部分"} 块失败；`
      + "其他块继续保存。点“一键翻译当前整页”可确认重试剩余块，详情见折叠任务记录。";
    if (unplaced) note.textContent += ` ${unplaced} 块已有译文但无法可靠定位页内位置，`
      + "可导出 Markdown/HTML 查看，不伪造 PDF 标注。";
  } catch (error) {
    if (state.selected === paperId) note.textContent = `译注载入失败：${error.message}`;
  }
}
async function translateInlinePage(paperId, page, beforeConfirm = null) {
  if (!state.translationConfigured)
    return toast("尚未配置可用翻译服务；PDF 原文仍可阅读");
  const key = inlineNoteKey(paperId, page);
  const button = $("#inline-translate-page");
  button.disabled = true;
  try {
    const jobs = await api(`/api/translation-jobs?paper_id=${paperId}`);
    const existing = jobs.jobs.find(job => job.first_page <= page
      && page <= job.last_page && job.target_language === "zh-CN"
      && job.status === "completed" && job.demo_ordinal < 0);
    if (existing) {
      inlineReader.pageJob.set(key, existing.id);
      await refreshInlineTranslatedNotes(paperId, page);
      toast("该页已有完整译文；已复用本地记录，不重复请求模型");
      return;
    }
    const unfinished = jobs.jobs.find(job => job.first_page === page
      && job.last_page === page && job.target_language === "zh-CN"
      && job.demo_ordinal < 0
      && ["queued","running","paused","error"].includes(job.status));
    if (unfinished) {
      inlineReader.pageJob.set(key, unfinished.id);
      if (unfinished.status === "paused" || unfinished.status === "error") {
        if (!window.confirm(
          `此页有部分译文 ${unfinished.processed_units}/${unfinished.total_units} 块，`
          + `上次失败原因：${unfinished.error || "未知"}。只继续未完成块（可能计费），不重译已成功块？`
        )) return;
        await api(`/api/translation-jobs/${unfinished.id}/resume`, {method: "POST"});
      }
      state.translationJobId = unfinished.id;
      if (state.selected === paperId) {
        await refreshInlineTranslatedNotes(paperId, page);
        await loadTranslationJobs(paperId);
      }
      return;
    }
    const estimate = await api(
      `/api/papers/${paperId}/translation-estimate?first=${page}&last=${page}`
    );
    if (beforeConfirm) beforeConfirm(estimate);
    const mode = estimate.translation_backend === "local"
      ? "本机模型消耗本机算力" : "外部服务可能计费、会接收本页原文";
    if (!window.confirm(`PDF 第 ${page} 页约 ${estimate.characters} 字、`
        + `最多 ${estimate.estimate_calls} 次请求（每文本块一次）。${mode}。`
        + "这会翻译整页所有可提取文本块，已有示例译文不保证减少请求；"
        + "译文按原页保留，可按需导出。确认排队吗？"))
      return;
    const job = await api("/api/translation-jobs", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({paper_id: paperId, first_page: page, last_page: page,
        target_language: "zh-CN", confirm_cost: true})
    });
    inlineReader.pageJob.set(key, job.id);
    state.translationJobId = job.id;
    if (state.selected === paperId) {
      $("#inline-translation-status").textContent =
        `PDF 第 ${page} 页整页翻译已排队（${estimate.units} 块）；已完成的部分会持续保存。`;
      await loadTranslationJobs(paperId);
    }
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
}
$("#inline-translate-page").onclick = () => {
  if (state.selected) translateInlinePage(state.selected, state.currentPage || 1);
};
async function loadInlinePage(paperId, page) {
  const request = ++inlineReader.request;
  const label = $("#inline-page-status");
  label.textContent = `PDF 第 ${page} 页 · PDF.js 正在排版…`;
  inlineReader.layout = null;
  $("#inline-text-layer").replaceChildren();
  $("#inline-page-canvas").hidden = true;
  $("#inline-page-image").hidden = true;
  hideInlineSelection();
  $("#inline-prev").disabled = page <= 1;
  $("#inline-next").disabled = page >= (state.papers.find(p => p.id === paperId)?.pages || 1);
  const stale = () => request !== inlineReader.request || !inlineReader.active
    || state.selected !== paperId || state.currentPage !== page;
  try {
    inlineViewportWidth = $("#inline-reader").clientWidth;
    if (!window.SourceLabPdfJs) await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("PDF.js 加载超时")), 12000);
      window.addEventListener("sourcelab-pdfjs-ready", () => {
        clearTimeout(timeout); resolve();
      }, {once: true});
    });
    if (stale()) return;
    const pdf = await window.SourceLabPdfJs.renderPage(paperId, page, stale);
    if (!pdf || stale()) return;
    inlineReader.source = "pdfjs";
    inlineReader.layout = pdf;
    if (pdf.origin === "ocr") {
      const data = await api(`/api/papers/${paperId}/inline-layout?n=${page}`);
      if (stale()) return;
      inlineReader.source = "ocr";
      for (const span of data.spans) {
        const word = el("span", "inline-ocr-span", span.text);
        word.style.left = `${span.x * 100}%`;
        word.style.top = `${span.y * 100}%`;
        word.style.width = `${span.w * 100}%`;
        word.style.height = `${span.h * 100}%`;
        $("#inline-text-layer").append(word);
      }
    }
    drawInlineNotes(paperId, page);
    label.textContent = `PDF 第 ${page} 页 · ${pdf.origin === "ocr" ?
      "PDF.js 原页 / OCR 定位候选" : "PDF.js 原页 + 同视口可选文字"} · ${
      $("#inline-text-layer").querySelectorAll("span").length} 段`;
    refreshInlineTranslatedNotes(paperId, page);
  } catch (error) {
    if (!stale()) {
      label.textContent = `PDF.js 未能显示本页：${error.message}；可切换原生 PDF 阅读器。`;
      $("#inline-page-canvas").hidden = true;
    }
  }
}
$("#inline-reader-toggle").onclick = () => {
  inlineReader.active = !inlineReader.active;
  const panel = $("#inline-reader");
  panel.hidden = !inlineReader.active;
  $("#pdf-view").hidden = inlineReader.active;
  if (inlineReader.active) $("#pdf-view").removeAttribute("src");
  else if (state.selected)
    $("#pdf-view").src = `/api/papers/${state.selected}/file#page=${state.currentPage || 1}`;
  $("#inline-reader-toggle").textContent = inlineReader.active
    ? "切换原生 PDF 阅读器" : "返回带译注 PDF 页面";
  if (inlineReader.active && state.selected)
    loadInlinePage(state.selected, state.currentPage || 1);
  else { ++inlineReader.request; hideInlineSelection(); }
};
$("#inline-prev").onclick = () => {
  if (state.selected) selectPaper(state.selected, Math.max(1, state.currentPage - 1));
};
$("#inline-next").onclick = () => {
  const max = state.papers.find(p => p.id === state.selected)?.pages || 1;
  if (state.selected) selectPaper(state.selected, Math.min(max, state.currentPage + 1));
};
function clipSelectionToPdfInk(rects, inkRects) {
  if (!Array.isArray(inkRects) || !inkRects.length) return rects;
  const result = [];
  for (const rect of rects) {
    // Browser selection rectangles can cover the PDF.js full text-line box,
    // including whitespace on the right. Intersect with actual PDF text
    // item widths, and never highlight a blank page margin.
    const intersections = inkRects.filter(ink =>
      Math.min(rect.y + rect.h, ink.y + ink.h) -
        Math.max(rect.y, ink.y) > Math.min(rect.h, ink.h) * .2 &&
      Math.min(rect.x + rect.w, ink.x + ink.w) -
        Math.max(rect.x, ink.x) > .0003);
    if (!intersections.length) continue;
    const left = Math.max(rect.x, Math.min(...intersections.map(row => row.x)));
    const right = Math.min(rect.x + rect.w,
      Math.max(...intersections.map(row => row.x + row.w)));
    if (right > left && right <= 1.01)
      result.push({...rect, x:left, w:right-left});
  }
  return result;
}
function showInlineSelectionAction() {
  const selection = window.getSelection?.();
  const text = selection?.toString().trim() || "";
  const layer = $("#inline-text-layer");
  if (!selection?.anchorNode || !selection.focusNode ||
      !layer.contains(selection.anchorNode) || !layer.contains(selection.focusNode) ||
      text.length < 2 || text.length > 12000) return hideInlineSelection();
  const range = selection.getRangeAt(0);
  const anchor = range.getBoundingClientRect();
  const page = $("#inline-page-shell").getBoundingClientRect();
  if (!page.width || !page.height) return hideInlineSelection();
  const rawRects = [...range.getClientRects()].slice(0, 40)
    .filter(rect => rect.width > 1 && rect.height > 1)
    .map(rect => ({
      x: Math.max(0, (rect.left - page.left) / page.width),
      y: Math.max(0, (rect.top - page.top) / page.height),
      w: Math.min(1, rect.width / page.width),
      h: Math.min(1, rect.height / page.height)
    }))
    .filter(rect => rect.x < 1 && rect.y < 1);
  const rects = clipSelectionToPdfInk(
    rawRects, inlineReader.source === "pdfjs" ? inlineReader.layout?.inkRects : []);
  if (!rects.length) return hideInlineSelection();
  inlineReader.selection = {
    paperId: state.selected, page: state.currentPage, text,
    x: Math.max(0, Math.min(1, (anchor.left - page.left) / page.width)),
    y: Math.max(0, Math.min(1, (anchor.bottom - page.top) / page.height)),
    rects
  };
  for (const button of [$("#inline-translate-selection"), $("#inline-ask-selection")]) {
    button.style.left = `${Math.max(0, Math.min(page.width - 145, anchor.left - page.left))}px`;
    button.style.top = `${Math.max(0, anchor.bottom - page.top + 4)}px`;
    button.hidden = false;
  }
}
$("#inline-text-layer").addEventListener("pointerup", showInlineSelectionAction);
$("#inline-text-layer").addEventListener("keyup", showInlineSelectionAction);
$("#inline-ask-selection").onclick = () => {
  const selection = inlineReader.selection;
  if (!selection || state.selected !== selection.paperId || state.currentPage !== selection.page)
    return hideInlineSelection();
  $("#scope").value = selection.paperId;
  $("#ask-quote").value = selection.text.slice(0, 1600);
  refreshAskQuoteChip();
  $("#question").value = "请解释我在 PDF 第 " + selection.page +
    " 页划选的这段话是什么意思，并逐项区分原文事实与解释。";
  hideInlineSelection();
  $("#question").focus();
  $("#assistant-panel").scrollIntoView?.({behavior:"smooth",block:"start"});
  toast("已带入所选原文与 PDF 页码；请检查问题后点击“开始研究流程”。");
};
function refreshAskQuoteChip() {
  const quote = $("#ask-quote").value.trim();
  $("#ask-quote-chip").hidden = !quote;
  $("#ask-quote-label").textContent = quote ? `附原文：${quote.slice(0, 95)}` : "";
}
$("#ask-quote-clear").onclick = () => {
  $("#ask-quote").value = "";
  refreshAskQuoteChip();
};
$("#question").addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!$("#ask-submit").disabled && $("#question").value.trim())
    $("#ask-form").requestSubmit?.();
});
$("#inline-translate-selection").onclick = async () => {
  const selection = inlineReader.selection;
  if (!selection || !inlineReader.active || state.selected !== selection.paperId ||
      state.currentPage !== selection.page) return hideInlineSelection();
  if (!state.translationConfigured)
    return toast("先配置本机或外部翻译模型，再试划线翻译");
  const mode = state.translationMode === "local" ? "本机模型" : "外部翻译服务（可能计费）";
  if (!window.confirm(`向${mode}发送选中的 ${selection.text.length} 个字符？`)) return;
  const button = $("#inline-translate-selection");
  button.disabled = true;
  button.textContent = "翻译中…";
  try {
    const result = await api(
      `/api/papers/${selection.paperId}/inline-translation-notes`, {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({text: selection.text, page_no: selection.page,
        rects: selection.rects, confirm_cost: true})
    });
    if (inlineReader.active && state.selected === selection.paperId &&
        state.currentPage === selection.page) {
      const key = inlineNoteKey(selection.paperId, selection.page);
      const notes = inlineReader.notes.get(key) || [];
      const first = selection.rects[0] || selection;
      notes.push({...selection, noteId: result.id,
        x: Math.min(.82, first.x + first.w + .006), y: first.y,
        original: selection.text, translation: result.translated});
      inlineReader.notes.set(key, notes);
      drawInlineNotes(selection.paperId, selection.page);
    }
  } catch (error) { toast(error.message); }
  finally {
    button.disabled = false;
    button.textContent = "翻译选中原文";
    hideInlineSelection();
    window.getSelection?.()?.removeAllRanges();
  }
};
$("#open-workspace").onclick = () => {
  if (state.selected) openPaperWorkspace(state.selected, state.currentPage || 1);
};
// One diagram draft is shared by the PDF-reading overlay and the writing
// section. IDs/page anchors come only from the checked model JSON; editing
// changes labels, never source bindings or the underlying PDF.
let methodFigureDraft = null;
let methodFigureActive = "";
let methodFigureScale = 1;
function methodEquationCandidate(paperId, pageNo, excerpt) {
  if (!methodFigureDraft?.diagram || methodFigureDraft.paper_id !== paperId) return null;
  const normalize = value => String(value || "").replace(/\s+/g, "").toLowerCase();
  const local = normalize(excerpt);
  const onPage = (methodFigureDraft.equations || []).filter(item => item.page_no === pageNo);
  const exact = onPage.find(item => {
    const other = normalize(item.excerpt);
    return local === other || (other.length >= 35 && local.startsWith(other));
  });
  if (exact) return exact;
  // PDF text can be truncated differently by the two APIs. A unique printed
  // formula number on the same physical page is still a safe identity anchor.
  const printed = String(excerpt || "").match(/\(\s*(\d{1,3})\s*\)\s*$/);
  if (!printed) return null;
  const same = onPage.filter(item =>
    item.excerpt.match(/\(\s*(\d{1,3})\s*\)\s*$/)?.[1] === printed[1]);
  return same.length === 1 ? same[0] : null;
}
function methodFigureNotice(message) {
  const node = $("#method-figure-inline-status");
  node.textContent = message;
  if (!$("#method-figure-float").hidden)
    $("#method-figure-status").textContent = message;
}
function methodFigureScroll() {
  if ($("#method-figure-float").hidden)
    $("#method-figure-inline").scrollIntoView?.({block:"nearest", behavior:"smooth"});
}
function markMethodNodes(exactIds, pageIds = []) {
  for (const svg of [$("#method-figure-inline-preview"), $("#method-figure-svg"),
                     $("#paper-method-draft-preview")])
    for (const group of svg.querySelectorAll("[data-method-node]")) {
      const id = group.getAttribute("data-method-node");
      group.classList.toggle("method-figure-active", exactIds.includes(id));
      group.classList.toggle("method-figure-page-candidate", pageIds.includes(id));
    }
  for (const container of [$("#method-figure-inline-preview"), $("#method-figure-svg")]) {
    const svg = container.querySelector("svg");
    if (!svg || !svg.getAttribute?.("viewBox")) continue;
    const node = [...svg.querySelectorAll("[data-method-node]")].find(group =>
      exactIds.includes(group.getAttribute("data-method-node")) ||
      pageIds.includes(group.getAttribute("data-method-node")));
    if (!node?.getBBox) continue;
    const bounds = node.getBBox();
    const [, , viewWidth, viewHeight] = svg.getAttribute("viewBox").split(/\s+/).map(Number);
    if (viewWidth > 0 && viewHeight > 0) {
      container.scrollLeft = Math.max(0, bounds.x * svg.clientWidth / viewWidth
        - container.clientWidth / 2 + bounds.width / 2);
      container.scrollTop = Math.max(0, bounds.y * svg.clientHeight / viewHeight
        - container.clientHeight / 2 + bounds.height / 2);
    }
  }
}
function applyMethodFigureScale() {
  for (const id of ["#method-figure-inline-preview", "#method-figure-svg"]) {
    const svg = $(id).querySelector("svg");
    if (!svg) continue;
    const base = Number(svg.getAttribute("viewBox")?.split(/\s+/)[2]) || 900;
    svg.style.width = `${Math.round(base * methodFigureScale)}px`;
    svg.style.maxWidth = "none";
  }
  for (const id of ["#method-zoom-value", "#method-float-zoom-value"])
    $(id).textContent = `${Math.round(methodFigureScale * 100)}%`;
}
function changeMethodFigureScale(delta) {
  methodFigureScale = Math.max(.6, Math.min(2.4,
    Math.round((methodFigureScale + delta) * 10) / 10));
  applyMethodFigureScale();
}
for (const [id, delta] of [
  ["#method-zoom-in", .2], ["#method-zoom-out", -.2],
  ["#method-float-zoom-in", .2], ["#method-float-zoom-out", -.2],
]) $(id).onclick = () => changeMethodFigureScale(delta);
$("#method-zoom-reset").onclick = () => {
  methodFigureScale = 1; applyMethodFigureScale();
};
$("#method-float-open").onclick = () => {
  if (!methodFigureDraft?.diagram || methodFigureDraft.paper_id !== state.selected)
    return toast("请先生成当前论文的方法图");
  $("#method-figure-float").hidden = false;
  $("#method-figure-inline").hidden = true;
  $("#paper-method-draft-preview").hidden = true;
  applyMethodFigureScale();
};
function methodFigureMermaid(figure) {
  const safe = value => String(value).replace(/[^\p{L}\p{N}_ \-]/gu, " ").slice(0, 55);
  return ["flowchart LR",
    ...figure.diagram.nodes.map(node =>
      `  ${node.id}["${safe(node.label)} · ${node.formulas.join(", ") || "无公式映射"}"]`),
    ...figure.diagram.edges.map(edge =>
      `  ${edge.from} -->|${safe(edge.label)} · AI推断| ${edge.to}`),
  ].join("\n");
}
function downloadMethodDrawio() {
  if (!methodFigureDraft?.diagram) return toast("请先生成方法图");
  const xml = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  const drawn = $("#method-figure-inline-preview").querySelector("svg");
  const shapes = drawn ? [...drawn.querySelectorAll("[data-method-node]")] : [];
  const nodes = methodFigureDraft.diagram.nodes.map((node, index) => {
    const fills = {input:"#e6f1fb", step:"#e8f4ed", output:"#f3ebfa"};
    const borders = {input:"#397da4", step:"#3d9274", output:"#765ab4"};
    const col = Math.floor(index / 3), row = index % 3;
    const source = shapes.find(shape => shape.getAttribute("data-method-node") === node.id);
    const box = source?.querySelector("rect");
    const x = box ? Number(box.getAttribute("x")) : 40+col*250;
    const y = box ? Number(box.getAttribute("y")) : 40+row*180;
    const label = `${node.label}\n${node.formulas.join("、") || "无公式映射"} · PDF p.${node.page_no}`;
    return `<mxCell id="${node.id}" value="${xml(label)}" style="rounded=1;whiteSpace=wrap;html=0;fillColor=${fills[node.role]};strokeColor=${borders[node.role]};fontSize=14;spacing=12;verticalAlign=middle;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="230" height="160" as="geometry"/></mxCell>`;
  });
  const edges = methodFigureDraft.diagram.edges.map((edge, index) =>
    `<mxCell id="L${index+1}" value="${xml(edge.label + "（AI推断，待核查）")}" style="edgeStyle=orthogonalEdgeStyle;endArrow=block;html=0;rounded=1;dashed=1;strokeColor=#ac804f;fontSize=11;entryX=0;entryY=0.5;exitX=1;exitY=0.5;" edge="1" parent="1" source="${edge.from}" target="${edge.to}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  const contents = `<?xml version="1.0" encoding="UTF-8"?><mxfile host="SourceLab"><diagram name="${xml(methodFigureDraft.title.slice(0, 70))}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${nodes.join("")}${edges.join("")}</root></mxGraphModel></diagram></mxfile>`;
  const href = URL.createObjectURL(new Blob([contents], {type:"application/xml"}));
  const link = el("a");
  link.href = href; link.download = `sourcelab-method-${methodFigureDraft.paper_id}.drawio`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}
function methodFigureTeachingExample(node = null) {
  if (!methodFigureDraft?.diagram) return null;
  const paper = methodFigureDraft.title || "";
  const language = /attention is all you need|transformer|machine translation|翻译/i.test(paper);
  const image = !language && /vision|image|图像|视觉|classification/i.test(paper);
  const segmentation = image && /segment|分割/i.test(paper);
  const multimodal = image && /vision.language|visual.language|多模态|视觉语言/i.test(paper);
  if (!language && !image) return {
    input: "假设输入一份研究对象的数据",
    process: "依次经过图中候选步骤；每一步的真实变换请核对原文",
    output: "得到论文任务的输出候选（此处不推断具体结果）",
    detail: "当前任务类型不足以安全给出具体图像或句子示例。"
  };
  const example = language ? {
    input: "假设一个 batch 含英语短句 “I love cats”",
    process: "输入词变为向量 → 注意力交换位置信息 → 得到上下文化表示",
    output: "解码器给出目标语词的候选概率；不模拟真实翻译结果",
  } : {
    input: multimodal
      ? "假设一个 batch 中取一张猫的照片及一条文字描述（仅作教学）"
      : "假设一个 batch 中取一张猫的照片（仅作教学）",
    process: "各图的像素张量 → 视觉中间表示 → 图中方法步骤逐层处理",
    output: segmentation ? "每张图得到像素级掩码候选；不是实际分割结果"
      : "每张图得到任务输出候选；分类时可理解为类别分数，非模型真实预测",
  };
  const label = `${node?.label || ""} ${node?.explanation || ""}`.toLowerCase();
  const detail = !node ? "点图中任一节点，可看这个假设输入在该环节如何变化。" :
    node.role === "input" ? (
      language ? "这一批中的短句进入模型，词变为输入表示；分词与长度以原文为准。"
      : "这一批中的示例照片转成像素张量；如有文本输入另行编码，尺寸需核对原文。"
    ) : /encoder|编码|backbone|特征|embedding|嵌入/.test(label) ? (
      language ? "示例中各词的输入向量经本节点后成为中间表示；实际堆叠与归一化请核对 PDF。"
      : "示例照片的像素经此节点成为视觉特征；具体骨干、特征尺寸以 PDF 为准。"
    ) : /attention|注意力|自注意力|multi.head|多头/.test(label) ? (
      language
      ? "在注意力环节，示例中各词的位置可汇集其他词的表示；"
        + "具体 Q/K/V 的来源需核对原文。"
      : "在注意力环节，假设各图像区域依据相关性聚合特征；"
        + "图像是否真被分块、Q/K/V 如何定义需核对本篇原文。"
    ) : /fusion|融合|对齐|alignment/.test(label) ? (
      multimodal
      ? "示例照片的视觉特征和文字特征在此形成联合候选；"
        + "具体融合顺序、是否双向由 PDF 决定。"
      : "这里组合上一环节的特征候选；不能仅凭名称断言具体融合算子。"
    ) : /feed.forward|前馈|ffn|transition|变换/.test(label) ? (
      language ? "示例中每个词的中间表示逐位置通过前馈变换；"
        + "权重维度与激活方式以原文为准。"
      : "示例照片的中间特征继续经过本节点的变换；具体运算请核对 PDF。"
    ) : node.role === "output" || /输出|softmax|预测|分类|classification|识别|决策/.test(label) ? (
      language ? "到输出环节，示例的中间表示用于目标语词概率；未模拟真实译文。"
      : "到输出环节，这一 batch 的每张图各自产生候选结果；"
        + "分类可以理解为类别分数，具体类别/指标不从示例推断。"
    ) : "此节点处理上一阶段的中间表示；具体运算看上方 AI 解读与原 PDF，"
      + "不能凭示例自行补写模型模块。";
  return {...example, detail};
}
function renderMethodFigureExample(node = null) {
  const box = $("#method-figure-example");
  if (!box) return;
  const example = methodFigureTeachingExample(node);
  box.replaceChildren();
  if (!example) return;
  box.append(el("strong", "", "教学假设 · 不是论文原有样本或实际运行轨迹"),
    el("p", "method-figure-example-flow",
      `${example.input} → ${example.process} → ${example.output}`),
    el("small", "", (node ? `${node.id} · ${node.label}：` : "") + example.detail));
}
function focusMethodNode(nodeId) {
  if (!methodFigureDraft?.diagram) return;
  const node = methodFigureDraft.diagram.nodes.find(item => item.id === nodeId);
  if (!node) return;
  methodFigureActive = nodeId;
  $("#method-figure-inline").hidden = false;
  const box = $("#method-figure-status");
  box.replaceChildren(
    el("strong", "", `${node.id} · ${node.label} · ${node.source_id} · PDF 第 ${node.page_no} 页`),
    el("p", "method-figure-explanation",
      `AI 解读（待核查）：${node.explanation || "未提供进一步解释"}`),
    el("p", "hint", node.quote
      ? `PDF 可定位原文：${node.quote}；定位不等于语义已证明。`
      : "模型引文未能匹配 PDF，仅可按页核对；不能据此认可 AI 解读。"));
  const jump = el("button", "nav-link", "核对原 PDF 页 ↗");
  jump.type = "button";
  jump.onclick = () => jumpPaperOrNewWorkspace(methodFigureDraft.paper_id, node.page_no);
  box.append(jump);
  $("#method-figure-inline-status").replaceChildren(
    el("strong", "", `${node.id} · ${node.label} · PDF 第 ${node.page_no} 页（待核查）`),
    el("span", "", ` ${node.explanation || ""}`));
  renderMethodFigureExample(node);
  markMethodNodes([nodeId]);
  methodFigureScroll();
}
function focusMethodFormula(paperId, equationId, pageNo) {
  if (!methodFigureDraft?.diagram || methodFigureDraft.paper_id !== paperId) {
    $("#method-figure-request-status").textContent =
      "请先在本区生成当前论文的方法图，再点击公式定位；不会自动调用模型。";
    $("#method-figure-request-status").scrollIntoView?.({block:"nearest"});
    return;
  }
  $("#method-figure-inline").hidden = false;
  const matches = methodFigureDraft.diagram.nodes.filter(item =>
    item.formulas.includes(equationId));
  if (matches.length) return focusMethodNode(matches[0].id);
  methodFigureActive = "";
  const candidates = methodFigureDraft.diagram.nodes.filter(item =>
    pageNo && item.page_no === pageNo);
  markMethodNodes([], candidates.map(item => item.id));
  const label = equationId || "这条公式";
  const notice = candidates.length
    ? `${label} 未被模型明确绑定节点；橙色虚线仅突出 PDF 第 ${pageNo} 页的 ${
      candidates.length} 个同页候选步骤，不代表该公式属于这些步骤。`
    : `${label} 未被模型明确绑定节点，且该页无流程候选；不能臆测其位置。请核对原 PDF。`;
  methodFigureNotice(notice);
  methodFigureScroll();
}
function renderPaperMethodDiagram(target) {
  if (!methodFigureDraft?.diagram) return;
  const nodes = methodFigureDraft.diagram.nodes.map(node => ({
    ...node, kind: "source", source_quote: node.quote,
  }));
  const svg = renderMethodSvg(nodes, methodFigureDraft.diagram.edges);
  svg.setAttribute("aria-label", `《${methodFigureDraft.title}》的 AI 方法图草稿，箭头未经核验`);
  for (const group of svg.querySelectorAll("[data-method-node]")) {
    const id = group.getAttribute("data-method-node");
    group.setAttribute("role", "button"); group.setAttribute("tabindex", "0");
    group.onclick = () => focusMethodNode(id);
    group.onkeydown = event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault(); focusMethodNode(id);
      }
    };
    if (id === methodFigureActive) group.classList.add("method-figure-active");
  }
  target.replaceChildren(svg);
  if (target === $("#method-figure-svg") || target === $("#method-figure-inline-preview"))
    applyMethodFigureScale();
}
function renderPaperMethodDraft() {
  if (!methodFigureDraft?.diagram) return;
  $("#method-figure-title").textContent = `《${methodFigureDraft.title}》· 方法草稿`;
  renderPaperMethodDiagram($("#method-figure-svg"));
  renderPaperMethodDiagram($("#method-figure-inline-preview"));
  renderMethodFigureExample();
  if ($("#paper-method-draft").open && methodFigureDraft.paper_id === state.selected)
    renderPaperMethodDiagram($("#paper-method-draft-preview"));
  $("#paper-method-mermaid").textContent = methodFigureMermaid(methodFigureDraft);
  const fields = $("#method-figure-fields");
  fields.replaceChildren();
  for (const item of [
    ...methodFigureDraft.diagram.nodes.map(node =>
      ({node, label: `${node.id} · PDF 第 ${node.page_no} 页${node.formulas.length ?
        " · " + node.formulas.join("、") : ""}`})),
    ...methodFigureDraft.diagram.edges.map(edge =>
      ({node: edge, label: `${edge.from} → ${edge.to}（AI 推断箭头）`})),
  ]) {
    const row = el("label", "method-figure-edit-row");
    row.append(el("span", "", item.label));
    const input = el("input");
    input.type = "text"; input.maxLength = 55; input.value = item.node.label;
    input.onchange = () => {
      const value = input.value.trim();
      if (value.length < 2 || value.length > 55) {
        input.value = item.node.label;
        return toast("标签须为 2–55 字；来源和公式编号不能在此修改");
      }
      item.node.label = value;
      renderPaperMethodDiagram($("#method-figure-svg"));
      if ($("#paper-method-draft").open)
        renderPaperMethodDiagram($("#paper-method-draft-preview"));
      $("#paper-method-mermaid").textContent = methodFigureMermaid(methodFigureDraft);
    };
    row.append(input);
    if (item.node.explanation != null) {
      const explanation = el("textarea");
      explanation.maxLength = 200; explanation.rows = 2;
      explanation.value = item.node.explanation;
      explanation.onchange = () => {
        const value = explanation.value.trim();
        if (value.length < 12 || value.length > 200) {
          explanation.value = item.node.explanation;
          return toast("AI 解读修改须为 12–200 字");
        }
        item.node.explanation = value;
        if (methodFigureActive === item.node.id) focusMethodNode(item.node.id);
      };
      row.append(explanation);
    }
    fields.append(row);
  }
}
$("#method-figure-generate").onclick = async () => {
  const paperId = state.selected;
  if (!paperId) return toast("请先选择已解析的论文");
  const status = $("#method-figure-request-status");
  if (!state.modelConfigured) {
    status.textContent = "当前服务未配置模型；请检查本机 .env，保存后重启服务。";
    return;
  }
  if (!window.confirm("将当前论文的方法段落和最多 10 条编号公式候选发送给模型，"
    + "进行一次可能计费的 AI 方法图生成？原文与箭头仍需人工核对。")) return;
  const button = $("#method-figure-generate");
  button.disabled = true;
  status.textContent = "正在生成方法图并核对来源编号…";
  try {
    const result = await api(`/api/papers/${paperId}/method-figure`, {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({confirm_cost: true}),
    });
    if (state.selected !== paperId) return;
    if (!result.diagram) {
      status.textContent = `方法图未通过校验：${result.message} · 审计 #${result.audit_id || "未记录"}`;
      return;
    }
    methodFigureDraft = result; methodFigureActive = "";
    status.textContent = `${
      result.diagram.partial ? "部分方法图草稿已生成（低可信节点已丢弃）" : "方法图草稿已生成"
    } · 审计 #${result.audit_id}。点击公式可高亮对应节点。`;
    $("#method-figure-status").textContent = `${result.note} · 审计 #${result.audit_id}${
      result.usage?.total_tokens ? ` · ${result.usage.total_tokens} tokens` : ""}`;
    $("#method-figure-float").hidden = true;
    $("#method-figure-inline").hidden = false;
    $("#method-figure-inline-status").textContent = `${result.message} 点击下方公式可定位；若只有同页候选，橙色虚线不表示语义对应。`;
    renderPaperMethodDraft();
    for (const id of ["#method-figure-warnings", "#method-figure-inline-warnings"]) {
      const warningBox = $(id);
      warningBox.replaceChildren();
      if (result.diagram.warnings?.length) {
        const warnings = el("details", "method-figure-warnings");
        warnings.open = true;
        warnings.append(el("summary", "",
          `来源核查：${result.diagram.warnings.length} 项待注意（请先看）`));
        for (const warning of result.diagram.warnings)
          warnings.append(el("p", "paper-alert", warning));
        warningBox.append(warnings);
      }
    }
    methodFigureScroll();
    toast("方法图已在公式区生成；可点击公式定位，或按“浮动放大”查看");
  } catch (error) {
    status.textContent = error.message === "未知接口"
      ? "此页面连接的仍是旧版 SourceLab 服务（方法图接口不存在）。请重启本地 Python 服务并刷新网页；重启不会自动调用模型。"
      : `方法图请求失败：${error.message}`;
  }
  finally { button.disabled = false; }
};
$("#method-figure-close").onclick = () => {
  $("#method-figure-float").hidden = true;
  if (methodFigureDraft?.paper_id === state.selected)
    $("#method-figure-inline").hidden = false;
};
$("#method-figure-export").onclick = () =>
  downloadSvg($("#method-figure-svg").querySelector("svg"), "paper_method_draft");
$("#method-figure-drawio").onclick = downloadMethodDrawio;
$("#paper-method-drawio").onclick = downloadMethodDrawio;
$("#paper-method-reuse").onclick = () => {
  if (!methodFigureDraft?.diagram || methodFigureDraft.paper_id !== state.selected)
    return toast("请先在文档结构总览生成当前论文的方法图");
  $("#paper-method-draft").open = true;
  renderPaperMethodDiagram($("#paper-method-draft-preview"));
  toast("已复用原论文方法图；这不是你的新研究方案");
};
$("#method-figure-drag").onpointerdown = event => {
  if (event.target.closest("button")) return;
  const panel = $("#method-figure-float");
  const bounds = panel.getBoundingClientRect();
  const startX = event.clientX, startY = event.clientY;
  const move = next => {
    panel.style.left = `${Math.max(0, Math.min(window.innerWidth - 90,
      bounds.left + next.clientX - startX))}px`;
    panel.style.top = `${Math.max(0, Math.min(window.innerHeight - 70,
      bounds.top + next.clientY - startY))}px`;
    panel.style.right = "auto"; panel.style.bottom = "auto";
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop, {once: true});
};
function resetStructureResults(...items) {
  // Keep formula actions, batch reviews and the method diagram together on
  // structure refresh rather than dropping their listeners and draft state.
  const persistent = [
    $("#equation-actions"), $("#equations-all-results"), $("#method-figure-inline"),
  ];
  for (const node of persistent) node.parentNode?.removeChild(node);
  $("#structure-results").replaceChildren(...persistent, ...items);
}
function askAboutGeneratedText(element, paperId, pageNo, originalExcerpt, label) {
  const selection = window.getSelection?.();
  const selected = selection?.toString().trim() || "";
  const selectedInside = selected && element?.contains?.(selection.anchorNode)
    && element?.contains?.(selection.focusNode);
  const generated = (selectedInside ? selected : element?.textContent || "")
    .replace(/\s+/g, " ").slice(0, 310);
  if (generated.length < 4) return toast("请先选中一段要追问的解读");
  if (paperId) $("#scope").value = paperId;
  $("#chat-mode").value = "qa";
  // Generated text is a question to audit, never PDF evidence.
  const source = String(originalExcerpt || "").slice(0, 1600);
  $("#ask-quote").value = source;
  refreshAskQuoteChip();
  $("#review-query").value = source.length >= 35 ? source.slice(0, 260) : "";
  $("#question").value = (`请核对 SourceLab 的「${label}」是否真正符合 PDF 原文：`
    + `「${generated.slice(0, 165)}」。分清原文事实、系统解释与不确定项，`
    + "如有错误请纠正。").slice(0, 300);
  $("#question").focus();
  $("#assistant-panel").scrollIntoView?.({behavior:"smooth", block:"start"});
  toast("已带入提问；系统解释不是论文证据，请检查后按 Enter");
}
function renderStructure(data, paperId) {
  const box = $("#structure-results");
  resetStructureResults();
  const info = $("#structure-paper-info");
  info.replaceChildren();
  renderStructurePaperInfo(paperId, info);
  box.append(el("p", "hint structure-guide", data.note));
  if (data.extraction_audit) box.append(el("p", "paper-alert",
    `提取质量：OCR 页 ${data.extraction_audit.ocr_pages?.length || 0}；`
    + "表格单元格／公式符号尚未语义验证。"
    + "图表及公式以原 PDF 截图为准，不将文本候选当作准确还原。"));
  if (data.symbol_note) box.append(el("p", "paper-alert", data.symbol_note));
  const allButton = $("#explain-all-equations");
  allButton.hidden = !data.equations?.length;
  if (data.equations?.length) allButton.textContent =
    `按顺序解释${data.equations.length <= 20 ? "全部已识别的" : "前 20 条已识别的"}编号公式（当前识别 ${data.equations.length} 条；需有效模型）`;
  if (Object.values(data.truncated || {}).some(Boolean))
    box.append(el("p", "paper-alert", "部分类型已达到展示上限；这里不是完整清单，请打开原 PDF 核查。"));
  box.append(el("p", "hint structure-guide",
    "论文信息和摘要见本总览开头；下方继续展示图表、公式、参考文献与附录候选。"));
  const layoutPages = new Map();
  // Figure explanations are always manual and separately confirmed. This
  // intentionally has no IntersectionObserver or scroll-triggered requests.
  function askAboutStructure(entry, kind) {
    if (state.selected !== paperId) return;
    $("#scope").value = paperId;
    $("#chat-mode").value = "qa";
    $("#ask-quote").value = entry.excerpt.slice(0, 1600);
    refreshAskQuoteChip();
    $("#question").value = `请解释《${state.papers.find(p => p.id === paperId)?.title || "这篇论文"}》`
      + `PDF 第 ${entry.page_no} 页的${kind}，区分原文描述和辅助理解；`
      + "如仅有截图或文字识别错误，请说明不能确定哪些信息。";
    $("#review-query").value = "";
    $("#question").focus();
    $("#assistant-panel").scrollIntoView?.({behavior:"smooth",block:"start"});
    toast("已把候选加入提问框；请检查文字并按 Enter，模型调用仍需确认");
  }
  function formulaLatexCandidate(entry) {
    // Explicit, narrowly whitelisted *typesetting* of one indexed string.
    // OCR may be wrong; never reconstruct an incomplete QK/sqrt fraction.
    const normalized = String(entry.excerpt || "").replace(/\s+/g," ").trim();
    if (/^FFN\(x\)\s*=\s*max\(0,\s*xW1\s*\+\s*b1\)\s*W2\s*\+\s*b2\s*\(2\)$/i.test(normalized))
      return String.raw`\operatorname{FFN}(x)=\max(0,xW_{1}+b_{1})W_{2}+b_{2}`;
    return "";
  }
  function renderSafeFormula(entry, row) {
    const math = formulaLatexCandidate(entry);
    if (!math) return;
    const display = el("div", "structure-equation-katex");
    row.append(display);
    if (!window.katex?.render) {
      display.textContent = "KaTeX 静态资源未就绪；请以原始 OCR/PDF 截图为准。";
      return;
    }
    try {
      window.katex.render(math, display, {
        displayMode:true, throwOnError:true, trust:false,
        strict:"error", maxExpand:20, maxSize:8,
      });
      row.append(el("p", "structure-katex-warning",
        "KaTeX 仅排版与上方 OCR/文本匹配的候选，W1 等下标系排版规则；"
        + "未校验公式数学意义或所有符号，务必查看原 PDF 截图。"));
    } catch {
      display.textContent = "公式排版失败；保留原始 OCR/PDF 截图以供核对。";
    }
  }
  function addManualFormulaTypesetting(row) {
    const editor = el("details", "structure-tex-editor");
    editor.append(el("summary", "", "可选 · 对照 PDF 手动输入公式（KaTeX 排版）"));
    const input = el("textarea");
    input.rows = 2; input.maxLength = 1200;
    input.placeholder = "请对照原 PDF 手动输入完整 LaTeX；不修改原文，不自动还原 OCR 缺失符号。";
    input.setAttribute("aria-label", "人工校对后的 LaTeX 输入");
    const preview = el("div", "structure-equation-katex");
    const render = el("button", "btn light", "仅排版我输入的公式");
    render.type = "button";
    render.onclick = () => {
      const source = input.value.trim();
      if (!source || source.length > 1200) return toast("先输入 1–1200 字的 LaTeX");
      if (!window.katex?.render) return toast("本地 KaTeX 尚未就绪，原 PDF 仍可查看");
      try {
        window.katex.render(source, preview, {
          displayMode:true, throwOnError:true, trust:false,
          strict:"error", maxExpand:20, maxSize:8,
        });
      } catch {
        preview.textContent = "LaTeX 排版失败；请检查手动输入，不会修改原 PDF。";
      }
    };
    editor.append(input, render, el("p", "hint",
      "LaTeX 是数学公式的文本写法；KaTeX 只负责把你手动输入的写法排版成好看的公式，"
      + "不会识别 PDF 或修复 OCR。请先看原图再输入；这里不会修改原 PDF。"), preview);
    row.append(editor);
  }
  async function explainOriginalFigure(entry, index, row, button, preapproved = false) {
    if (state.selected !== paperId) return;
    if (!state.modelConfigured) {
      row.append(el("p", "hint", "模型未配置；原图与图注仍可核对，不会伪造中文分析。"));
      return;
    }
    if (button.disabled) return;
    if (!preapproved && !window.confirm(
      "将本图的图注与同页邻近文字发送至模型生成中文理解草稿；"
      + "本次请求可能计费，不发送图像像素。继续吗？")) return;
    button.disabled = true;
    const box = row.querySelector(".structure-figure-analysis")
      || el("div", "structure-figure-analysis");
    box.replaceChildren(
      el("p", "hint", "正在核对 PDF 图注并生成中文解读；原图仍需人工查看。"));
    if (!box.parentNode) row.append(box);
    try {
      const result = await api(`/api/papers/${paperId}/figure-explanation`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({caption_index:index, confirm_cost:true,
          retry: button.dataset.retry === "1"}),
      });
      if (state.selected !== paperId) return;
      box.replaceChildren();
      box.append(el("strong", "",
        result.status === "evidence_only"
          ? "中文图注定位 · AI 解读未通过校验"
          : "中文图表解读 · AI 待核查"));
      const marker = String(result.answer || "").indexOf("\n原文片段 [");
      const answer = el("p", "method-figure-explanation research-followup-source",
        marker >= 0 ? result.answer.slice(0, marker) : result.answer);
      box.append(answer, el("p", "hint",
        `${result.note} · 本轮 ${result.cached ? "复用缓存" :
          `${result.attempted_calls || 0} 次模型请求`} · 审计 #${result.audit_id}`));
      const follow = el("button", "btn light", "选中解释追问／纠错 ↗");
      follow.type = "button";
      follow.onclick = () => askAboutGeneratedText(
        answer, paperId, entry.page_no, entry.excerpt,
        `图表${index + 1}的中文解读`);
      box.append(follow);
      const sources = el("details", "structure-figure-sources");
      sources.append(el("summary", "", `查看可追溯图注及 PDF 第 ${entry.page_no} 页来源`));
      sources.append(el("p", "nav-snippet", result.source?.content || entry.excerpt));
      if (marker >= 0) sources.append(el("p", "nav-snippet",
        result.answer.slice(marker+1)));
      const jump = el("button", "nav-link", "打开原 PDF 页面核对 ↗");
      jump.type = "button";
      jump.onclick = () => selectPaper(paperId, entry.page_no);
      sources.append(jump);
      box.append(sources);
      if (result.failure) {
        const retry = el("button", "btn light", "AI 解读未通过 · 仅重试本图");
        retry.type = "button";
        retry.onclick = () => {
          button.dataset.retry = "1";
          explainOriginalFigure(entry,index,row,button);
        };
        box.append(retry);
        box.append(el("p", "paper-alert",
          `拒绝展示未核实解释的原因：${result.failure}。单图重试可能再次计费。`));
      } else button.dataset.retry = "0";
    } catch (error) {
      box.replaceChildren(el("strong", "", "中文图表解读未生成"),
        el("p", "paper-alert", error.message),
        el("p", "hint", "原 PDF 截图仍可核对；网络/鉴权失败不会自动反复请求。"));
    } finally { button.disabled = false; }
  }
  async function showOriginalCrop(entry, row, button) {
    if (state.selected !== paperId) return;
    button.disabled = true;
    button.textContent = "正在从 PDF 截图…";
    try {
      if (!layoutPages.has(entry.page_no))
        layoutPages.set(entry.page_no, api(
          `/api/papers/${paperId}/layout?page=${entry.page_no}`
        ));
      const layout = await layoutPages.get(entry.page_no);
      if (state.selected !== paperId) return;
      const reference = entry.excerpt.match(/^(fig(?:ure)?\.?|table)\s*(\d{1,3})/i);
      const index = (layout.visuals || []).findIndex(visual => {
        const kind = reference?.[1]?.toLowerCase().startsWith("table") ?
          "table_crop_candidate" : "figure_crop_candidate";
        return visual.type === kind &&
          Number(visual.label.match(/\d+/)?.[0]) === Number(reference?.[2]);
      });
      if (index < 0) throw new Error("该页未检测到对应的可截取区域；请点击页码打开原 PDF。");
      const url = `/api/papers/${paperId}/visual-crop?page=${entry.page_no}&visual=${index}`;
      const image = el("img", "structure-crop-image");
      image.loading = "lazy";
      image.alt = `${entry.excerpt.slice(0, 100)}，从原 PDF 第 ${entry.page_no} 页截取的候选图表`;
      image.onerror = () => {
        image.remove();
        row.append(el("p", "paper-alert", "截图加载失败，请点击页码核对 PDF。"));
      };
      image.src = url;
      const warning = el("p", "hint", "原 PDF 局部截图（候选区域；可能包含相邻正文或不完整，请核对整页）。");
      const open = el("a", "btn light", "在新标签放大截图 ↗");
      open.href = url; open.target = "_blank"; open.rel = "noopener";
      row.append(image, warning, open);
      button.hidden = true;
    } catch (error) {
      button.textContent = "重试截图";
      row.append(el("p", "hint", error.message));
    } finally {
      button.disabled = false;
    }
  }
  function addGroup(title, entries, labelFor, depth = 0, cropped = false, kind = "") {
    const section = el("details", `structure-group structure-group-${kind || "other"}`);
    if (cropped) section.open = true;
    section.append(el("summary", "", `${title}（${entries.length}）`));
    if (kind === "equations") {
      section.append($("#equation-actions"));
      const reviews = $("#equations-all-results");
      section.append(reviews);
      section.append($("#method-figure-inline"));
      if (entries.length || reviews.children.length) section.open = true;
    }
    if (!entries.length) section.append(el("p", "hint", "未识别；不代表原文没有该结构。"));
    const addRows = (items, nested) => {
      items.forEach((item, index) => {
        const link = el("button", "nav-link structure-link", `${labelFor(item)} · p.${item.page_no}`);
        link.type = "button";
        link.style.paddingLeft = `${Math.min(3, nested) * 18 + 8}px`;
        link.onclick = () => selectPaper(paperId, item.page_no);
        if (cropped) {
          const row = el("div", "structure-crop-row");
          row.append(link);
          const crop = el("button", "btn light", "从原 PDF 截图");
          crop.type = "button";
          crop.onclick = () => showOriginalCrop(item, row, crop);
          row.append(crop);
          const ask = el("button", "btn light", "放入原文提问 ↗");
          ask.type = "button"; ask.onclick = () => askAboutStructure(item, "图注/表题");
          row.append(ask);
          const analysis = el("button", "btn light", "AI 中文解释/分析");
          analysis.type = "button";
          analysis.disabled = false;
          analysis.onclick = () => explainOriginalFigure(item, index, row, analysis);
          row.append(analysis);
          section.append(row);
          if (index < 6) crop.onclick();
        } else if (title.startsWith("公式")) {
          const row = el("div", "structure-crop-row");
          row.append(link);
          if (item.source === "ocr_geometry_candidate")
            row.append(el("p", "paper-alert",
              "扫描页：仅从公式编号与同一水平带的 OCR 数学行得到定位候选；"
              + "OCR 可能漏掉分母、上下标或整行，请先看下方原 PDF 像素截图。"));
          link.onclick = () => {
            selectPaper(paperId, item.page_no);
            const equation = methodEquationCandidate(paperId, item.page_no, item.excerpt);
            if (methodFigureDraft?.paper_id === paperId)
              focusMethodFormula(paperId, equation?.id || "", item.page_no);
          };
          const locate = el("button", "btn light", "在方法图中定位");
          locate.type = "button";
          locate.onclick = () => {
            const candidate = methodEquationCandidate(paperId, item.page_no, item.excerpt);
            focusMethodFormula(paperId, candidate?.id || "", item.page_no);
          };
          row.append(locate);
          const ask = el("button", "btn light", "放入原文提问 ↗");
          ask.type = "button"; ask.onclick = () => askAboutStructure(item, "编号公式候选");
          row.append(ask);
          renderSafeFormula(item, row);
          addManualFormulaTypesetting(row);
          if (item.pdf_text_preview && item.pdf_text_preview !== item.excerpt)
            row.append(el("p", "nav-snippet",
              `原 PDF 同行文本拼合（仍可能丢失上下标/分式）：${item.pdf_text_preview}`));
          const match = item.excerpt.match(/\((\d{1,3})\)\s*$/);
          if (match) {
            const url = `/api/papers/${paperId}/equation-crop?page=${item.page_no}&number=${match[1]}`;
            const open = el("button", "btn light", "查看原 PDF 公式截图");
            open.type = "button";
            open.onclick = () => {
              const image = el("img", "equation-source-image");
              image.alt = `原 PDF 第 ${item.page_no} 页公式 (${match[1]}) 截图候选；需对照整页`;
              image.loading = "lazy";
              image.onerror = () => {
                image.remove();
                row.append(el("p", "paper-alert", "此编号公式无法可靠截图，打开原 PDF 核查"));
              };
              image.src = url;
              row.append(image, el("p", "hint", "来自原 PDF 像素；抽取文本有方框或符号缺损时请以原图为准。"));
              open.hidden = true;
            };
            row.append(open);
          }
          section.append(row);
        } else {
          section.append(link);
        }
        if (item.children) addRows(item.children, nested + 1);
      });
    };
    addRows(entries, depth);
    box.append(section);
  }
  addGroup("图表 · 原图与图注", data.captions, item => item.excerpt, 0, true, "figures");
  addGroup("公式 · 编号与原图", data.equations, item => item.excerpt, 0, false, "equations");
  if (methodFigureDraft?.paper_id === paperId) {
    $("#method-figure-inline").hidden = !$("#method-figure-float").hidden;
    renderPaperMethodDraft();
  } else {
    $("#method-figure-inline").hidden = true;
    $("#method-figure-inline-preview").replaceChildren();
    $("#method-figure-example").replaceChildren();
    $("#method-figure-inline-warnings").replaceChildren();
  }
  addGroup("附录候选", data.appendices, item => item.excerpt, 0, false, "appendices");
  addGroup("参考文献区域位置", data.references.headings,
    item => item.excerpt, 0, false, "references");
  box.append(el("p", "hint structure-footnote",
    "按编号或作者—年份形式查看候选、查询官方元数据并确认下载：请到左侧文献库的“参考文献下钻”操作。"));
  // No automatic model calls on structure load or scroll.
}
$("#explain-all-equations").onclick = async () => {
  const paperId = state.selected;
  if (!paperId) return toast("请先选中已解析的论文");
  if (!window.confirm(
    "一次点击会将最多 20 条已识别公式分成每组最多 4 条，按顺序发起最多 5 次模型请求；"
    + "没有缓存的组可能计费；相同原文、相同模型已通过校验的组将复用。"
    + "若某组失败，会停止后续调用。确认发送剩余的公式及同页短上下文吗？"
  )) return;
  const button = $("#explain-all-equations");
  const area = $("#equations-all-results");
  button.disabled = true;
  const group = area.closest?.(".structure-group-equations");
  if (group) group.open = true;
  area.replaceChildren(el("p", "hint", "正在按 PDF 页准备全部公式证据；即使模型失败也会显示原始候选…"));
  try {
    const result = await api(`/api/papers/${paperId}/equations/explain-all`, {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({confirm_cost: true}),
    });
    if (state.selected !== paperId) return;
    area.replaceChildren(
      el("h3", "", `联合公式审查：${result.count}/${result.total_candidates} 条已识别候选（非全文全部公式）`),
      el("p", "hint", result.warning),
      el("p", result.status === "draft_needs_review" ? "capability-note" : "paper-alert",
        `${result.message} · 审计 #${result.audit_id}`)
    );
    if (result.attempted_groups) area.append(el(
      "p", "hint",
      `本次实际向模型请求 ${result.attempted_groups} 组；复用 ${
        result.reused_groups || 0} 组；累计完成 ${
        result.completed_groups}/${result.total_groups} 组。`
    ));
    if (result.redacted_numeric_fields?.length) area.append(el("p", "paper-alert",
      `以下字段出现当前公式/同页短上下文没有的数值，已隐藏该字段而保留其余草稿：${
        result.redacted_numeric_fields.join("、")}。需核对是否跨公式引用或模型臆测。`));
    if (result.system_added_labels?.length) area.append(el("p", "paper-alert",
      `模型漏标 ${result.system_added_labels.length} 处本条证据编号（${
        result.system_added_labels.slice(0, 12).join("、")}）；系统仅在短引文与原文匹配、`
      + "且未错引别条公式时补上编号。补标不代表论断获得语义证明，请核对原文。"));
    if (result.system_quote_anchors?.length) area.append(el("p", "paper-alert",
      `模型给出的 ${result.system_quote_anchors.join("、")} 短引文无法逐字定位；`
      + "系统改为显示对应 PDF 抽取的公式原始文字作为定位锚点。"
      + "该锚点不是模型论断的证据证明，请亲自核对 PDF 原图。"));
    if (result.thinking_mode === "disabled") area.append(el(
      "p", "hint",
      "本次 DeepSeek Flash 结构化解释已关闭默认高强度思考模式，避免推理耗尽输出上限；"
      + "这不保证解释正确，仍须逐条核对 PDF。"
    ));
    if (result.missing_number_candidates?.length) area.append(el(
      "p", "paper-alert",
      `检测到编号间隔：(${result.missing_number_candidates.join(")、(")})；可能漏检、跨页排版错序或原文编号不连续，`
      + "不能自动断言这些公式不存在。请到 PDF 核对。"
    ));
    if (result.truncated) area.append(el("p", "paper-alert",
      "候选超过单次 20 条上限，未覆盖的公式不能称已解释；仍可点击下方原始公式跳转 PDF。"));
    if (result.usage?.total_tokens) area.append(el("p", "metering",
      `本次模型返回 ${result.usage.total_tokens} tokens；${
        result.usage.estimated_cost_usd == null ? "费用无可靠单价，须查看服务商账单" :
          `本地价格估算 $${result.usage.estimated_cost_usd}`
      }`));
    else if (result.attempted_groups) area.append(el("p", "metering",
      "模型未返回可核验的 Token 用量；不能据此断言未计费，请核对服务商账单。"));
    result.equations.forEach((entry, i) => {
      const explanation = result.draft?.equations?.[i];
      const card = el("details", "equation-batch-row");
      card.open = Boolean(explanation);
      card.append(el("summary", "",
        `${entry.source_id} · PDF 第 ${entry.page_no} 页 · ${
          entry.formula.slice(0, 100)}`));
      card.append(el("p", "equation-raw", entry.formula));
      if (entry.pdf_text_preview &&
          entry.pdf_text_preview !== entry.formula)
        card.append(el("p", "nav-snippet",
          `PDF 文字位置拼合（不代表准确数学公式）：${entry.pdf_text_preview}`));
      const jump = el("button", "btn light", `核对 PDF 第 ${entry.page_no} 页`);
      jump.type = "button";
      jump.onclick = () => selectPaper(paperId, entry.page_no);
      card.append(jump);
      const locate = el("button", "btn light", "在方法图中定位此公式");
      locate.type = "button";
      locate.onclick = () => {
        const candidate = methodEquationCandidate(paperId, entry.page_no, entry.formula);
        focusMethodFormula(paperId, candidate?.id || "", entry.page_no);
      };
      card.append(locate);
      const printedNumber = entry.formula.match(/\((\d{1,3})\)\s*$/);
      if (printedNumber) {
        const sourceImage = el("img", "equation-source-image");
        sourceImage.loading = "lazy";
        sourceImage.alt = `原 PDF 第 ${entry.page_no} 页编号公式 ${printedNumber[1]} 的像素截图，非 LaTeX`;
        sourceImage.src =
          `/api/papers/${paperId}/equation-crop?page=${entry.page_no}&number=${printedNumber[1]}`;
        sourceImage.onerror = () => {
          sourceImage.remove();
          card.append(el("p", "paper-alert", "公式截图不可用，请点页码打开原 PDF 核对。"));
        };
        card.append(sourceImage);
      }
      if (entry.context) card.append(el("p", "nav-snippet",
        `同页文本候选（可能双栏错序）：${entry.context}`));
      if (explanation) {
        for (const [field, title] of [
          ["input", "输入/符号"], ["transformation", "如何变换"],
          ["output", "输出/供下一步使用"], ["why", "为什么这样做"],
          ["uncertainty", "未知与风险"], ["source_quote", "可定位的原文锚点（须核对 PDF）"],
        ]) card.append(el("p", "equation-review-field",
          `${title}：${explanation[field]}`));
      }
      area.append(card);
    });
    if (result.draft) area.append(
      el("h3", "", "跨公式衔接（仅待核验草稿）"),
      el("p", "equation-review-field", result.draft.chain),
      el("p", "paper-alert", `衔接不确定性：${result.draft.chain_uncertainty}`)
    );
    group?.scrollIntoView?.({block:"nearest", behavior:"smooth"});
    loadAudit();
  } catch (error) {
    area.replaceChildren(el("p", "paper-alert", error.message));
  } finally { button.disabled = false; }
};
$("#load-structure").onclick = async () => {
  const paperId = state.selected;
  if (!paperId) return toast("请先选择已解析论文");
  $("#explain-all-equations").hidden = true;
  $("#equations-all-results").replaceChildren();
  resetStructureResults(el("p", "hint", "正在从已索引原文提取结构候选…"));
  try {
    const data = await api(`/api/papers/${paperId}/structure`);
    if (state.selected === paperId) renderStructure(data, paperId);
  } catch (error) {
    if (state.selected === paperId)
      resetStructureResults(el("p", "hint", error.message));
  }
};
$("#close-preview").onclick = () => {
  $("#source-preview").hidden = true;
  $("#pdf-view").hidden = inlineReader.active;
  $("#inline-reader").hidden = !inlineReader.active;
};
async function showEvidence(item) {
  if (state.selected && item.paper_id !== state.selected) {
    openPaperWorkspace(item.paper_id, item.page_no, item.chunk_id);
    return;
  }
  selectPaper(item.paper_id, item.page_no);
  document.querySelector(".reader").scrollIntoView({ behavior: "smooth", block: "start" });
  if (!item.chunk_id) return;
  const panel = $("#source-preview"), img = $("#preview-image");
  panel.hidden = false; $("#pdf-view").hidden = true;
  $("#inline-reader").hidden = true;
  $("#preview-status").textContent = `第 ${item.page_no} 页 · 正在查找证据区域…`;
  img.removeAttribute("src");
  try {
    const response = await fetch(
      `/api/papers/${item.paper_id}/evidence-preview?chunk=${encodeURIComponent(item.chunk_id)}`
      + `&question=${encodeURIComponent($("#question").value.trim())}`
    );
    if (!response.ok) throw new Error("证据图像暂不可用");
    const blob = await response.blob();
    const objectURL = URL.createObjectURL(blob);
    img.onload = () => URL.revokeObjectURL(objectURL);
    img.src = objectURL;
    $("#preview-status").textContent = response.headers.get("X-Evidence-Highlight") === "yes"
      ? `第 ${item.page_no} 页 · ${response.headers.get("X-Evidence-Method") === "ocr" ? "OCR识别行" : "矢量短句"}候选高亮（仍请核对）`
      : `第 ${item.page_no} 页 · 未精确匹配，展示整页，请对照原文检查`;
  } catch (error) {
    panel.hidden = true; $("#pdf-view").hidden = false;
    toast(error.message);
  }
}
async function loadNavigation(paperId) {
  const panel = $("#reader-navigation");
  panel.hidden = false;
  loadProfile(paperId);
  $("#headings").replaceChildren(el("p", "hint", "读取章节目录中…"));
  try {
    const data = await api(`/api/papers/${paperId}/navigation`);
    if (state.selected !== paperId) return;
    state.navigationLoadedId = paperId;
    const headings = $("#headings");
    headings.replaceChildren();
    headings.append(el("p", "hint", data.heading_source === "pdf_bookmarks"
      ? "优先使用 PDF 自带书签定位；双栏正文提取顺序仍可能错乱。"
      : "未发现可用 PDF 书签；以下是正文编号候选，双栏请核对 PDF。"));
    if (!data.headings.length) headings.append(el("p", "hint", "未检测到可信的章节编号"));
    data.headings.forEach(h => {
      const link = el("button", "nav-link indent-" + h.level, `${h.title} · p.${h.page_no}`);
      link.type = "button"; link.onclick = () => selectPaper(paperId, h.page_no);
      headings.append(link);
    });
    panel.title = data.note;
    loadReferences(paperId);
  } catch (error) {
    if (state.selected === paperId)
      $("#headings").replaceChildren(el("p", "hint", error.message));
  }
}
function autoPrepareSelectedPaper(paperId) {
  // These operations are local, deterministic and do not send data to an
  // external model.  Start them when the user selects a ready paper; paid or
  // destructive actions (translation, formula explanations, downloads) remain
  // explicit.
  if (state.selected !== paperId) return;
  const paper = state.papers.find(item => item.id === paperId);
  if (!paper || paper.status !== "ready") return;
  resetStructureResults(el("p", "hint",
    "已自动开始准备结构、引用和 Future Work；可直接展开对应面板查看。"));
  $("#load-structure").click();
  $("#future-btn").click();
  drawGraph();
}
async function loadProfile(paperId) {
  const structure = $("#structure-paper-info");
  structure.replaceChildren(el("p", "hint", "读取论文信息与摘要中…"));
  try {
    const data = await api(`/api/papers/${paperId}/profile`);
    if (state.selected !== paperId) return;
    const previous = state.paperProfiles.get(paperId);
    if (previous?.abstract === data.abstract)
      data.translatedAbstract = previous.translatedAbstract;
    if (previous?.title === data.title)
      data.publicationVerification = previous.publicationVerification;
    state.paperProfiles.set(paperId, data);
    structure.replaceChildren();
    renderStructurePaperInfo(paperId, structure);
  } catch (error) {
    if (state.selected === paperId)
      structure.replaceChildren(el("p", "hint", error.message));
  }
}
function renderStructurePaperInfo(paperId, target) {
  const profile = state.paperProfiles.get(paperId);
  const card = el("section", "structure-paper-info");
  card.append(el("h3", "", profile?.title || paperDisplayName(paperId)));
  if (!profile) {
    card.append(el("p", "hint", "论文信息正在读取；稍后可刷新结构总览。"));
    target.append(card);
    return;
  }
  card.append(el("p", "nav-snippet",
    `${profile.arxiv_id ? `arXiv: ${profile.arxiv_id}` : "无 arXiv ID"} · ${profile.pages} 页 · OCR ${profile.ocr_pages || 0} 页`));
  card.append(
    el("p", "nav-snippet", profile.authors?.length
      ? `作者：${profile.authors.join("；")}` : "作者：未可靠识别"),
    el("p", "nav-snippet", profile.affiliations?.length
      ? `机构：${profile.affiliations.join("；")}` : "机构：未可靠识别")
  );
  if (profile.emails?.length)
    card.append(el("p", "nav-snippet", `联系邮箱：${profile.emails.join("；")}`));
  const publication = el("section", "structure-publication");
  publication.append(el("h4", "", "发表与开源信息"));
  const venue = el("p", "nav-snippet");
  const factor = el("p", "nav-snippet");
  const resultBox = el("div", "structure-publication-result");
  const showPublication = () => {
    const checked = profile.publicationVerification;
    venue.textContent = checked?.venue
      ? `期刊／会议：${checked.venue}（${checked.year || "年份未知"}；来源：${checked.venue_source}；题名匹配候选，请核对正式版本）`
      : "期刊／会议：未核验（PDF 预印本不等于已发表；未检索到也不代表未发表）";
    const conference = checked?.type && /conference|proceedings|workshop/i.test(checked.type);
    factor.textContent = conference
      ? "期刊影响因子：不适用（会议）；请勿与会议排名混淆"
      : "期刊影响因子：未核验（须核对 JCR 年份及来源；不推测数值）";
    resultBox.replaceChildren();
    if (!checked) return;
    resultBox.append(el("p", "hint", checked.note || ""));
    for (const error of checked.errors || []) {
      const warning = el("p", "paper-alert", `查询提示：${error}`);
      if (/^DBLP:/.test(error) &&
          checked.manual_links?.dblp?.startsWith("https://dblp.org/search?")) {
        const jump = el("a", "publication-direct-link", "直接打开 DBLP 搜索 ↗");
        jump.href = checked.manual_links.dblp;
        jump.target = "_blank"; jump.rel = "noopener noreferrer";
        warning.append(jump);
      }
      resultBox.append(warning);
    }
    for (const [key, label, domain] of [
      ["dblp", "去 DBLP 人工核对", "dblp.org"],
      ["crossref", "去 Crossref 人工核对", "search.crossref.org"],
      ["google_scholar", "去 Google Scholar 手动检索", "scholar.google.com"],
      ["jcr", "去 JCR 核对年度影响因子", "jcr.clarivate.com"],
    ]) {
      const url = checked.manual_links?.[key];
      if (!url?.startsWith(`https://${domain}/`)) continue;
      const link = el("a", "nav-link", label + " ↗");
      link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
      resultBox.append(link);
    }
  };
  showPublication();
  const check = el("button", "btn light", "联网核对期刊／会议（不调用 AI）");
  check.type = "button";
  check.onclick = async () => {
    check.disabled = true;
    resultBox.replaceChildren(el("p", "hint", "正在查询 Crossref／DBLP 的题名匹配记录…"));
    try {
      const info = await api("/api/publication/verify", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({title: profile.title}),
      });
      if (state.selected !== paperId) return;
      profile.publicationVerification = info;
      showPublication();
    } catch (error) {
      if (state.selected === paperId)
        resultBox.replaceChildren(el("p", "paper-alert", `查询失败，仍为未核验：${error.message}`));
    } finally { check.disabled = false; }
  };
  publication.append(venue, factor, check, resultBox);
  publication.append(el("p", "nav-snippet", "开源地址："));
  const urls = (profile.code_urls || []).filter(url =>
    /^https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|codeberg\.org)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(url));
  if (urls.length) {
    for (const url of urls) {
      const link = el("a", "nav-link", url);
      link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
      publication.append(link);
    }
    publication.append(el("p", "hint",
      "以上仅为 PDF 首页出现的仓库链接候选；尚未核实归属、许可证、可用性或复现性。"));
  } else {
    publication.append(el("p", "hint",
      "未在 PDF 首页正文发现明确仓库地址；不能据此判断论文未开源。"));
  }
  card.append(publication);
  const original = el("details", "structure-original-abstract");
  original.append(el("summary", "", "英文摘要（原文，可核对）"),
    el("p", "profile-abstract", profile.abstract || "未检测到摘要"));
  card.append(original);
  card.append(el("p", "structure-abstract-label", "Abstract 中文译文"));
  const abstract = el("p", "profile-abstract structure-abstract-cn",
    profile.translatedAbstract || "尚未翻译摘要。点击下方按钮后显示中文；英文原文可在上方展开核对。");
  card.append(abstract);
  const translate = el("button", "btn light", profile.translatedAbstract
    ? "重新翻译摘要" : "翻译摘要并显示中文");
  translate.type = "button";
  translate.onclick = async () => {
    if (!profile.abstract) {
      abstract.textContent = "未检测到摘要原文，无法翻译。";
      return;
    }
    if (!state.translationConfigured) {
      abstract.textContent = "未配置翻译服务；英文摘要仍在上方原文折叠项中。";
      return;
    }
    if (!window.confirm("将摘要原文发送到已配置翻译服务并显示中文？可能产生模型费用。"))
      return;
    translate.disabled = true;
    abstract.textContent = "正在翻译摘要…";
    try {
      const result = await api("/api/translate", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({text: profile.abstract, source_language: "auto", target_language: "zh-CN"})
      });
      profile.translatedAbstract = result.translation;
      abstract.textContent = result.translation;
    } catch (error) {
      abstract.textContent = `摘要翻译失败：${error.message}`;
    } finally { translate.disabled = false; }
  };
  card.append(translate);
  card.append(el("p", "hint", profile.note || "元信息基于 PDF 提取，须核对原文。"));
  target.append(card);
}
$("#refresh-references").onclick = () => {
  if (state.selected) loadReferences(state.selected);
};
const referenceMetadataCache = new Map();
function referenceMethodHint(title) {
  const text = String(title || "").toLowerCase();
  if (/translation|language model|transformer/.test(text))
    return "方法线索：题名涉及语言建模、翻译或 Transformer；具体算法以原摘要为准。";
  if (/normalization|optimization/.test(text))
    return "方法线索：题名涉及归一化或优化；具体公式与效果尚需核对。";
  if (/image|vision|segmentation|detection/.test(text))
    return "方法线索：题名涉及图像、视觉或检测；输入输出及评测须核对原文。";
  return "方法线索：仅凭参考文献条目无法可靠概括；请核对该文摘要或全文。";
}
async function populateReferenceOverview(ref, row, panel, paperId) {
  if (!ref.arxiv_id || !/^\d{4}\.\d{4,5}(?:v[1-9]\d*)?$/.test(ref.arxiv_id))
    return;
  panel.replaceChildren(el("p", "hint", "正在读取 arXiv 摘要，并核对公开出版元数据…"));
  try {
    let metadata = referenceMetadataCache.get(ref.arxiv_id);
    if (!metadata) {
      metadata = await api("/api/arxiv/metadata?identifier=" +
        encodeURIComponent(ref.arxiv_id));
      referenceMetadataCache.set(ref.arxiv_id, metadata);
    }
    if (state.selected !== paperId || !row.isConnected) return;
    const info = metadata.paper;
    panel.replaceChildren(el("strong", "", `题名：${info.title}`),
      el("p", "hint", `方向（题名关键词建议，非人工确认）：${suggestedPaperTopic(info)}`),
      el("p", "hint", referenceMethodHint(info.title)),
      el("p", "hint", info.journal_ref
        ? `期刊／会议：arXiv 作者填写的发表线索「${info.journal_ref}」，正在核对公开注册元数据；不能仅凭此认定正式发表。`
        : "期刊／会议：公开元数据查询中；预印本不等于已发表。"),
      el("p", "hint", "影响因子：未核验；无授权 JCR 年份数据不填数字。"),
      el("p", "hint", `是否开源：arXiv 可公开阅读；代码仓库${info.code_urls?.length ? "有链接候选，许可证和复现性未核验" : "未找到，不能据此断言未开源"}。`));
    const abstract = el("details", "reference-original-abstract");
    abstract.append(el("summary", "", "查看 arXiv 原始摘要（英文）"),
      el("p", "nav-snippet", info.summary || "arXiv 未提供可用摘要。"));
    panel.append(abstract);
    const translation = el("p", "hint", "中文方法简介：需翻译摘要后才能依据摘要解释，题名提示不是研究结果。");
    panel.append(translation);
    if (info.summary && state.translationConfigured) {
      const translate = el("button", "btn light", "翻译摘要并生成中文简介（确认计费）");
      translate.type = "button";
      translate.onclick = async () => {
        if (!window.confirm("将此篇 arXiv 摘要发送到已配置翻译模型？可能计费。")) return;
        translate.disabled = true;
        try {
          const result = await api("/api/translate", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body: JSON.stringify({text:info.summary,source_language:"en",target_language:"zh-CN"})
          });
          translation.textContent = `中文摘要（AI 翻译，方法与结论请核对英文原文）：${result.translation}`;
        } catch (error) { translation.textContent = `翻译未完成：${error.message}`; }
        finally { translate.disabled = false; }
      };
      panel.append(translate);
    }
    for (const url of (info.code_urls || []).slice(0, 3)) {
      if (!/^https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|codeberg\.org)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(url)) continue;
      const link = el("a", "nav-link", `代码仓库候选（许可证待核对） ↗ ${url}`);
      link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
      panel.append(link);
    }
    try {
      const venue = await api("/api/publication/verify", {
        method:"POST",headers:{"Content-Type":"application/json"},
        body: JSON.stringify({title:info.title,doi:info.doi || ""})
      });
      if (state.selected !== paperId || !row.isConnected) return;
      const snippets = [...panel.querySelectorAll("p.hint")];
      if (snippets[2]) snippets[2].textContent = venue.venue
        ? `期刊／会议（严格题名匹配候选）：${venue.venue}；${venue.year || "年份未核对"}；${venue.venue_source}。`
        : info.journal_ref
          ? `期刊／会议：arXiv 自填记录「${info.journal_ref}」；公开登记源未找到严格题名匹配，须人工核对。`
          : "期刊／会议：公开注册元数据未找到严格题名匹配；不能断言未发表。";
      if (snippets[3]) snippets[3].textContent =
        /conference|proceedings|workshop/i.test(venue.type || "")
          ? "影响因子：会议不适用期刊影响因子。"
          : "影响因子：未核验，需指定年份的 JCR 授权数据，不猜数。";
      const domain = venue.manual_links?.dblp;
      if (domain?.startsWith("https://dblp.org/search?")) {
        const jump = el("a", "nav-link", "去 DBLP 手动核对 ↗");
        jump.href = domain; jump.target = "_blank"; jump.rel = "noopener noreferrer";
        panel.append(jump);
      }
    } catch (error) {
      panel.append(el("p", "paper-alert", "出版元数据暂不可用：" + error.message));
    }
  } catch (error) {
    if (state.selected === paperId && row.isConnected)
      panel.replaceChildren(el("p", "paper-alert", "arXiv 元数据不可用：" + error.message));
  }
}
async function loadReferences(paperId) {
  const box = $("#reference-candidates");
  box.replaceChildren(el("p", "hint", "正在提取可核对的引用…"));
  try {
    const data = await api(`/api/papers/${paperId}/references`);
    if (state.selected !== paperId) return;
    box.replaceChildren(el("p", "hint", data.note));
    if (!data.references.length) box.append(el("p", "hint", "未检测到数字型参考文献。"));
    const pending = [];
    for (const ref of data.references) {
      const row = el("div", "reference-item");
      const synthetic = ref.number_source === "author_year_arxiv_candidate";
      const jump = el("button", "nav-link",
        `${synthetic ? (ref.citation_label || "作者—年份候选") : `[${ref.number}]`} · 原文第 ${ref.page_no} 页 · ${
          ref.arxiv_id || "无明确 arXiv ID"}`);
      jump.type = "button";
      jump.onclick = () => selectPaper(paperId, ref.page_no);
      row.append(jump, el("p", "nav-snippet", ref.excerpt));
      const overview = el("div", "reference-overview");
      overview.append(el("p", "hint", `领域：${suggestedPaperTopic({title:ref.excerpt})}（条目关键词建议）；${referenceMethodHint(ref.excerpt)}`),
        el("p", "hint", "期刊／会议：待核对；影响因子：未核验；代码开源：未知。"));
      row.append(overview);
      if (ref.arxiv_id) {
        const manual = el("button", "btn light", "更新这篇文献的简介");
        manual.type = "button";
        manual.onclick = () => populateReferenceOverview(ref, row, overview, paperId);
        row.append(manual);
        if (pending.length < 6)
          pending.push(() => populateReferenceOverview(ref, row, overview, paperId));
      }
      if (ref.first_mention_page) {
        const mention = el("button", "nav-link",
          `↩ 首次正文 [${ref.number}] · 第 ${ref.first_mention_page} 页`);
        mention.onclick = () => selectPaper(paperId, ref.first_mention_page);
        row.append(mention);
      }
      if (synthetic) row.append(el("p", "hint",
        "作者—年份候选：序号不是 PDF 原文编号，仅用于本页列表与人工核查。"));
      if (ref.arxiv_id) {
        if (ref.already_imported) {
          row.append(el("p", "hint", "该 arXiv 编号已在文献库中；不重复下载。"));
        } else {
          const button = el("button", "btn light", "核查官方元数据");
          button.type = "button";
          button.onclick = async () => {
            button.disabled = true;
            const result = el("div", "reference-metadata", "正在查询官方 arXiv 元数据…");
            row.append(result);
            try {
              const {paper} = await api(
                "/api/arxiv/metadata?identifier=" + encodeURIComponent(ref.arxiv_id)
              );
              if (state.selected !== paperId) return;
              result.replaceChildren(
                el("strong", "", paper.title),
                el("p", "hint", `${paper.identifier} · ${paper.authors.join(", ")} · ${paper.published}`),
                el("p", "hint", paper.summary)
              );
              const confirm = el("button", "btn light", "确认此引用并下载入库");
              confirm.type = "button";
              confirm.onclick = async () => {
                if (!window.confirm(
                  `将 ${synthetic ? "作者—年份候选（非原文编号）" : `[${ref.number}]`} 对应的 ${
                    paper.title}（${paper.identifier}）下载入库？`
                )) return;
                confirm.disabled = true;
                try {
                  await api(`/api/papers/${paperId}/references/import`, {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({number: ref.number, identifier: paper.identifier})
                  });
                  toast(`正在导入${synthetic ? "作者—年份候选" :
                    `引用 [${ref.number}]`}：${paper.identifier}`);
                  await refresh();
                  await loadReferences(paperId);
                } catch (error) {
                  toast(error.message);
                  confirm.disabled = false;
                }
              };
              result.append(confirm);
            } catch (error) {
              result.replaceChildren(el("p", "hint", error.message));
              button.disabled = false;
            }
          };
          row.append(button);
        }
      }
      box.append(row);
    }
    // Bounded automatic enrichment; never download PDFs or call a paid model.
    // Six references at most on initial view, remaining entries are one-click.
    for (const load of pending) load();
  } catch (error) {
    if (state.selected === paperId) box.replaceChildren(el("p", "hint", error.message));
  }
}
function selectPaper(id, page = 1) {
  const changed = state.selected !== id;
  state.selected = id;
  if (changed) {
    graphFuturePapers.clear();
    ++futureSelectionRequest;
    $("#future-extra-results").replaceChildren();
    renderGraphFutureChoice();
    $("#method-figure-float").hidden = true;
    $("#method-figure-inline").hidden = true;
    $("#method-figure-inline-preview").replaceChildren();
    $("#method-figure-inline-warnings").replaceChildren();
    $("#paper-method-draft-preview").replaceChildren();
    $("#paper-method-mermaid").textContent = "";
  }
  const paper = state.papers.find(x => x.id === id);
  if (paper) {
    if (changed) resetStructureResults(el("p", "hint",
      "已切换论文，点击“提取当前论文结构”查看本篇结果。"));
    if (changed) $("#structure-paper-info").replaceChildren(
      el("p", "hint", `正在载入《${paper.title || paper.filename}》的论文信息与摘要…`));
    if (changed) $("#future-local-papers").replaceChildren(
      el("p", "hint", `正在载入《${paper.title || paper.filename}》的本地论文候选…`));
    if (changed) {
      $("#explain-all-equations").hidden = true;
      $("#equations-all-results").replaceChildren();
      $("#method-figure-request-status").textContent = "";
    }
    if (changed) $("#reference-candidates").replaceChildren(el("p", "hint",
      "已切换论文，点击“刷新当前论文引用候选”查看本篇 References。"));
    showReader(paper, page);
    if (changed || state.navigationLoadedId !== id) loadNavigation(id);
    if (changed) {
      state.translationJobId = "";
      loadTranslationJobs(id);
      if (paper.status === "ready") {
        $("#scope").value = id;
        const hadWritingSelection =
          $("#writing-choices").querySelectorAll("input:checked").length > 0;
        updateWritingChoices();
        if (!hadWritingSelection) {
          const current = [...$("#writing-choices").querySelectorAll("input")]
            .find(node => node.value === id);
          if (current) current.checked = true;
        }
        autoPrepareSelectedPaper(id);
      }
    }
  }
  document.querySelectorAll(".paper").forEach((node, index) =>
    node.classList.toggle("active", state.papers[index]?.id === id));
  showVersionPanel();
}
$("#bilingual-refresh").onclick = () => {
  if (state.selected) loadTranslationJobs(state.selected);
};
$("#bilingual-create").onclick = async () => {
  const paper = state.papers.find(x => x.id === state.selected);
  if (!paper || paper.status !== "ready") return toast("请选择已解析论文");
  if (!state.translationConfigured) return toast("未配置翻译模型；可配置本机 Ollama，无需外部 API");
  const first = Number($("#bilingual-first").value),
        last = Number($("#bilingual-last").value);
  const button = $("#bilingual-create"); button.disabled = true;
  try {
    const estimate = await api(
      `/api/papers/${paper.id}/translation-estimate?first=${first}&last=${last}`
    );
    if (!window.confirm(
      `翻译 ${first}–${last} 页，约 ${estimate.characters} 字符、最多 ${estimate.estimate_calls} 次模型请求。`
      + (estimate.translation_backend === "local"
        ? "本机模型不按云端调用计费，但消耗本机计算资源。确认排队吗？"
        : "外部服务可能计费；费用由你承担。确认排队吗？")
    )) return;
    const job = await api("/api/translation-jobs", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        paper_id: paper.id, first_page: first, last_page: last,
        target_language: $("#bilingual-target").value, confirm_cost: true
      })
    });
    state.translationJobId = job.id;
    toast(`已排队：${job.estimate_calls} 个原译文本块，进度会持续更新`);
    if ($("#bilingual-target").value === "zh-CN") {
      inlineReader.pageJob.set(inlineNoteKey(paper.id, first), job.id);
      selectPaper(paper.id, first);
      if (!inlineReader.active) $("#inline-reader-toggle").click();
    }
    await loadTranslationJobs(paper.id);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
};
async function loadTranslationJobs(paperId) {
  const box = $("#bilingual-jobs");
  if (!paperId) { box.replaceChildren(); return; }
  try {
    const list = await api(`/api/translation-jobs?paper_id=${paperId}`);
    if (state.selected !== paperId) return;
    const priorHistory = [...box.children].find(
      node => node.className === "bilingual-failed-history"
    );
    box.replaceChildren();
    if (!list.jobs.length) {
      box.append(el("p", "hint", "尚无翻译任务；配置模型服务后可选择页码开始。"));
      return;
    }
    const failed = list.jobs.filter(job => job.status === "error");
    const history = failed.length ? el("details", "bilingual-failed-history") : null;
    if (history) history.open = priorHistory ? priorHistory.open : true;
    if (history) history.append(el("summary", "",
      `失败任务（${failed.length} 条；展开后可查看错误、继续或删除记录）`));
    for (const job of [
      ...list.jobs.filter(item => item.status !== "error"), ...failed
    ]) {
      const row = el("div", "bilingual-job");
      row.append(el("strong", "",
        `${job.first_page}–${job.last_page} 页 → ${job.target_language} · ${job.status} · ${job.processed_units}/${job.total_units} 块`));
      if (job.error) row.append(el("p", "paper-alert", job.error));
      if (job.failed_units) {
        const failures = el("details", "bilingual-failed-history");
        failures.append(el("summary", "", `查看 ${job.failed_units} 个失败片段（已成功译文保留）`));
        failures.addEventListener("toggle", async () => {
          if (!failures.open || failures.dataset.loaded) return;
          failures.dataset.loaded = "1";
          try {
            const detail = await api(`/api/translation-jobs/${job.id}`);
            (detail.failed_units || []).forEach(block =>
              failures.append(el("p", "paper-alert",
                `PDF 第 ${block.page_no} 页第 ${block.ordinal + 1} 块：${block.error}`)));
          } catch (error) { failures.append(el("p", "paper-alert", error.message)); }
        });
        row.append(failures);
      }
      const view = el("button", "btn light", "在 PDF 页查看批注");
      view.onclick = () => {
        state.translationJobId = job.id;
        state.translationPage = job.first_page;
        inlineReader.pageJob.set(inlineNoteKey(paperId, job.first_page), job.id);
        selectPaper(paperId, job.first_page);
        if (!inlineReader.active) $("#inline-reader-toggle").click();
        else refreshInlineTranslatedNotes(paperId, job.first_page);
        $("#inline-reader").scrollIntoView?.({behavior: "smooth", block: "start"});
      };
      row.append(view);
      if (job.status === "paused" || job.status === "error") {
        const resume = el("button", "btn light", "继续翻译");
        resume.onclick = async () => {
          if (!window.confirm(`将继续翻译剩余的 ${Math.max(0,
            job.total_units - job.processed_units)} 块；之前成功的 ${
            job.processed_units} 块不会重新发送，但失败块的再次请求可能计费。继续吗？`)) return;
          try {
            await api(`/api/translation-jobs/${job.id}/resume`, {method: "POST"});
            await loadTranslationJobs(paperId);
          } catch (error) { toast(error.message); }
        };
        row.append(resume);
      }
      if (job.status !== "running" && job.status !== "queued") {
        const remove = el("button", "btn light", "删除这条记录");
        remove.type = "button";
        remove.onclick = async () => {
          if (!window.confirm(`删除 ${job.first_page}–${job.last_page} 页翻译任务？`
            + `这会永久删除已保存的 ${job.processed_units} 个译文块（如有），`
            + "无法恢复，也不会删除 PDF 或其他任务。确定吗？")) return;
          try {
            await api(`/api/translation-jobs/${job.id}`, {method: "DELETE"});
            if (state.translationJobId === job.id) state.translationJobId = "";
            await loadTranslationJobs(paperId);
          } catch (error) { toast(error.message); }
        };
        row.append(remove);
      }
      (job.status === "error" ? history : box).append(row);
    }
    if (history) box.append(history);
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
}
async function showBilingualPage(jobId, page) {
  try {
    const detail = await api(`/api/translation-jobs/${jobId}`);
    const data = await api(`/api/translation-jobs/${jobId}/page?n=${page}`);
    if (state.selected !== detail.paper_id) return;
    state.translationJobId = jobId;
    state.translationPage = page;
    $("#bilingual-reading").hidden = false;
    $("#pdf-view").hidden = true;
    $("#inline-reader").hidden = true;
    $("#reader-empty").hidden = true;
    $("#bilingual-page-label").textContent = `PDF 第 ${page} 页 · 已译 ${data.units.length} 块`;
    $("#bilingual-prev").disabled = page <= detail.first_page;
    $("#bilingual-next").disabled = page >= detail.last_page;
    const source = $("#bilingual-source"), target = $("#bilingual-target-pane");
    source.replaceChildren(); target.replaceChildren();
    if (!data.units.length) source.append(el("p", "hint", "本页译文尚未生成，请等待任务进度。"));
    for (const unit of data.units) {
      const left = el("div", "bilingual-unit");
      left.append(el("small", "", `原文 p.${page} / 块 ${unit.ordinal + 1}`),
        el("p", "", unit.original));
      if (unit.translated) left.title = `已生成译文（悬停预览）：${unit.translated.slice(0, 650)}`;
      const jump = el("button", "nav-link", `查看原 PDF 第 ${page} 页`);
      jump.onclick = () => jumpPaperOrNewWorkspace(detail.paper_id, page);
      left.append(jump);
      source.append(left);
      const right = el("div", "bilingual-unit");
      right.append(el("small", "", `译文 p.${page} / 块 ${unit.ordinal + 1}`),
        el("p", "", unit.translated));
      right.title = `对应原文（悬停预览）：${unit.original.slice(0, 650)}`;
      target.append(right);
    }
    source.scrollTop = 0; target.scrollTop = 0;
  } catch (error) { toast(error.message); }
}
$("#bilingual-prev").onclick = () => showBilingualPage(
  state.translationJobId, state.translationPage - 1);
$("#bilingual-next").onclick = () => showBilingualPage(
  state.translationJobId, state.translationPage + 1);
$("#bilingual-close").onclick = () => {
  $("#bilingual-reading").hidden = true;
  $("#pdf-view").hidden = inlineReader.active;
  $("#inline-reader").hidden = !inlineReader.active;
};
$("#bilingual-selection-translate").onclick = async () => {
  const selection = window.getSelection();
  const chosen = selection?.toString().trim() || "";
  if (!selection?.anchorNode || !$("#bilingual-source").contains(selection.anchorNode))
    return toast("请在原文栏选中需要翻译的文字");
  if (chosen.length < 2 || chosen.length > 12000)
    return toast("选中文本长度需在 2–12000 字之间");
  const box = $("#bilingual-selection-result");
  box.textContent = "正在翻译选中文字…";
  try {
    const result = await api("/api/translate", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        text: chosen, source_language: "auto",
        target_language: $("#bilingual-target").value
      })
    });
    box.textContent = `${result.translation}\n${result.note}`;
  } catch (error) { box.textContent = error.message; }
};
let bilingualScrollLock = false;
for (const [which, other] of [
  ["#bilingual-source", "#bilingual-target-pane"],
  ["#bilingual-target-pane", "#bilingual-source"]
]) {
  $(which).addEventListener("scroll", () => {
    if (bilingualScrollLock) return;
    const current = $(which), target = $(other);
    if (!current.children.length || !target.children.length) return;
    let index = 0;
    for (let i = 0; i < current.children.length; i++) {
      if (current.children[i].offsetTop <= current.scrollTop + 16) index = i;
    }
    bilingualScrollLock = true;
    target.scrollTop = target.children[Math.min(index, target.children.length - 1)].offsetTop;
    requestAnimationFrame(() => { bilingualScrollLock = false; });
  });
}
function updateCompareChoices() {
  const area = $("#compare-choices"), chosen = new Set(
    [...area.querySelectorAll("input:checked")].map(x => x.value));
  area.replaceChildren();
  for (const paper of state.papers.filter(x => x.status === "ready")) {
    const label = el("label", "compare-choice"), checkbox = el("input");
    checkbox.type = "checkbox"; checkbox.value = paper.id; checkbox.checked = chosen.has(paper.id);
    label.append(checkbox, el("span", "", `${paper.title} (${paper.filename})`));
    area.append(label);
  }
}
function updateChatPaperChoices() {
  const area = $("#chat-paper-choices");
  const selected = new Set(
    [...area.querySelectorAll("input:checked")].map(input => input.value));
  area.replaceChildren();
  for (const paper of state.papers.filter(item => item.status === "ready")) {
    const label = el("label", "compare-choice");
    const choice = el("input");
    choice.type = "checkbox"; choice.value = paper.id;
    choice.checked = selected.has(paper.id);
    label.append(choice, el("span", "", paper.title || paper.filename));
    area.append(label);
  }
}
function updateTaskChoices() {
  const area = $("#task-choices");
  const selected = new Set(
    [...area.querySelectorAll("input:checked")].map(node => node.value)
  );
  area.replaceChildren();
  for (const paper of state.papers.filter(p => p.status === "ready")) {
    const label = el("label", "compare-choice"), checkbox = el("input");
    checkbox.type = "checkbox"; checkbox.value = paper.id;
    checkbox.checked = selected.has(paper.id);
    label.append(checkbox, el("span", "", `${paper.title} (${paper.filename})`));
    area.append(label);
  }
}
function updateWritingChoices() {
  const area = $("#writing-choices");
  const selected = new Set(
    [...area.querySelectorAll("input:checked")].map(node => node.value)
  );
  area.replaceChildren();
  for (const paper of state.papers.filter(p => p.status === "ready")) {
    const label = el("label", "compare-choice"), checkbox = el("input");
    checkbox.type = "checkbox"; checkbox.value = paper.id;
    checkbox.checked = selected.has(paper.id);
    label.append(checkbox, el("span", "",
      `${paper.title} · ${paper.arxiv_id ? `arXiv:${paper.arxiv_id}` :
        "无 arXiv ID：只能生成空引用框架"}`));
    area.append(label);
  }
}
$("#task-run").onclick = async () => {
  const box = $("#task-results");
  const paperIds = [...$("#task-choices").querySelectorAll("input:checked")]
    .map(node => node.value);
  const instruction = $("#task-instruction").value.trim();
  if (instruction.length < 3 || instruction.length > 400)
    return toast("请输入 3–400 字的科研任务");
  if (paperIds.length > 4) return toast("最多勾选 4 篇论文");
  if ($("#task-use-model").checked &&
      !window.confirm("将先请求 AI 规划白名单内的非破坏性工具，再在找到原文后"
        + "请求 AI 生成带引文的回答；最多两次可能计费的模型请求。"
        + "若没有证据只返回原文/提示，不会编造结论。继续吗？")) return;
  box.replaceChildren(el("p", "hint", "正在执行真实本地工具链…"));
  try {
    const response = await api("/api/tasks/run", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        instruction, paper_ids: paperIds,
        use_model: $("#task-use-model").checked
      })
    });
    box.replaceChildren(
      el("p", "hint", `${response.note} 规划来源：${
        response.plan_source === "rule" ? "本地规则" :
          response.plan_source === "rule_fallback" ? "模型建议不可用，回退本地规则" : "已校验的模型建议"
      }；`
        + `${response.plan_error ? "模型计划回退原因：" + response.plan_error + "；" : ""}`
        + `状态：${auditModes[response.status] || response.status}，审计 #${response.audit_id}`)
    );
    if (response.answer) box.append(
      el("h3", "", "AI 综合回答草稿 · 逐句核对原文"),
      el("p", "answer-text", response.answer),
      el("p", "hint", "只检验引文编号与数字；语义支持、研究结论和对照合理性仍须人工核验。"));
    else if (response.answer_warning) box.append(
      el("p", "paper-alert", response.answer_warning));
    (response.answer_evidence || []).forEach((hit, index) => {
      const jump = el("button", "nav-link",
        `[${index + 1}] 《${hit.title}》PDF 第 ${hit.page_no} 页 ↗`);
      jump.onclick = () => showEvidence(hit);
      box.append(jump, el("p", "nav-snippet", hit.content));
    });
    if (response.usage?.total_tokens) box.append(el("p", "metering",
      `本次记录模型返回 ${response.usage.total_tokens} tokens；若规划接口未返回用量，`
      + "此数字可能不包含规划消耗，实际费用以服务商账单为准。"));
    response.plan.forEach((step, index) => {
      const section = el("div", "task-step");
      section.append(
        el("strong", "", `${index + 1}. ${auditTools[step.tool] || step.tool} · ${
          auditStatuses[step.status] || step.status}`),
        el("p", "hint", `${step.reason}；${step.message}`)
      );
      const result = response.results[index];
      if (result?.tool === "version_comparison" && result.data) {
        const data = result.data;
        section.append(el("p", "hint",
          `${data.first.filename} → ${data.second.filename}：${data.candidates.length} 处候选差异`));
        data.candidates.slice(0, 3).forEach(change => {
          const link = el("button", "nav-link",
            `${change.before} → ${change.after} · 旧/新 PDF 页码 ${change.before_page}/${change.after_page}`);
          link.onclick = () => jumpPaperOrNewWorkspace(data.second.id, change.after_page || 1);
          section.append(link);
        });
      } else if ((result?.tool === "compare_papers" || result?.tool === "retrieve")
          && result.data) {
        const rows = result.data.rows || [{
          evidence: result.data.evidence || []
        }];
        rows.forEach(row => {
          if (row.title) section.append(el("strong", "", row.title));
          (row.evidence || []).slice(0, 2).forEach(hit => {
            const link = el("button", "nav-link",
              `${hit.title} · 第 ${hit.page_no} 页 · ${hit.retrieval || "检索"}`);
            link.onclick = () => showEvidence(hit);
            section.append(link, el("p", "nav-snippet", hit.content || ""));
          });
        });
      } else if (result?.tool === "future_work" && result.data) {
        result.data.papers.forEach(row => row.items.slice(0, 3).forEach(item => {
          const link = el("button", "nav-link",
            `${row.title} · 第 ${item.source_page} 页：${item.source_excerpt.slice(0, 100)}`);
          link.onclick = () => jumpPaperOrNewWorkspace(row.paper_id, item.source_page);
          section.append(link);
        }));
      } else if (result?.tool === "citation_graph" && result.data) {
        section.append(el("p", "hint",
          `${result.data.nodes.length} 个节点、${result.data.edges.length} 条引用边；详见左侧图谱。`));
      }
      box.append(section);
    });
    loadAudit();
  } catch (error) {
    box.replaceChildren(el("p", "hint", error.message));
  }
};
let meetingSource = null;
let meetingBrief = null;
function chooseMeetingSource(item) {
  meetingSource = {
    paper_id: item.paper_id, chunk_id: item.chunk_id,
    page_no: item.page_no, title: item.title, source_digest: item.source_digest,
  };
  $("#meeting-source").textContent = `已选 ${item.title} · PDF p.${item.page_no}；笔记不自动等同原文结论。`;
  $("#meeting-panel").open = true;
}
async function refreshMeetingBrief() {
  const box = $("#meeting-results");
  meetingBrief = null;
  box.replaceChildren(el("p", "hint", "正在读取近七天人工笔记…"));
  try {
    const brief = await api("/api/meeting-brief?days=7");
    meetingBrief = brief;
    box.replaceChildren(el("p", "hint", brief.note));
    box.append(el("p", "hint", `${brief.notes.length} 条人工笔记；${brief.activity_counts
      .reduce((sum, item) => sum + item.count, 0)} 次系统操作记录（仅类型计数）。`));
    for (const item of brief.notes) {
      const row = el("div", "compare-row");
      row.append(el("strong", "", `${item.title} · p.${item.page_no} · ${item.kind}`),
        el("p", "hint", item.source_valid
          ? `索引快照仍一致 · ${item.created_at}`
          : "索引片段已变化，旧引用不可作为证据"));
      row.append(el("p", "", item.note));
      if (item.source_valid) {
        const jump = el("button", "nav-link", "打开源 PDF 页核对 ↗");
        jump.type = "button";
        jump.onclick = () => showEvidence(item);
        row.append(jump, el("p", "nav-snippet", item.source_excerpt));
      }
      const remove = el("button", "btn light", "删除这条人工笔记");
      remove.type = "button";
      remove.onclick = async () => {
        if (!confirm(`确定删除这条人工笔记（#${item.id}）？无法恢复。`)) return;
        try {
          await api(`/api/research-notes/${item.id}`, {method: "DELETE"});
          toast("已删除人工笔记");
          await refreshMeetingBrief();
        } catch (error) { toast(error.message); }
      };
      row.append(remove);
      box.append(row);
    }
  } catch (error) {
    box.replaceChildren(el("p", "hint", error.message));
  }
}
$("#meeting-save").onclick = async () => {
  if (!meetingSource) return toast("请先从方法论证据矩阵选择原文片段");
  try {
    await api("/api/research-notes", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...meetingSource, kind: $("#meeting-kind").value,
        note: $("#meeting-note").value.trim()})
    });
    $("#meeting-note").value = "";
    toast("人工笔记已保存，等待 PDF 人工核对");
    await refreshMeetingBrief();
  } catch (error) { toast(error.message); }
};
$("#meeting-refresh").onclick = refreshMeetingBrief;
$("#meeting-export").onclick = async () => {
  if (!meetingBrief) await refreshMeetingBrief();
  if (!meetingBrief) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(meetingBrief, null, 2)],
    {type: "application/json"}));
  const link = el("a");
  link.href = url;
  link.download = "sourcelab-weekly-research-materials.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
$("#meeting-pptx").onclick = async () => {
  const button = $("#meeting-pptx");
  button.disabled = true;
  button.textContent = "正在生成与渲染 PPTX…";
  try {
    const response = await fetch("/api/meeting-brief/pptx", {method: "POST"});
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "组会 PPTX 生成失败，请导出素材 JSON 后离线重试");
    }
    const blob = await response.blob();
    if (blob.size < 5000 || blob.size > 15 * 1024 * 1024)
      throw new Error("生成文件大小不合理，已拒绝下载");
    const url = URL.createObjectURL(blob);
    const link = el("a");
    link.href = url;
    link.download = "SourceLab-weekly-meeting-editable.pptx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast("已下载可编辑组会 PPTX：人工笔记、来源页码与证据边界均可继续修改");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "生成可编辑组会 PPTX";
  }
};
function renderCompare(data, box, frozenGold = null, blindId = null) {
    const blind = Array.isArray(frozenGold);
    const goldByKey = new Map((frozenGold || []).map(row =>
      [`${row.dimension}:${row.paper_id}`, row]));
    box.replaceChildren(el("p", "hint", data.note));
    for (const row of data.rows) {
      const section = el("div", "compare-row");
      section.append(el("strong", "", row.title));
      section.append(el("p", "hint",
        "本篇观点：待逐页核对 · 对应原文：见下方候选 · 与其他论文的差异：无法自动判断"));
      if (!row.evidence.length) section.append(el("p", "hint", "没有检索到相关片段；不代表论文未讨论。"));
      for (const item of row.evidence) {
        const jump = el("button", "nav-link", `原文 p.${item.page_no} ↗`);
        jump.onclick = () => showEvidence(item);
        section.append(jump, el("p", "nav-snippet", item.content));
      }
      section.append(el("p", "paper-alert",
        row.evidence.length
          ? "无法判断项：片段是否完整表达该论文观点、差异方向与强弱，需人工核对。"
          : "无法判断项：未找到候选不代表论文没有讨论；请换词或查看原文。"));
      box.append(section);
    }
    if (Array.isArray(data.matrix)) {
      const heading = el("h3", "method-matrix-heading", "方法论证据矩阵 · 人工核对区");
      const notice = el("p", "hint", data.matrix_note);
      box.append(heading, notice);
      const reviews = [];
      for (const dimension of data.matrix) {
        const group = el("section", "method-dimension");
        group.append(el("h4", "", dimension.label));
        const cells = el("div", "method-cells");
        for (const cell of dimension.cells) {
          const paper = data.rows.find(row => row.paper_id === cell.paper_id);
          const card = el("div", "method-cell");
          card.append(el("strong", "", paper?.title || cell.paper_id));
          if (!cell.candidates.length) {
            card.append(el("p", "hint", "未找到词面候选；不等于论文没有讨论。"));
          }
          const frozen = goldByKey.get(`${dimension.key}:${cell.paper_id}`);
          const record = {dimension: dimension.key, paper_id: cell.paper_id,
            reviewed: false, selected_chunk_id: null, selected_page_no: null,
            source_digest: null, note: "", gold_presence: frozen?.gold_presence || "unlabeled",
            gold_page_no: frozen?.gold_page_no || null, gold_anchor: frozen?.gold_anchor || "",
            candidates: cell.candidates.map(item => ({
              chunk_id: item.chunk_id, page_no: item.page_no,
              source_digest: item.source_digest, relevance: "unlabeled"
            }))};
          reviews.push(record);
          const candidates = [];
          for (const item of cell.candidates) {
            const row = el("div", "method-candidate");
            const option = el("label", "compare-choice");
            const radio = el("input");
            radio.type = "radio";
            radio.name = `matrix-${dimension.key}-${cell.paper_id}`;
            radio.value = String(item.chunk_id);
            radio.onchange = () => {
              record.selected_chunk_id = item.chunk_id;
              record.selected_page_no = item.page_no;
              record.source_digest = item.source_digest;
              record.reviewed = false;
              confirm.checked = false;
            };
            option.append(radio, el("span", "", `候选原文 p.${item.page_no}（未核对）`));
            const jump = el("button", "nav-link", "打开 PDF 核对 ↗");
            jump.type = "button";
            jump.onclick = () => showEvidence(item);
            row.append(option, jump, el("p", "nav-snippet", item.content));
            const remember = el("button", "btn light", "记入本周");
            remember.type = "button";
            remember.onclick = () => chooseMeetingSource(item);
            row.append(remember);
            const verdict = el("select", "method-verdict");
            for (const [value, text] of [
              ["unlabeled", "相关性：未标注"], ["relevant", "相关：能支持此维度"],
              ["irrelevant", "无关：不能支持此维度"], ["uncertain", "不确定"],
            ]) {
              const choice = el("option", "", text);
              choice.value = value;
              verdict.append(choice);
            }
            verdict.setAttribute("aria-label", `${dimension.label} p.${item.page_no} 的证据相关性`);
            verdict.onchange = () => {
              record.candidates.find(entry => entry.chunk_id === item.chunk_id).relevance = verdict.value;
            };
            row.append(verdict);
            candidates.push(row);
            card.append(row);
          }
          if (candidates.length) {
            const clear = el("button", "btn light", "排除本维度候选");
            clear.type = "button";
            clear.onclick = () => {
              card.querySelectorAll("input[type=radio]").forEach(input => { input.checked = false; });
              record.selected_chunk_id = null;
              record.selected_page_no = null;
              record.source_digest = null;
              record.reviewed = false;
              confirm.checked = false;
            };
            card.append(clear);
          }
          const confirmLabel = el("label", "compare-choice");
          const confirm = el("input");
          confirm.type = "checkbox";
          confirm.onchange = () => {
            if (confirm.checked && !record.selected_chunk_id) {
              confirm.checked = false;
              return toast("先选择并打开候选原文核对");
            }
            record.reviewed = confirm.checked;
          };
          confirmLabel.append(confirm, el("span", "", "我已对照 PDF 核对所选片段（不等于系统语义验证）"));
          const note = el("textarea", "method-note");
          note.rows = 2;
          note.maxLength = 1000;
          note.placeholder = "人工解释 / 更正 / 局限；未填写不生成比较结论";
          note.oninput = () => { record.note = note.value.trim(); };
          const presenceLabel = el("label", "method-presence");
          presenceLabel.append(el("span", "", "通读原 PDF 后，该维度确有证据吗？"));
          const presence = el("select");
          for (const [value, text] of [
            ["unlabeled", "未标注（不计评测）"], ["present", "有，可标出原文"],
            ["absent", "无，已核查全文"], ["uncertain", "无法判断"],
          ]) {
            const choice = el("option", "", text);
            choice.value = value;
            presence.append(choice);
          }
          presence.value = record.gold_presence;
          presence.disabled = blind;
          presence.onchange = () => { record.gold_presence = presence.value; };
          presenceLabel.append(presence);
          const goldPage = el("input", "method-reviewer");
          goldPage.type = "number";
          goldPage.min = "1";
          goldPage.max = "9999";
          goldPage.placeholder = "PDF 物理页码（确有证据时必填）";
          goldPage.setAttribute("aria-label", `${dimension.label} 金标准证据 PDF 页码`);
          goldPage.value = record.gold_page_no || "";
          goldPage.disabled = blind;
          goldPage.oninput = () => {
            record.gold_page_no = /^\d+$/.test(goldPage.value)
              ? Number(goldPage.value) : null;
          };
          const goldAnchor = el("input", "method-reviewer");
          goldAnchor.type = "text";
          goldAnchor.maxLength = 240;
          goldAnchor.placeholder = "原文可定位短语（确有证据时必填）";
          goldAnchor.setAttribute("aria-label", `${dimension.label} 金标准原文短语`);
          goldAnchor.value = record.gold_anchor;
          goldAnchor.disabled = blind;
          goldAnchor.oninput = () => { record.gold_anchor = goldAnchor.value.trim(); };
          card.append(confirmLabel, note, presenceLabel, goldPage, goldAnchor);
          cells.append(card);
        }
        group.append(cells);
        box.append(group);
      }
      if (blind) box.append(el("p", "hint", "先验金标准已在服务端锁定，现可核对候选；不确定项不计总分。"));
      const reviewer = el("input", "method-reviewer");
      reviewer.type = "text";
      reviewer.maxLength = 60;
      reviewer.placeholder = "评测标注人代号（评分必填）";
      reviewer.setAttribute("aria-label", "人工标注人代号");
      const exportButton = el("button", "btn light", "导出人工标注 JSON");
      exportButton.type = "button";
      exportButton.onclick = () => {
        const payload = {
          schema: "sourcelab-method-review-v2",
          blinded_gold: blind,
          blind_comparison_id: blindId,
          reviewer: reviewer.value.trim(),
          question: data.question,
          papers: data.rows.map(row => ({paper_id: row.paper_id, title: row.title})),
          reviews: reviews.map(record => ({...record})),
          warning: "仅人工标注；未核对项不得作为事实或已解决结论",
        };
        const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)],
          {type: "application/json"}));
        const link = el("a");
        link.href = url;
        link.download = "sourcelab-method-review.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      };
      box.append(reviewer, exportButton, el("p", "hint",
        "评测时请逐篇核对原 PDF，分别标注所有候选相关性和全文有无证据；未标注不计分。标注仅保留在当前页面，刷新前请导出。"));
    }
}
function renderBlindGold(session, box) {
  box.replaceChildren(el("p", "hint", session.note));
  const gold = [];
  for (const dimension of session.dimensions) {
    const group = el("section", "method-dimension");
    group.append(el("h4", "", dimension.label));
    const cells = el("div", "method-cells");
    for (const paper of session.papers) {
      const record = {dimension: dimension.key, paper_id: paper.paper_id,
        gold_presence: "unlabeled", gold_page_no: null, gold_anchor: ""};
      gold.push(record);
      const card = el("div", "method-cell");
      card.append(el("strong", "", paper.title));
      const presence = el("select", "method-verdict");
      for (const [value, label] of [
        ["unlabeled", "先验：未标注"], ["present", "有原文证据"],
        ["absent", "全文未发现"], ["uncertain", "无法判断"],
      ]) {
        const option = el("option", "", label);
        option.value = value;
        presence.append(option);
      }
      presence.onchange = () => { record.gold_presence = presence.value; };
      presence.setAttribute("aria-label", `${paper.title} ${dimension.label} 先验标签`);
      const page = el("input", "method-reviewer");
      page.type = "number"; page.min = "1"; page.max = "9999";
      page.placeholder = "PDF 物理页码（有证据时必填）";
      page.oninput = () => {
        record.gold_page_no = /^\d+$/.test(page.value) ? Number(page.value) : null;
      };
      const anchor = el("input", "method-reviewer");
      anchor.type = "text"; anchor.maxLength = 240;
      anchor.placeholder = "原文可定位短语（有证据时必填）";
      anchor.oninput = () => { record.gold_anchor = anchor.value.trim(); };
      card.append(presence, page, anchor);
      cells.append(card);
    }
    group.append(cells); box.append(group);
  }
  const reveal = el("button", "btn primary", "锁定盲标并揭示候选");
  reveal.type = "button";
  reveal.onclick = async () => {
    if (gold.some(row => row.gold_presence === "unlabeled"
      || (row.gold_presence === "present" && (!row.gold_page_no
        || row.gold_anchor.length < 4)))) {
      return toast("请先逐格标注有/无/不确定；有证据须填写 PDF 页码和原文短语");
    }
    reveal.disabled = true;
    try {
      const result = await api(`/api/compare/blind/${session.id}/reveal`, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({gold})
      });
      renderCompare(result.comparison, box, result.gold, session.id);
    } catch (error) {
      reveal.disabled = false;
      toast(error.message);
    }
  };
  box.append(reveal);
}
$("#compare-btn").onclick = async () => {
  const ids = [...$("#compare-choices").querySelectorAll("input:checked")].map(x => x.value);
  const question = $("#question").value.trim();
  if (ids.length < 2 || ids.length > 4) return toast("请选择 2–4 篇论文");
  if (question.length < 3) return toast("先在上方输入比较问题");
  const box = $("#compare-results");
  box.replaceChildren(el("p", "hint", "正在准备逐篇对照…"));
  try {
    const blind = $("#matrix-blind").checked;
    const data = await api("/api/compare", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({question, paper_ids: ids, blind})
    });
    if (blind) renderBlindGold(data, box);
    else renderCompare(data, box);
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
};
async function importFile(file) {
  if (file.size > 30 * 1024 * 1024) return toast(`${file.name} 超过 30 MB，请分批处理`);
  try {
    const result = await api(`/api/upload?filename=${encodeURIComponent(file.name)}`, {
      method: "POST", headers: { "Content-Type": "application/pdf" }, body: file
    });
    toast(`已开始解析：${file.name}；如需翻译，请打开论文后在 PDF 工具栏确认。`);
    await refresh();
  } catch (error) { toast(`${file.name}：${error.message}`); }
}
$("#upload").addEventListener("change", async (event) => {
  for (const file of event.target.files) await importFile(file);
  event.target.value = "";
});
$("#sample-btn").onclick = async () => {
  if (!$("#sample").value) return toast("请选择一份样例论文");
  try {
    await api("/api/import-sample", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: $("#sample").value }) });
    await refresh(); toast("样例导入已启动");
  } catch (error) { toast(error.message); }
};
$("#arxiv-form").onsubmit = async (event) => {
  event.preventDefault();
  const title = $("#arxiv-title").value.trim();
  const box = $("#arxiv-candidates");
  box.replaceChildren(el("p", "hint", "正在查询 arXiv 官方元数据…"));
  try {
    const data = await api("/api/arxiv/search?title=" + encodeURIComponent(title));
    box.replaceChildren();
    if (!data.candidates.length) {
      box.append(el("p", "hint", "没有候选论文；请检查题名或网络。"));
      return;
    }
    for (const candidate of data.candidates) {
      const block = el("div", "arxiv-item");
      block.append(
        el("strong", "", candidate.title),
        el("p", "paper-meta", `arXiv:${candidate.identifier} · ${candidate.published} · ${candidate.authors.join(", ")}`),
        el("p", "hint", candidate.summary)
      );
      const button = el("button", "btn light", "确认并下载入库");
      button.type = "button";
      button.onclick = async () => {
        if (!window.confirm(`确认下载 ${candidate.title}（${candidate.identifier}）？`)) return;
        button.disabled = true;
        try {
          await api("/api/arxiv/download", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({identifier: candidate.identifier})
          });
          await refresh(); toast("已开始下载入库并解析：" + candidate.identifier);
        } catch (error) {
          button.disabled = false; toast(error.message);
        }
      };
      block.append(button); box.append(block);
    }
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
};
const RECENT_CACHE_KEY = "sourcelab-recent-results-v1";
function renderRecentResults(data, cached = false) {
    const box = $("#recent-results");
    box.replaceChildren(el("p", "hint", `${cached ? "上次查询缓存（非实时，点击查询刷新） · " : ""}${data.note || ""}`));
    if (!data.items.length) box.append(el("p", "hint", "目前没有新的候选，请换一个主题。"));
    for (const item of data.items) {
      const card = el("div", "arxiv-item");
      card.append(el("strong", "", item.title),
        el("p", "paper-meta", `${item.published} · ${item.identifier} · 关键词排序 ${item.score.toFixed(2)}`));
      card.append(el("p", "hint",
        `期刊/会议：${item.venue || item.journal_ref || "arXiv 未提供期刊/会议信息（预印本，不代表未发表）"}${
          item.venue_source ? " · " + item.venue_source : ""}`),
        el("p", "hint",
          `影响因子：${item.impact_factor == null ? "未核验／会议不适用" :
            `${item.impact_factor}（${item.impact_factor_source || "缺来源，请人工核实"}）`}`));
      const publication = el("details", "publication-verification");
      publication.append(el("summary", "", "查询 DBLP / Crossref 出版信息（手动）"));
      const venueResults = el("div", "publication-verification-results");
      const checkVenue = el("button", "btn light", "核对题名、期刊/会议");
      checkVenue.type = "button";
      checkVenue.onclick = async () => {
        checkVenue.disabled = true;
        venueResults.replaceChildren(el("p", "hint", "正在查询公开元数据；不调用 AI，也不查未经授权的影响因子…"));
        try {
          const info = await api("/api/publication/verify", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({title: item.title, doi: item.doi || ""}),
          });
          venueResults.replaceChildren(el("p", "hint", info.note),
            el("p", info.venue ? "capability-note" : "paper-alert",
              info.venue ? `出版候选：${info.venue} · ${info.year || "年份未知"} · ${
                info.type || "类型未提供"} · 来源：${info.venue_source}`
              : "两条查询路径均未严格核验出版信息；不代表论文未发表。"),
            el("p", "hint", `影响因子：${info.impact_note}`));
          for (const match of info.matches) venueResults.append(el("p", "nav-snippet",
            `${match.source}：${match.title} → ${match.venue} · ${match.year || "未知"}`));
          for (const error of info.errors) venueResults.append(el("p", "paper-alert",
            error));
          for (const [key, label] of [
            ["dblp", "手动打开 DBLP"], ["crossref", "手动打开 Crossref"],
            ["google_scholar", "手动打开 Google Scholar"],
            ["jcr", "手动核对年度 JCR 影响因子"],
          ]) {
            const a = el("a", "nav-link", label + " ↗");
            a.href = info.manual_links[key];
            a.target = "_blank"; a.rel = "noopener noreferrer";
            venueResults.append(a);
          }
        } catch (error) {
          venueResults.replaceChildren(el("p", "paper-alert", error.message));
        } finally { checkVenue.disabled = false; }
      };
      publication.append(checkVenue, venueResults);
      card.append(publication);
      const code = item.code_urls || [];
      if (code.length) {
        card.append(el("p", "hint", "仓库链接由 arXiv 摘要/备注/相关链接发现，未核验可用性："));
        for (const url of code) {
          if (!/^https:\/\/(?:www\.)?(?:github\.com|gitlab\.com|codeberg\.org)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/.test(url)) continue;
          const link = el("a", "nav-link", url);
          link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer";
          card.append(link);
        }
      } else {
        card.append(el("p", "hint", "开源代码：未发现明确仓库链接（状态未知，不能判定“未开源”）。"));
      }
      item.reasons.forEach(reason => card.append(el("p", "hint", reason)));
      const actions = el("div", "recommend-actions");
      const voteButtons = [];
      for (const [vote, label] of [[1,"👍"],[-1,"👎"]]) {
        const button = el("button", "btn light", label + (item.feedback === vote ? " 已记录" : ""));
        button.type = "button";
        button.onclick = async () => {
          try {
            await api("/api/recommendations/feedback", {
              method: "POST", headers: {"Content-Type": "application/json"},
              body: JSON.stringify({identifier: item.identifier, vote})
            });
            item.feedback = vote;
            voteButtons.forEach((node, i) =>
              node.textContent = (i === 0 ? "👍" : "👎") + (i === (vote === 1 ? 0 : 1) ? " 已记录" : ""));
            toast("偏好已保存；下一次查询时参与排序");
          } catch (error) { toast(error.message); }
        };
        voteButtons.push(button);
        actions.append(button);
      }
      const view = el("a", "btn light", "核对 arXiv 原文 ↗");
      view.href = `https://arxiv.org/abs/${encodeURIComponent(item.identifier)}`;
      view.target = "_blank"; view.rel = "noopener noreferrer";
      actions.append(view);
      const download = el("button", "btn light", "核对并下载 PDF 入库");
      download.type = "button";
      const result = el("p", "hint");
      download.onclick = async () => {
        let importedSuccess = false;
        if (!/^\d{4}\.\d{4,5}v[1-9]\d*$/.test(item.identifier)) {
          result.textContent = "arXiv 编号格式不符合安全要求，不能自动下载。";
          return;
        }
        download.disabled = true;
        result.textContent = "正在向 arXiv 核对所选论文的元数据；尚未下载…";
        try {
          const {paper} = await api(
            "/api/arxiv/metadata?identifier=" + encodeURIComponent(item.identifier)
          );
          const canonical = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
          const base = identifier => identifier.replace(/v[1-9]\d*$/, "");
          if (base(paper.identifier) !== base(item.identifier) ||
              canonical(paper.title) !== canonical(item.title)) {
            result.textContent = `题名或编号存在冲突，不自动下载。候选：${item.title}；官方：${paper.title}（${paper.identifier}）。请人工检查。`;
            return;
          }
          result.textContent = `官方核对：${paper.title} · ${paper.identifier} · ${
            paper.authors.join("、") || "作者缺失"} · ${paper.published || "日期缺失"}。`;
          if (!window.confirm(`核对并下载此单篇 PDF 到本地文献库？\n${paper.title}\n${
            paper.identifier} · ${paper.published || "日期未知"}\n不会批量下载。`)) {
            result.textContent += " 用户取消了下载；未写入文献库。";
            return;
          }
          const imported = await api("/api/arxiv/download", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({identifier: paper.identifier})
          });
          result.textContent = `已开始导入 ${paper.identifier}（${imported.id}）；请在左侧查看解析进度。`;
          importedSuccess = true;
          try { await refresh(); }
          catch (error) { toast("已提交导入，但文献列表刷新失败：" + error.message); }
          download.textContent = "已发起导入";
        } catch (error) {
          result.textContent = `未下载：${error.message}。可稍后重试；本地文献不受影响。`;
        } finally {
          download.disabled = importedSuccess;
        }
      };
      actions.append(download);
      card.append(actions);
      card.append(result);
      box.append(card);
    }
}
$("#recent-form").onsubmit = async (event) => {
  event.preventDefault();
  const topic = $("#recent-topic").value.trim(), box = $("#recent-results");
  const progress = el("p", "hint", "正在查询 arXiv 最近投稿；上次结果仍可查看…");
  box.prepend(progress);
  try {
    const data = await api("/api/recommendations?topic=" + encodeURIComponent(topic));
    renderRecentResults(data);
    try {
      localStorage.setItem(RECENT_CACHE_KEY, JSON.stringify({
        topic, saved_at: new Date().toISOString(), data: {
          note: data.note, items: data.items.slice(0, 15)
        }
      }));
    } catch { /* storage unavailable: collapse still preserves DOM */ }
  } catch (error) {
    progress.textContent = `更新失败：${error.message}；之前的搜索结果仍保留。`;
    progress.className = "paper-alert";
  }
};
function restoreRecentResults() {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_CACHE_KEY));
    if (!saved || typeof saved.topic !== "string" ||
        !Array.isArray(saved.data?.items) || saved.data.items.length > 15 ||
        !saved.data.items.every(item => item &&
          /^\d{4}\.\d{4,5}v[1-9]\d*$/.test(item.identifier) &&
          typeof item.title === "string" && item.title.length < 300 &&
          typeof item.published === "string" &&
          Number.isFinite(item.score) && Array.isArray(item.reasons))) return;
    $("#recent-topic").value = saved.topic;
    renderRecentResults(saved.data, true);
  } catch { /* corrupt browser cache: ignore and request a fresh search */ }
}
$("#tracking-form").onsubmit = async (event) => {
  event.preventDefault();
  const topic = $("#tracking-topic").value.trim();
  try {
    const response = await api("/api/subscriptions", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        topic, interval_minutes: Number($("#tracking-interval").value),
        max_results: 20
      })
    });
    $("#tracking-topic").value = "";
    toast(response.note);
    await loadSubscriptions();
  } catch (error) { toast(error.message); }
};
$("#tracking-reload").onclick = loadSubscriptions;
async function loadSubscriptions() {
  const box = $("#tracking-list");
  try {
    const data = await api("/api/subscriptions");
    box.replaceChildren();
    if (!data.subscriptions.length) {
      box.append(el("p", "hint", "尚无本机主题订阅。"));
      return;
    }
    for (const sub of data.subscriptions) {
      const card = el("div", "arxiv-item");
      card.append(
        el("strong", "", `${sub.topic} · ${sub.enabled ? "自动追踪中" : "已暂停"}`),
        el("p", "hint",
          `上次检查：${sub.last_run || "尚未执行"}；上次成功：${sub.last_success || "暂无"}；下一次：${sub.next_run || "暂停"}`)
      );
      if (sub.last_error)
        card.append(el("p", "paper-alert", `最近失败：${sub.last_error}`));
      const actions = el("div", "recommend-actions");
      const refresh = el("button", "btn light", "立即刷新");
      refresh.type = "button"; refresh.disabled = !sub.enabled;
      refresh.onclick = async () => {
        refresh.disabled = true;
        try {
          const result = await api(`/api/subscriptions/${sub.id}/refresh`, {method:"POST"});
          toast(`抓取 ${result.fetched} 条，新增作品 ${result.new_count} 篇，更新版本 ${result.updated_versions.length} 条`);
        } catch (error) { toast(error.message); }
        await loadSubscriptions();
      };
      const toggle = el("button", "btn light", sub.enabled ? "暂停" : "恢复");
      toggle.type = "button";
      toggle.onclick = async () => {
        try {
          await api(`/api/subscriptions/${sub.id}/${sub.enabled ? "pause" : "resume"}`,
            {method:"POST"});
          await loadSubscriptions();
        } catch (error) { toast(error.message); }
      };
      const remove = el("button", "btn light", "删除订阅");
      remove.type = "button";
      remove.onclick = async () => {
        if (!window.confirm(`删除「${sub.topic}」订阅及历史候选元数据？`)) return;
        try {
          await api(`/api/subscriptions/${sub.id}`, {method:"DELETE"});
          await loadSubscriptions();
        } catch (error) { toast(error.message); }
      };
      actions.append(refresh, toggle, remove);
      card.append(actions);
      const candidates = await api(`/api/subscriptions/${sub.id}/candidates`);
      if (!candidates.candidates.length) {
        card.append(el("p", "hint", "尚无已保存的候选；可立即刷新或等待计划任务。"));
      } else {
        card.append(el("p", "hint", `已保存 ${candidates.candidates.length} 条近期候选；仅元数据，不会自动下载。`));
        for (const item of candidates.candidates.slice(0, 8)) {
          const link = el("a", "nav-link",
            `${item.published} · ${item.title} · ${item.latest_identifier}`);
          link.href = `https://arxiv.org/abs/${item.latest_identifier}`;
          link.target = "_blank"; link.rel = "noopener noreferrer";
          card.append(link);
        }
      }
      box.append(card);
    }
  } catch (error) {
    box.replaceChildren(el("p", "hint", error.message));
  }
}
$("#ask-form").onsubmit = async (event) => {
  event.preventDefault();
  const question = $("#question").value.trim();
  if (!question) return;
  const chosen = chosenChatPapers();
  const route = chatTaskMode(question, chosen);
  if (route === "compare" || route === "task") {
    await runChatResearchTask(question, route, chosen);
    return;
  }
  if ($("#ask-live-mode").checked) {
    $("#answer").replaceChildren(el("p", "capability-note",
      "正在检索可定位原文；如选择 AI 解读，将用带短引文的中文解释回答，仍须核对原 PDF。"));
    const quote = $("#ask-quote").value.trim();
    $("#review-query").value = quote
      ? quote.slice(0, 260) : question;
    const wantsModel = $("#ask-auto-answer").checked && state.modelConfigured;
    if (wantsModel && !window.confirm(
      "将检索到的原文片段及你的问题发送给已配置的模型以生成中文解释，可能产生费用；仍需核对原文。继续吗？"
    )) return;
    $("#review-use-model").checked = wantsModel;
    autoReviewNext = true;
    $("#ask-submit").disabled = true;
    try {
      if (!await $("#review-start").onclick())
        $("#ask-submit").disabled = false;
    } catch (error) {
      autoReviewNext = false;
      $("#ask-submit").disabled = false;
      toast(error.message);
    }
    return;
  }
  const submit = $("#ask-submit");
  submit.disabled = true;
  submit.textContent = "正在检索…";
  const directTurn = addConversationTurn("evidence", question);
  answerInChat(directTurn, "正在检索并核查原文…", [], "retrieving");
  try {
  if (/^(?:这|那)?(?:两|二|几|多)?篇?(?:论文|文章|文献)(?:有无|有|是否有|有哪些|的)?(?:共同点|相同点|相似点|相似之处|异同|区别)[？?。!！]?$/.test(question)) {
    $("#compare-panel").open = true;
    const selected = [...$("#compare-choices").querySelectorAll("input:checked")];
    if (selected.length >= 2 && selected.length <= 4) {
      $("#answer").replaceChildren(el("p", "answer-text",
        "已按所选论文启动逐篇原文对照。请查看下方证据；不自动推断共同科研结论。"));
      await $("#compare-btn").onclick();
      return;
    }
  }
  $("#answer").replaceChildren(el("p", "empty", "正在检索原文…"));
  try {
    const data = await api("/api/ask", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, paper_id: $("#scope").value })
    });
    const box = $("#answer"); box.replaceChildren();
    answerInChat(directTurn, data.answer, data.evidence, "complete");
    box.append(el("p", "answer-text", data.answer));
    if (data.usage && data.usage.total_tokens) {
      const price = data.usage.estimated_cost_usd == null
        ? "价格未配置，暂不计算费用"
        : `估算费用 $${Number(data.usage.estimated_cost_usd).toFixed(6)}`;
      box.append(el("p", "metering",
        `本次模型消耗：输入 ${data.usage.prompt_tokens} tokens · 输出 ${
          data.usage.completion_tokens} tokens · 合计 ${data.usage.total_tokens} · ${price}`));
    } else if (data.mode === "evidence_only") {
      box.append(el("p", "metering",
        state.modelConfigured
          ? "未收到模型返回的 Token 用量，无法确认实际计费；请查看模型服务商账单。"
          : "本次仅运行本地检索，未向模型发送请求。"));
    }
    if (data.mode === "needs_attention") {
      const open = el("button", "btn light", "展开多篇论文证据对照并勾选论文");
      open.type = "button";
      open.onclick = () => {
        $("#compare-panel").open = true;
        $("#compare-panel").scrollIntoView?.({behavior: "smooth", block: "start"});
      };
      box.append(open);
    }
    if (data.audit_id) box.append(el("p", "hint", `审计事件 #${data.audit_id} 已保存`));
    for (const step of data.steps) box.append(el("div", "step", step));
    data.evidence.forEach((x, i) => {
      const card = el("div", "evidence");
      const link = el("a", "", `[${i + 1}] ${x.title} · 第 ${x.page_no} 页 · ${x.retrieval || "BM25"} ↗`);
      link.href = `/api/papers/${x.paper_id}/file#page=${x.page_no}`;
      link.onclick = (event) => {
        event.preventDefault(); showEvidence(x);
      };
      card.append(link, el("p", "", x.content)); box.append(card);
    });
    loadAudit();
  } catch (error) {
    answerInChat(directTurn, error.message, [], "error");
    $("#answer").replaceChildren(el("p", "empty", error.message));
  }
  } finally {
    submit.disabled = false;
    submit.textContent = "发送问题 →";
  }
};
$("#ask-live-mode").onchange = () => {
  $("#ask-submit").textContent = $("#ask-live-mode").checked
    ? "发送问题 →" : "直接检索并回答（模型可能计费）";
};
let activeReview = null;
let reviewLastEventId = 0;
let activeReviewStream = null;
let autoReviewNext = false, autoReviewId = "";
const REVIEW_STORAGE_KEY = "sourcelab-active-review-v1";
const WRITING_STORAGE_KEY = "sourcelab-writing-thread-v1";
let activeWritingThread = "";
let expandedEvidenceHistory = false;
function updateEvidenceHistory() {
  const turns = [...$("#evidence-conversation").children].filter(
    node => node.classList?.contains("conversation-turn"));
  const hiddenCount = Math.max(0, turns.length - 4);
  const toggle = $("#evidence-history-toggle");
  toggle.hidden = !hiddenCount;
  toggle.textContent = expandedEvidenceHistory
    ? `收起较早的 ${hiddenCount} 轮` : `查看更早的 ${hiddenCount} 轮对话`;
  toggle.setAttribute("aria-expanded", String(expandedEvidenceHistory));
  turns.forEach((turn, i) => { turn.hidden = !expandedEvidenceHistory && i < hiddenCount; });
}
$("#evidence-history-toggle").onclick = () => {
  expandedEvidenceHistory = !expandedEvidenceHistory;
  updateEvidenceHistory();
};
function addConversationTurn(kind, prompt, detail = "") {
  const box = kind === "writing" ? $("#writing-conversation") : $("#evidence-conversation");
  const turn = el("article", "conversation-turn");
  turn.append(el("strong", "", kind === "writing" ? "写作草稿" : "提问"),
    el("p", "conversation-prompt", prompt));
  if (detail) turn.append(el("p", "hint", detail));
  box.append(turn);
  if (kind === "evidence") updateEvidenceHistory();
  if (typeof box.scrollHeight === "number") box.scrollTop = box.scrollHeight;
  return turn;
}
function chosenChatPapers() {
  return [...$("#chat-paper-choices").querySelectorAll("input:checked")]
    .map(input => input.value);
}
$("#chat-mode").onchange = () => {
  // The normal composer routes automatically. Source-linked follow-ups use
  // the hidden one-turn QA override without changing other user sessions.
};
function chatTaskMode(question, ids) {
  const explicit = $("#chat-mode").value;
  if (explicit === "qa") return "qa";
  if (/对比|比较|异同|区别|共同点|差异|compare/i.test(question))
    return "compare";
  if (/未来工作|研究方向|版本差异|图谱|引用关系|future\s*work/i.test(question))
    return "task";
  return "qa";
}
async function streamChatTask(payload, trace) {
  const response = await fetch("/api/tasks/run/stream", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify(payload),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `任务请求失败 (${response.status})`);
  }
  if (!response.body?.getReader) throw new Error("浏览器不支持真实流式事件");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", result = null, received = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > 2_000_000) throw new Error("研究任务事件超出上限");
      buffer += decoder.decode(value, {stream:true});
      for (let index; (index = buffer.indexOf("\n")) >= 0;) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "result") result = event.data;
        else trace.append(el("p", "flow-event", `${event.type} · ${event.detail}`));
      }
    }
  } finally { reader.releaseLock(); }
  if (!result || buffer.trim()) throw new Error("事件流未完整结束；请检查任务审计后重试");
  return result;
}
async function runChatResearchTask(question, route, ids) {
  const papers = ids.length ? [...ids] : $("#scope").value ? [$("#scope").value] : [];
  if (route === "compare" && papers.length === 1 && state.selected &&
      !papers.includes(state.selected)) papers.unshift(state.selected);
  // An imported Transformer paper does not stand in for an absent BERT paper.
  // Fail visibly instead of answering a false comparison from unrelated PDFs.
  if (route === "compare" && /\bBERT\b/i.test(question) &&
      !papers.some(id => /\bBERT\b/i.test(
        state.papers.find(paper => paper.id === id)?.title || ""))) {
    const turn = addConversationTurn("evidence", question);
    answerInChat(turn, "本地尚未选中题名明确属于 BERT 的原论文。"
      + "无法凭 Transformer 的片段判断 BERT 承袭或抛弃了什么。"
      + "请先导入 BERT 论文并在“参与的论文”中选中它与目标 Transformer 论文，"
      + "再发送这道对比问题；不会为凑答案编造引用。", [], "complete");
    $("#chat-paper-picker").open = true;
    $("#question").value = "";
    return true;
  }
  if (route === "compare" && papers.length < 2) {
    $("#chat-paper-picker").open = true;
    const turn = addConversationTurn("evidence", question);
    answerInChat(turn, "跨论文问题需要至少两篇已解析、与提问对象对应的论文。"
      + "请展开“参与的论文”选中 2–4 篇；当前不能根据单篇来源给出可信对比。", [], "complete");
    $("#question").value = "";
    return true;
  }
  if (!papers.length || papers.length > 4) {
    $("#chat-paper-picker").open = true;
    const turn = addConversationTurn("evidence", question);
    answerInChat(turn, "这项研究任务需要 1–4 篇已解析论文作为可核对范围；"
      + "请在上方选定文献后重试。", [], "complete");
    $("#question").value = "";
    return true;
  }
  const useModel = $("#ask-auto-answer").checked && state.modelConfigured;
  if (useModel && !window.confirm("本轮可能先调用模型规划工具，"
    + "再基于原文证据请求回答，最多两次计费；无可靠证据不生成肯定结论。继续吗？")) return;
  const submit = $("#ask-submit"), turn = addConversationTurn("evidence", question,
    `${route === "compare" ? "跨论文对照" : "复合工具任务"} · ${papers.length} 篇论文`);
  const trace = el("details", "chat-sources chat-trace");
  trace.append(el("summary", "", "真实规划／搜索／校验步骤（点击展开）"));
  turn.append(trace);
  answerInChat(turn, "正在规划白名单工具并查找原文证据…", [], "retrieving");
  submit.disabled = true;
  try {
    const instruction = route === "compare" && !/比较|对比|异同|区别|共同点|compare/i.test(question)
      ? `比较所选论文：${question}` : question;
    const result = await streamChatTask({instruction,paper_ids:papers,use_model:useModel},
                                        trace);
    const evidence = [];
    for (const row of result.results || []) {
      const data = row.data;
      for (const hit of data?.evidence || []) evidence.push(hit);
      for (const paper of data?.rows || [])
        for (const hit of paper.evidence || []) evidence.push(hit);
    }
    const unique = [...new Map(evidence.map(hit =>
      [`${hit.paper_id}:${hit.chunk_id}`,hit])).values()];
    const summary = result.answer || (
      route === "compare"
        ? ("已检索所选论文；尚无通过主张核验的跨论文语义结论，不把"
          + "词面命中当作“承袭／抛弃”的事实。\n" +
          (result.results || []).flatMap(step =>
            (step.data?.rows || []).map(row =>
              `《${row.title}》：${row.evidence?.length || 0} 条候选原文`
              + (row.evidence?.length ? `，PDF 第 ${row.evidence[0].page_no} 页` : "")
              + "；是否支持本轮问题须逐页核对。")).join("\n"))
        : `工具链执行完成。${result.note}\n` +
          (result.plan || []).map(step =>
            `${step.tool}：${step.message || step.status}`).join("\n"))
      + (result.answer_warning ? `\n模型回答未展示：${result.answer_warning}` : "");
    answerInChat(turn, summary, result.answer_evidence?.length
      ? result.answer_evidence : unique, "complete");
    if (route === "compare") {
      const matrix = (result.results || []).find(row =>
        row.tool === "compare_papers" && row.data?.matrix)?.data;
      if (matrix) {
        const inspect = el("details", "chat-sources");
        inspect.append(el("summary", "", "展开六维证据矩阵（需人工复核）"));
        const matrixBox = el("div", "chat-matrix");
        inspect.append(matrixBox);
        renderCompare(matrix, matrixBox);
        turn.append(inspect);
      }
    }
    $("#question").value = "";
    $("#chat-mode").value = "auto";
    loadAudit();
  } catch (error) { answerInChat(turn, error.message, [], "error"); }
  finally { submit.disabled = false; }
  return true;
}
const REVIEW_STATUS_LABELS = {
  retrieving:"正在检索原文", awaiting_review:"已找到证据，准备回答",
  finalizing:"正在生成并核对回答", complete:"回答完成",
  no_evidence:"原文证据不足", error:"处理失败"
};
function answerInChat(turn, text, sources, status) {
  if (!turn) return;
  const sourceMarker = typeof text === "string" ? text.indexOf("\n原文片段 [") : -1;
  const sourceQuote = sourceMarker >= 0 ? text.slice(sourceMarker + 1) : "";
  const visibleAnswer = sourceMarker >= 0 ? text.slice(0, sourceMarker) : text;
  const answer = turn._result || el("div", "chat-answer");
  if (!turn._result) {
    turn._result = answer;
    turn.append(answer);
  }
  const textNode = el("div", "chat-answer-text research-followup-source",
    visibleAnswer || REVIEW_STATUS_LABELS[status] || "正在处理");
  answer.replaceChildren(el("div", "chat-avatar", "SourceLab"),textNode);
  if (status === "complete" && visibleAnswer) {
    const ask = el("button", "btn light chat-followup", "选中回答追问／纠错 ↗");
    ask.type = "button";
    ask.onclick = () => askAboutGeneratedText(
      textNode,
      sources?.[0]?.paper_id || $("#scope").value,
      sources?.[0]?.page_no || 0,
      sources?.[0]?.content || "",
      "依据原文提问的回答");
    answer.append(ask);
  }
  if (status === "complete" || status === "no_evidence" || status === "error") {
    if (!turn._sources) {
      const details = el("details", "chat-sources");
      details.append(el("summary", "", `原文证据与检索记录 · ${sources?.length || 0} 条（点击展开）`));
      if (sourceQuote) details.append(el("p", "nav-snippet", sourceQuote));
      appendConversationSources(details, sources || []);
      turn.append(details);
      turn._sources = details;
    }
  }
}
function appendConversationSources(turn, items) {
  (items || []).slice(0, 12).forEach((source, index) => {
    const row = el("div", "chat-source-row");
    const link = el("button", "nav-link",
      `原文 [${index + 1}] ${source.title || ""} · PDF 第 ${source.page_no} 页 →`);
    link.type = "button";
    link.onclick = () => jumpPaperOrNewWorkspace(
      source.paper_id, source.page_no, source.chunk_id);
    row.append(link);
    if (source.content || source.source_excerpt)
      row.append(el("p", "nav-snippet",
        (source.content || source.source_excerpt).slice(0, 650)));
    const follow = el("button", "btn light chat-followup",
      "引用此原文追问／纠错");
    follow.type = "button";
    follow.onclick = () => {
      if (!source.paper_id || !source.content) return;
      $("#scope").value = source.paper_id;
      $("#chat-mode").value = "qa";
      $("#ask-quote").value = source.content.slice(0, 1000);
      refreshAskQuoteChip();
      $("#question").value = `请对照所选原文，检查上一轮关于「${source.title || "该论文"}」的回答哪里有错或仍不确定：`;
      $("#review-query").value = source.content.slice(0, 260);
      $("#question").focus();
      toast("已将该证据作为新一轮问题的定位线索；旧回答不是新事实，编辑后按 Enter 发送");
    };
    row.append(follow);
    if (source.paper_id && source.chunk_id) {
      const keep = el("button", "btn light chat-followup", "加入组会笔记");
      keep.type = "button";
      keep.onclick = async () => {
        if (source.source_digest) return chooseMeetingSource(source);
        try {
          const verified = await api(`/api/papers/${source.paper_id}/note-source?chunk_id=${source.chunk_id}`);
          chooseMeetingSource(verified);
        } catch (error) { toast(`无法核对这条笔记来源：${error.message}`); }
      };
      row.append(keep);
    }
    turn.append(row);
  });
}
$("#evidence-new-thread").onclick = () => {
  if (activeReviewStream) activeReviewStream.close();
  activeReviewStream = null; activeReview = null; reviewLastEventId = 0;
  autoReviewNext = false; autoReviewId = "";
  $("#evidence-conversation").replaceChildren();
  expandedEvidenceHistory = false;
  updateEvidenceHistory();
  $("#review-workflow").hidden = true;
  $("#answer").replaceChildren();
  $("#review-query").value = "";
  $("#chat-mode").value = "auto";
  $("#question").value = "";
  $("#ask-quote").value = "";
  refreshAskQuoteChip();
  $("#ask-submit").disabled = false;
  try { sessionStorage.removeItem(REVIEW_STORAGE_KEY); } catch {}
};
$("#writing-new-thread").onclick = () => {
  activeWritingThread = "";
  $("#writing-conversation").replaceChildren();
  $("#writing-followup").value = "";
  try { sessionStorage.removeItem(WRITING_STORAGE_KEY); } catch {}
};
async function restoreWritingThread() {
  let id = "";
  try { id = sessionStorage.getItem(WRITING_STORAGE_KEY) || ""; } catch {}
  if (!/^[0-9a-f]{32}$/.test(id)) return;
  try {
    const data = await api(`/api/writing/threads/${id}`);
    activeWritingThread = id;
    for (const record of data.turns) {
      const turn = addConversationTurn("writing", record.idea,
        record.instruction ? `本轮修改：${record.instruction}` : "");
      turn.append(el("p", "answer-text",
        record.result.model_draft || JSON.stringify(record.result.outline || {})));
      appendConversationSources(turn, record.result.evidence);
    }
  } catch {
    try { sessionStorage.removeItem(WRITING_STORAGE_KEY); } catch {}
  }
}
const REVIEW_EVENT_LABELS = {
  planned: "规划检索", searching: "搜索原文", evidence: "证据待筛",
  no_evidence: "证据不足", human_review: "人工筛选",
  assess: "相关性检查", retry: "改写并重检索",
  repair: "修复不合格草稿", recovered: "受限补救取得候选", stopped: "有界停止",
  model_request: "模型请求中", verified: "草稿规则检查",
  rejected: "回退原文", complete: "已完成", error: "工具失败",
};
function renderReviewTimeline(events) {
  const box = $("#review-timeline");
  box.replaceChildren();
  (events || []).forEach(event => {
    const row = el("div", "review-event",
      `${REVIEW_EVENT_LABELS[event.kind] || event.kind} · ${event.detail}`);
    row.dataset.eventId = event.id;
    box.append(row);
  });
}
function renderReviewEvidence(items) {
  const box = $("#review-evidence");
  box.replaceChildren();
  (items || []).forEach((item, index) => {
    const row = el("div", "review-evidence");
    const check = document.createElement("input");
    check.type = "checkbox"; check.dataset.chunkId = item.chunk_id;
    const body = el("div");
    const source = el("button", "nav-link",
      `[${index + 1}] ${item.title} · PDF 第${item.page_no}页 · ${item.retrieval || "证据"}`);
    source.type = "button";
    source.onclick = () => showEvidence(item);
    body.append(source);
    body.append(el("p", "", item.content));
    row.append(check, body); box.append(row);
  });
}
function applyReviewState(state) {
  if (state.id !== activeReview) return;
  if (["complete", "no_evidence", "error"].includes(state.status))
    $("#ask-submit").disabled = false;
  $("#review-status").textContent = REVIEW_STATUS_LABELS[state.status] || state.status;
  renderReviewTimeline(state.events);
  if (state.status === "awaiting_review") {
    if ($("#review-finalize").disabled) renderReviewEvidence(state.evidence);
    $("#review-finalize").disabled = false;
    if (autoReviewId === state.id) {
      autoReviewId = "";
      // User already confirmed a possibly charged interpretation before
      // retrieval. Never auto-finalize an unrelated/restored round.
      setTimeout(() => {
        if (activeReview === state.id) $("#review-finalize").onclick();
      }, 0);
    }
  } else if (state.status === "no_evidence" || state.status === "error") {
    $("#review-evidence").replaceChildren(el("p", "hint",
      state.answer || "本轮无可核对的证据。可修改上方问题后重新检索。"));
  } else if (state.status === "complete") {
    $("#answer").replaceChildren();
    if (state.audit_id) $("#answer").append(el("p", "hint",
      `审计事件 #${state.audit_id} 已保存`));
    if ($("#review-finalize").textContent !== "已提交") loadAudit();
    $("#review-finalize").textContent = "已提交";
  }
  const turn = [...$("#evidence-conversation").children].find(
    node => node.dataset?.reviewId === state.id);
  if (turn && state.status === "complete") turn._answer = state.answer;
  answerInChat(turn,
    state.status === "complete" ? state.answer
    : state.status === "no_evidence" || state.status === "error"
      ? state.answer || "目前没有足够的可核对原文；请补充关键词或划选原文。"
    : state.status === "awaiting_review"
      ? `找到 ${(state.evidence || []).length} 条原文，正在准备回答…`
      : REVIEW_STATUS_LABELS[state.status],
    state.evidence, state.status);
}
function connectReviewEvents(id) {
  const stream = new EventSource(`/api/review/sessions/${id}/events?after=${reviewLastEventId}`);
  activeReviewStream = stream;
  stream.addEventListener("progress", async event => {
    if (id !== activeReview) { stream.close(); return; }
    const item = JSON.parse(event.data);
    reviewLastEventId = Math.max(reviewLastEventId, Number(item.id) || 0);
    const box = $("#review-timeline");
    if (![...box.children].some(x => x.dataset.eventId === String(item.id))) {
      const row = el("div", "review-event",
        `${REVIEW_EVENT_LABELS[item.kind] || item.kind} · ${item.detail}`);
      row.dataset.eventId = item.id;
      box.append(row);
      const turn = [...$("#evidence-conversation").children].find(
        node => node.dataset?.reviewId === id);
      if (turn) {
        turn._traceItems ||= [];
        turn._traceItems.push(item);
        if (!turn._trace) {
          turn._trace = el("details", "chat-sources chat-trace");
          turn._trace.append(el("summary", "", "检索与校验过程（点击展开）"));
          turn.append(turn._trace);
        }
        const traceRow = el("div", "chat-trace-row");
        traceRow.append(el("p", "flow-event",
          `${REVIEW_EVENT_LABELS[item.kind] || item.kind} · ${item.detail}`));
        const query = el("button", "btn light chat-followup", "就此步骤追问／纠错");
        query.type = "button";
        query.onclick = () => {
          $("#chat-mode").value = "qa";
          $("#question").value =
            `请解释这条检索与校验记录在 SourceLab 中是什么意思：「${item.detail.slice(0, 95)}」。`
            + "说明它实际做了什么、不能证明什么；若原文不足请明确说不足。";
          $("#review-query").value = item.detail.slice(0, 260);
          $("#question").focus();
        };
        traceRow.append(query);
        turn._trace.append(traceRow);
      }
    }
    const state = await api(`/api/review/sessions/${id}`);
    applyReviewState(state);
  });
  stream.addEventListener("ready", async () => {
    stream.close();
    if (activeReviewStream === stream) activeReviewStream = null;
    try { applyReviewState(await api(`/api/review/sessions/${id}`)); }
    catch (error) { toast(error.message); }
  });
  stream.onerror = async () => {
    stream.close();
    if (activeReviewStream === stream) activeReviewStream = null;
    try {
      applyReviewState(await api(`/api/review/sessions/${id}`));
    } catch (error) { toast(`事件流中断：${error.message}`); }
  };
}
$("#review-start").onclick = async () => {
  let question = $("#question").value.trim();
  if (!question && activeReview)
    question = (await api(`/api/review/sessions/${activeReview}`)).question;
  if (!question) { toast("请先填写问题"); return false; }
  if (!activeReview && !$("#review-query").value.trim()) $("#review-query").value = question;
  const search_query = $("#review-query").value.trim();
  if (!search_query) { toast("请输入检索词"); return false; }
  if (activeReview) {
    const previous = await api(`/api/review/sessions/${activeReview}`);
    if (previous.status === "retrieving" || previous.status === "finalizing") {
      toast("上一轮正在运行，请稍后再修订"); return false;
    }
  }
  try {
    const data = await api("/api/review/sessions", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({question, search_query, paper_id: $("#scope").value,
        parent_id: activeReview})
    });
    if (activeReviewStream) activeReviewStream.close();
    activeReview = data.id;
    autoReviewId = autoReviewNext ? data.id : "";
    autoReviewNext = false;
    const turn = addConversationTurn("evidence", question,
      `检索词：${search_query} · ${$("#scope").selectedOptions?.[0]?.textContent || "已解析论文"}`);
    turn.dataset.reviewId = activeReview;
    turn._question = question;
    try { sessionStorage.setItem(REVIEW_STORAGE_KEY, activeReview); } catch {}
    reviewLastEventId = 0;
    $("#review-start").textContent = "修改问题后重新检索 ↻";
    $("#review-workflow").hidden = false;
    $("#review-status").textContent = REVIEW_STATUS_LABELS.retrieving;
    $("#review-timeline").replaceChildren();
    $("#review-evidence").replaceChildren();
    $("#review-finalize").disabled = true;
    $("#review-finalize").textContent = "提交人工筛选";
    answerInChat(turn, REVIEW_STATUS_LABELS.retrieving, [], "retrieving");
    $("#question").value = "";
    $("#ask-quote").value = "";
    refreshAskQuoteChip();
    $("#review-query").value = "";
    connectReviewEvents(activeReview);
    return true;
  } catch (error) { autoReviewNext = false; toast(error.message); return false; }
};
async function restoreReviewSession() {
  let saved = "";
  try { saved = sessionStorage.getItem(REVIEW_STORAGE_KEY) || ""; } catch {}
  if (!/^[0-9a-f]{32}$/.test(saved)) return;
  try {
    const state = await api(`/api/review/sessions/${saved}`);
    activeReview = saved;
    const history = [];
    const seen = new Set();
    let cursor = state;
    for (let i = 0; cursor && i < 12 && !seen.has(cursor.id); i++) {
      seen.add(cursor.id); history.unshift(cursor);
      cursor = cursor.parent_id ? await api(`/api/review/sessions/${cursor.parent_id}`) : null;
    }
    for (const record of history) {
      const turn = addConversationTurn("evidence", record.question,
        `检索词：${record.search_query || record.question}`);
      turn.dataset.reviewId = record.id;
      turn._question = record.question;
      const legacyPlaceholder = record.answer?.startsWith(
        "已保留人工筛选的原文证据。请核对每条来源；不自动推断事实。");
      turn._answer = record.answer || "";
      answerInChat(turn, legacyPlaceholder
        ? "历史记录：旧版仅保留了原文候选，未形成针对问题的回答。"
          + "请重新发送；如果要比较 BERT，请先导入并选择 BERT 原论文与 Transformer 原论文。"
        : record.status === "complete" ? record.answer
        : REVIEW_STATUS_LABELS[record.status] || "等待处理",
        record.evidence, record.status);
    }
    $("#review-workflow").hidden = false;
    $("#review-start").textContent = "修改问题后重新检索 ↻";
    $("#question").value = "";
    $("#review-query").value = state.search_query || state.question;
    if (!state.selected) $("#scope").value = state.paper_id || "";
    $("#review-status").textContent = REVIEW_STATUS_LABELS[state.status] || state.status;
    renderReviewTimeline(state.events);
    if (state.status === "awaiting_review") {
      renderReviewEvidence(state.evidence);
      $("#review-finalize").disabled = false;
    } else if (state.status === "retrieving" || state.status === "finalizing") {
      reviewLastEventId = state.events.at(-1)?.id || 0;
      connectReviewEvents(saved);
    } else {
      applyReviewState(state);
    }
  } catch {
    try { sessionStorage.removeItem(REVIEW_STORAGE_KEY); } catch {}
  }
}
$("#review-finalize").onclick = async () => {
  if (!activeReview) return;
  const id = activeReview;
  const rejected_ids = [...document.querySelectorAll("#review-evidence input:checked")]
    .map(x => Number(x.dataset.chunkId));
  const button = $("#review-finalize"); button.disabled = true; button.textContent = "正在核验…";
  try {
    await api(`/api/review/sessions/${id}/finalize`, {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        rejected_ids, use_model: $("#review-use-model").checked
      })
    });
    const stream = new EventSource(`/api/review/sessions/${id}/events?after=${reviewLastEventId}`);
    stream.addEventListener("progress", async event => {
      const item = JSON.parse(event.data);
      reviewLastEventId = Math.max(reviewLastEventId, Number(item.id) || 0);
      applyReviewState(await api(`/api/review/sessions/${id}`));
      if ($("#review-status").textContent === REVIEW_STATUS_LABELS.complete) stream.close();
    });
    stream.addEventListener("ready", async () => {
      stream.close();
      applyReviewState(await api(`/api/review/sessions/${id}`));
    });
    stream.onerror = async () => {
      stream.close();
      try {
        const state = await api(`/api/review/sessions/${id}`);
        if (state.status === "complete") {
          applyReviewState(state);
        } else {
          toast("事件流断开；请刷新页面后查看任务状态");
        }
      } catch (error) { toast(error.message); }
    };
  } catch (error) { button.disabled = false; button.textContent = "提交人工筛选"; toast(error.message); }
};
const auditModes = {
  completed: "已完成", partial: "部分完成", needs_attention: "需要操作",
  no_evidence: "未找到证据", evidence_only: "仅有原文证据",
  evidence_candidates: "写作证据候选", model_draft: "模型草稿（待核验）",
  grounded: "有原文证据", model_answer: "模型回答（请核对）"
};
const auditTools = {
  retrieve: "检索原文", compare_papers: "逐篇对照", future_work: "未来工作",
  version_comparison: "版本比较", citation_graph: "引用图谱",
  import_requires_confirmation: "等待确认导入"
};
const auditStatuses = {
  ok: "已完成", no_evidence: "无匹配证据", needs_input: "需要用户操作", error: "执行失败"
};
let auditExpanded = false;
function renderAuditRows(box, events) {
  box.replaceChildren();
  if (!events.length) {
    box.append(el("p", "hint", "尚无问答审计记录。")); return;
  }
  const visible = box === $("#audit-list") && !auditExpanded
    ? events.slice(0, 5) : events;
  visible.forEach(event => {
    const row = el("article", "audit-row");
    const stamp = new Date(event.created_at).toLocaleString();
    const evidenceCount = Array.isArray(event.evidence_ids) ? event.evidence_ids.length : 0;
    const tokenText = event.total_tokens
      ? ` · tokens ${event.total_tokens}${
        event.estimated_cost_usd == null ? "" :
          ` · $${Number(event.estimated_cost_usd).toFixed(6)}`
      }`
      : "";
    const badge = el("span", "audit-badge" +
      (["needs_attention", "no_evidence"].includes(event.mode) ? " warn" : ""),
      auditModes[event.mode] || event.mode || "未知状态");
    row.append(badge, el("span", "hint", `　#${event.id} · ${stamp}`),
      el("p", "audit-question", event.question),
      el("p", "hint", `原文证据 ${evidenceCount} 条${tokenText} · ${
        evidenceCount ? "请点击结果中的原文链接核对" :
          "没有可供核对的原文片段；不要将此记录当作论文结论"
      }`));
    if (Array.isArray(event.steps) && event.steps.length) {
      const details = el("details", "audit-steps");
      details.append(el("summary", "", `查看执行步骤（${event.steps.length}）`));
      event.steps.forEach(step => details.append(el("p", "",
        typeof step === "string" ? step
          : `${auditTools[step.tool] || step.tool || "工具"} · ${
            auditStatuses[step.status] || step.status || "未知"
          }：${step.message || step.reason || "没有附加说明"}`)));
      row.append(details);
    }
    box.append(row);
  });
  if (box === $("#audit-list") && events.length > 5) {
    $("#audit-more").hidden = false;
    $("#audit-more").textContent = auditExpanded
      ? "收起历史，仅看最近 5 条" : `查看全部 ${events.length} 条`;
  } else if (box === $("#audit-list")) {
    $("#audit-more").hidden = true;
  }
}
$("#audit-refresh").onclick = loadAudit;
$("#audit-more").onclick = () => {
  auditExpanded = !auditExpanded;
  $("#audit-panel").open = true;
  loadAudit();
};
$("#audit-large-refresh").onclick = loadAudit;
function closeAuditWindow() {
  $("#audit-window").hidden = true;
  $("#page-layout").inert = false;
  document.querySelector(".topbar").inert = false;
  document.querySelector(".view-controls").inert = false;
  $("#audit-expand").setAttribute("aria-expanded", "false");
  $("#audit-expand").focus();
}
$("#audit-expand").onclick = () => {
  $("#audit-window").hidden = false;
  $("#page-layout").inert = true;
  document.querySelector(".topbar").inert = true;
  document.querySelector(".view-controls").inert = true;
  $("#audit-expand").setAttribute("aria-expanded", "true");
  $("#audit-close").focus();
  loadAudit();
};
$("#audit-close").onclick = closeAuditWindow;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#audit-window").hidden) closeAuditWindow();
});
async function loadAudit() {
  try {
    const data = await api("/api/audit?limit=20");
    renderAuditRows($("#audit-list"), data.events);
    renderAuditRows($("#audit-large-list"), data.events);
  } catch (error) {
    renderAuditRows($("#audit-list"), []);
    $("#audit-large-list").replaceChildren(el("p", "hint", error.message));
    $("#audit-list").replaceChildren(el("p", "hint", error.message));
  }
}
async function streamWriting(payload, trace, turn = null) {
  const response = await fetch("/api/writing/grounded/stream", {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || `写作请求失败 (${response.status})`);
  }
  if (!response.body?.getReader) throw new Error("浏览器不支持读取流；请取消实时流程选项再试");
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "", result = null, bytes = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2_000_000) throw new Error("事件流超出上限");
      buffer += decoder.decode(value, {stream:true});
      let pos;
      while ((pos = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, pos).trim();
        buffer = buffer.slice(pos + 1);
        if (!line) continue;
        const item = JSON.parse(line);
        if (item.type === "error") throw new Error(item.message);
        if (item.type === "result") result = item.data;
        else {
          const label = `${{planned:"已规划范围", evidence:"原文检索完成", model_request:"模型请求中",
            check:"结果核验"}[item.type] || item.type} · ${item.detail || ""}${
            item.count == null ? "" : ` · ${item.count} 条证据`}`;
          trace.append(el("p", "flow-event", label));
          if (turn) turn.append(el("p", "flow-event", label));
        }
      }
    }
  } finally { reader.releaseLock(); }
  if (!result || buffer.trim()) throw new Error("事件流不完整；未确认生成成功，请核对审计记录再重试");
  return result;
}
$("#outline-form").onsubmit = async (event) => {
  event.preventDefault();
  const box = $("#outline"), submit = $("#outline-submit");
  const trace = $("#writing-flow");
  const instruction = $("#writing-followup").value.trim();
  submit.disabled = true;
  trace.replaceChildren(el("p", "flow-event",
    "已提交写作任务；显示实际服务端事件，不展示模型私有推理或假逐字输出。"));
  box.replaceChildren(el("p", "hint", "正在检索所选论文并整理框架候选…"));
  try {
    const ids = [...$("#writing-choices").querySelectorAll("input:checked")]
      .map(x => x.value);
    if (!ids.length || ids.length > 8) {
      box.replaceChildren(el("p", "paper-alert",
        "请先在上方勾选 1–8 篇已解析论文；无论文证据时不能生成有出处的框架。"));
      return;
    }
    const turn = addConversationTurn("writing", $("#idea").value.trim(),
      instruction ? `本轮修改：${instruction}` : "新一轮原文核对与框架生成");
    const payload = {
      idea: $("#idea").value, paper_ids: ids,
      use_model: $("#writing-use-model").checked,
      instruction, ...(activeWritingThread ? {thread_id: activeWritingThread} : {})
    };
    const data = $("#writing-stream-mode").checked
      ? await streamWriting(payload, trace, turn)
      : await api("/api/writing/grounded", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload) });
    activeWritingThread = data.thread_id || activeWritingThread;
    if (activeWritingThread) {
      try { sessionStorage.setItem(WRITING_STORAGE_KEY, activeWritingThread); } catch {}
    }
    turn.append(el("p", "answer-text",
      data.model_draft || Object.entries(data.outline || {})
        .map(([heading, content]) => `${heading}：${Array.isArray(content) ? content.join("；") : content}`)
        .join("\n")));
    appendConversationSources(turn, data.evidence);
    trace.append(el("p", "flow-event complete",
      `结果已落库 · 审计 #${data.audit_id}。以下为可展开核对的最终草稿，而非模型思维链。`));
    box.replaceChildren();
    box.append(el("p", "capability-note",
      `运行结果：${data.status === "no_evidence" ? "未找到相关原文，只有待验证模板" :
        "找到原文背景候选，仍需逐条核查"}；模型草稿：${
        data.model_status === "verified_rules" ? "已生成，通过逐句引文/字面主张规则（不代表语义正确）" :
        data.model_status === "fallback" ? "请求失败，已退回离线模板" :
        "未请求（未勾选模型）"
      } · 审计 #${data.audit_id || "—"}`));
    if (data.model_draft) {
      box.append(el("h3", "", "模型背景草稿 · 通过逐句引文/字面主张规则，不代表语义已核验"),
        el("p", "answer-text", data.model_draft),
        el("p", "hint", "草稿中的 [n] 对应下方「原文证据 [n]」；请逐句对照原 PDF。"));
    } else if (data.model_error) {
      box.append(el("p", "paper-alert", data.model_error));
    }
    box.append(el("p", "hint", data.note));
    for (const [title, text] of Object.entries(data.outline)) {
      const section = el("section", "writing-edit-section");
      const initial = Array.isArray(text)
        ? (text.join("\n") || "暂无可核实引用") : String(text);
      const paragraph = el("p", "", initial);
      const edit = el("button", "btn light", "人工修改这段");
      edit.type = "button";
      edit.onclick = () => {
        const field = el("textarea", "writing-edit-input");
        field.maxLength = 8000; field.rows = 5; field.value = paragraph.textContent;
        const save = el("button", "btn light", "保存到当前页面（不训练模型）");
        save.type = "button";
        save.onclick = () => {
          paragraph.textContent = field.value.trim() || initial;
          edit.textContent = "继续人工修改";
          field.remove(); save.remove();
          section.append(el("p", "hint", "人工编辑草稿；未做原文语义验证，不会训练模型或修改 PDF。"));
        };
        section.append(field, save);
        field.focus();
      };
      section.append(el("h3", "", title), paragraph, edit);
      box.append(section);
    }
    if (data.transfer_plan?.length) {
      box.append(el("h3", "", "迁移到目标领域：待验证研究计划"));
      box.append(el("p", "capability-note",
        data.target_domain_matches
          ? "已在所选原文中命中目标域词项；这只是先例线索，不证明方法适合迁移，也不证明创新。"
          : "当前所选论文未命中目标域词项；请补充目标领域文献，不能据此声称没有先例。"));
    }
    box.append(el("h3", "", "Related Work 候选 · 原文证据"));
    if (!data.evidence.length) box.append(el("p", "hint",
      "当前选择的论文未检索到足够候选原文，References 不得编造。"));
    data.evidence.forEach((item, index) => {
      const row = el("div", "evidence");
      const button = el("button", "nav-link",
        `原文证据 [${index + 1}] · 文献编号 [${item.reference_label}] · ${item.claim} ↗`);
      button.onclick = () => showEvidence({
        paper_id: item.paper_id, page_no: item.page_no,
        chunk_id: item.chunk_id
      });
      row.append(button, el("p", "nav-snippet", item.source_excerpt));
      box.append(row);
    });
    box.append(el("h3", "", "References 候选（编号待核实）"));
    data.references.forEach(ref =>
      box.append(el("p", "nav-snippet",
        `[${ref.label}] ${ref.title} · arXiv:${ref.arxiv_id} · ${ref.verification}`)));
    (data.skipped || []).forEach(item => box.append(
      el("p", "hint", `未引用《${item.title}》：${item.reason}`)));
    loadAudit();
  } catch (error) { box.replaceChildren(el("p", "paper-alert", error.message)); }
  finally { submit.disabled = false; }
};
$("#writing-plan-ai").onclick = async () => {
  const ids = [...$("#writing-choices").querySelectorAll("input:checked")]
    .map(item => item.value);
  const idea = $("#idea").value.trim();
  if (!ids.length || ids.length > 8 || idea.length < 5)
    return toast("请输入研究任务（至少 5 字）并选中 1–8 篇已解析论文");
  if (!window.confirm("将研究 Idea、填写的条件以及最多 6 条命中原文发送模型，"
    + "发起一次可能计费的研究计划请求。结果仅为待验证设计，不能写成已完成实验。继续吗？")) return;
  const button = $("#writing-plan-ai"), box = $("#writing-plan-results");
  button.disabled = true;
  box.replaceChildren(el("p", "hint", "正在拟定可证伪的研究任务和实验计划…"));
  try {
    const result = await api("/api/writing/plan", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        idea, details: $("#plan-details").value.trim(), paper_ids: ids,
        confirm_cost: true,
      }),
    });
    box.replaceChildren(el("p", result.plan ? "capability-note" : "paper-alert",
      `${result.message} · 审计 #${result.audit_id}`),
    el("p", "hint", result.note));
    if (result.usage?.total_tokens) box.append(el("p", "metering",
      `模型返回 ${result.usage.total_tokens} tokens，实际费用请核对服务商账单。`));
    if (result.plan) {
      for (const [key, title] of [
        ["task_scope", "任务与目标（拟议）"],
        ["method_hypothesis", "方法假设（待证伪）"],
        ["dataset_plan", "数据集、标签与划分（计划）"],
        ["experiment_plan", "对照、消融与评测（计划）"],
        ["risk_checks", "泄漏、偏差与失败案例（计划）"],
      ]) box.append(el("h3", "", title), el("p", "answer-text", result.plan[key]));
      for (const item of result.evidence) {
        const source = el("button", "nav-link",
          `${item.source_id}：《${item.title}》PDF 第 ${item.page_no} 页 ↗`);
        source.onclick = () => jumpPaperOrNewWorkspace(item.paper_id, item.page_no);
        box.append(source);
      }
    }
    loadAudit();
  } catch (error) { box.replaceChildren(el("p", "paper-alert", error.message)); }
  finally { button.disabled = !state.modelConfigured; }
};
$("#verify-writing-refs").onclick = async () => {
  const ids = [...$("#writing-choices").querySelectorAll("input:checked")]
    .map(x => x.value);
  if (!ids.length || ids.length > 8)
    return toast("请先勾选 1–8 篇待核验论文");
  const box = $("#writing-verification");
  box.replaceChildren(el("p", "hint", "正在逐篇向 arXiv 核对公开元数据…"));
  try {
    const result = await api("/api/writing/verify-references", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({paper_ids: ids})
    });
    box.replaceChildren(el("p", "hint", result.note));
    result.items.forEach(item => {
      const row = el("div", "compare-row");
      row.append(
        el("strong", "", `${item.local_title} · ${item.status}`),
        el("p", "hint", item.note)
      );
      if (item.official) {
        row.append(el("p", "nav-snippet",
          `${item.official.title} · arXiv:${item.official.identifier} · `
          + `${item.official.authors.join(", ")} · ${item.official.published}`));
      }
      box.append(row);
    });
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
};
$("#diagram-btn").onclick = () => {
  const idea = $("#idea").value.trim();
  if (!idea) return toast("请先填写研究想法");
  const names = ["研究问题", "本地文献线索", "原文证据", "任务/数据定义",
    "拟议方法假设", "对照与消融", "人工核验"];
  const edges = [[0,3],[1,2],[2,4],[3,4],[4,5],[5,6]].map(([from,to]) => ({
    from: `N${from+1}`, to: `N${to+1}`, label: "待验证流程",
  }));
  renderProposedTopology({diagram: {
    nodes: names.map((label, i) => ({
      id: `N${i+1}`, label: i === 0 ? `研究：${idea.slice(0, 27)}` : label,
      kind: "proposal", source_id: "", source_quote: "",
    })), edges,
  }, evidence: []}, true);
};
function renderProposedTopology(result, offline = false) {
  const {nodes, edges} = result.diagram;
  const safe = text => text.replace(/[^\p{L}\p{N}_ \-]/gu, " ").slice(0, 65);
  $("#diagram-code").textContent = [
    "flowchart LR",
    ...nodes.map(node =>
      `  ${node.id}["${safe(node.label)} · ${
        node.kind === "source" ? node.source_id : "待验证设计"}"]`),
    ...edges.map(edge => `  ${edge.from} -->|${safe(edge.label)}| ${edge.to}`),
  ].join("\n");
  const svg = renderMethodSvg(nodes, edges, offline);
  const preview = $("#diagram-preview");
  preview.replaceChildren(svg);
  $("#diagram-expand").disabled = false;
  $("#diagram-download").disabled = false;
  nodes.filter(node => node.kind === "source").forEach(node => {
    const source = result.evidence.find(item => item.source_id === node.source_id);
    if (!source) return;
    const link = el("button", "nav-link",
      `${node.id} · ${node.source_id}：${node.source_quote} · PDF 第 ${source.page_no} 页 ↗`);
    link.onclick = () => jumpPaperOrNewWorkspace(source.paper_id, source.page_no);
    preview.append(link);
  });
}
let paperMethodSvgSerial = 0;
function renderPaperMethodSvg(nodes, edges) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const make = (tag, attrs = {}, content = null, parent = svg) => {
    const item = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs))
      item.setAttribute(key, String(value));
    if (content != null) item.textContent = content;
    parent.append(item); return item;
  };
  const byId = new Map(nodes.map(node => [node.id, node]));
  const indegree = new Map(nodes.map(node => [node.id, 0]));
  const successors = new Map(nodes.map(node => [node.id, []]));
  for (const edge of edges) {
    if (byId.has(edge.from) && byId.has(edge.to)) {
      indegree.set(edge.to, indegree.get(edge.to) + 1);
      successors.get(edge.from).push(edge.to);
    }
  }
  const layers = new Map(nodes.map(node => [node.id, 0]));
  const queue = nodes.filter(node => !indegree.get(node.id)).map(node => node.id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift();
    visited++;
    for (const next of successors.get(id)) {
      layers.set(next, Math.max(layers.get(next), layers.get(id) + 1));
      indegree.set(next, indegree.get(next) - 1);
      if (!indegree.get(next)) queue.push(next);
    }
  }
  if (visited !== nodes.length)
    nodes.forEach((node, index) => layers.set(node.id, Math.floor(index / 2)));
  const columns = new Map();
  for (const node of nodes) {
    const index = layers.get(node.id);
    columns.set(index, [...(columns.get(index) || []), node.id]);
  }
  const numberOfColumns = Math.max(...columns.keys()) + 1;
  const rows = Math.max(...[...columns.values()].map(items => items.length));
  const width = Math.max(740, 84 + numberOfColumns * 288);
  const height = Math.max(370, 126 + rows * 234);
  svg.setAttribute("xmlns", ns);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  const arrowId = `paper-method-arrow-${++paperMethodSvgSerial}`;
  const defs = make("defs");
  const marker = make("marker", {
    id: arrowId, viewBox:"0 0 10 10", refX:9, refY:5,
    markerWidth:7, markerHeight:7, orient:"auto",
  }, null, defs);
  make("path", {d:"M 0 0 L 10 5 L 0 10 z", fill:"#a97646"},null,marker);
  make("rect", {x:0,y:0,width,height,fill:"#f5f8fa"});
  make("rect", {x:18,y:16,width:width-36,height:64,rx:14,
    fill:"#ffffff",stroke:"#dce6e9"});
  make("text", {x:40,y:43,"font-size":17,"font-weight":750,fill:"#253e4a"},
    "论文方法 · 来源可定位的解读草稿");
  make("text", {x:40,y:65,"font-size":11,fill:"#687f88"},
    "蓝色：输入   青色：方法步骤   紫色：输出   虚线箭头：AI 推断，须核对原文");
  const position = new Map();
  for (const [column, ids] of columns)
    ids.forEach((id, row) => position.set(id, {
      x:44+column*288, y:110+row*234+(rows-ids.length)*117,
    }));
  edges.forEach((edge, index) => {
    const start = position.get(edge.from), end = position.get(edge.to);
    if (!start || !end) return;
    const sx = start.x+230, sy = start.y+94;
    const backward = end.x <= start.x;
    const ex = backward ? end.x+115 : end.x-7;
    const ey = backward ? end.y-7 : end.y+94;
    const path = backward ?
      `M ${sx} ${sy} C ${sx+55} ${sy-85-index*8} ${ex+30} ${ey-70-index*8} ${ex} ${ey}` :
      `M ${sx} ${sy} C ${sx+35} ${sy} ${ex-35} ${ey} ${ex} ${ey}`;
    const route = make("path", {d:path,fill:"none",stroke:"#ac804f",
      "stroke-width":2,"stroke-dasharray":"6 5","marker-end":`url(#${arrowId})`});
    make("title",{},`${edge.from} → ${edge.to}：${edge.label}；AI 推断，待人工核查`,route);
    const middleX = (sx+ex)/2, middleY = (sy+ey)/2-9;
    const short = Array.from(edge.label || "").slice(0,5).join("");
    if (!backward && ex-sx>30) {
      make("rect",{x:middleX-27,y:middleY-12,width:54,height:20,rx:9,
        fill:"#ffffff",stroke:"#eadcc9"});
      make("text",{x:middleX,y:middleY+2,"text-anchor":"middle",
        "font-size":9,fill:"#8a603d"},short);
    }
  });
  const palette = {
    input: {bar:"#4b86ba",ink:"#2d638f",fill:"#e9f3fc",kind:"输入"},
    step: {bar:"#4d7ea9",ink:"#295378",fill:"#edf3f7",kind:"方法"},
    output: {bar:"#718da3",ink:"#36546e",fill:"#edf0f4",kind:"输出"},
  };
  for (const node of nodes) {
    const {x,y} = position.get(node.id), color = palette[node.role] || palette.step;
    const group = make("g",{"data-method-node":node.id});
    make("rect",{x,y,width:230,height:194,rx:13,fill:"#ffffff",
      stroke:"#dce6e9","stroke-width":1.5},null,group);
    make("rect",{x,y,width:6,height:194,rx:3,fill:color.bar},null,group);
    make("rect",{x:x+16,y:y+12,width:48,height:20,rx:10,fill:color.fill},null,group);
    make("text",{x:x+40,y:y+26,"text-anchor":"middle","font-size":11,
      "font-weight":700,fill:color.ink},color.kind,group);
    make("text",{x:x+211,y:y+26,"text-anchor":"end","font-size":10,
      fill:"#79909a"},node.id,group);
    const labelLines = [""];
    let length = 0;
    for (const char of Array.from(node.label.replace(/\s+/g," ").trim())) {
      const weight = /[\x00-\x7f]/.test(char) ? .6 : 1;
      if (length + weight > 14 && labelLines.length < 3) {
        labelLines.push(""); length = 0;
      }
      labelLines[labelLines.length-1] += char;
      length += weight;
    }
    labelLines.forEach((line,index) => make("text",{
      x:x+17,y:y+56+index*19,"font-size":14,"font-weight":700,
      fill:"#263f4a"},line,group));
    const example = methodFigureTeachingExample(node);
    const summary = (example?.detail || "").replace(/\s+/g," ");
    const teachingLines = [""];
    let consumed = 0, lineWidth = 0;
    for (const char of Array.from(summary)) {
      const width = /[\x00-\x7f]/.test(char) ? .55 : 1;
      if (lineWidth + width > 18) {
        if (teachingLines.length === 2) break;
        teachingLines.push(""); lineWidth = 0;
      }
      teachingLines[teachingLines.length - 1] += char;
      lineWidth += width;
      consumed++;
    }
    if (consumed < Array.from(summary).length) {
      teachingLines[1] = Array.from(teachingLines[1]).slice(0,-1).join("")+"…";
    }
    make("text",{x:x+17,y:y+119,"font-size":10,"font-weight":700,
      fill:color.ink},"示例 · 假设输入如何变化",group);
    teachingLines.forEach((line,index) => make("text",{
      x:x+17,y:y+137+index*14,"font-size":10,fill:"#52636b"},line,group));
    make("line",{x1:x+16,y1:y+170,x2:x+214,y2:y+170,
      stroke:"#ebeff1"},null,group);
    make("text",{x:x+17,y:y+185,"font-size":10,fill:"#657d86"},
      `PDF p.${node.page_no}  ·  ${node.formulas.join("、") || "公式未绑定"}`,group);
    make("title",{},`${node.label}；${node.quote || "仅 PDF 页级定位"}；箭头未经核验`,group);
  }
  return svg;
}
function renderMethodSvg(nodes, edges, offline = false) {
  if (nodes.some(node => node.role)) return renderPaperMethodSvg(nodes, edges);
  // Adapted as an independent local implementation from reviewed diagram
  // skills' principles: layout follows dataflow, distinct source/proposal
  // color encodes provenance, and SVG must survive zoom/export inspection.
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const byId = new Map(nodes.map(node => [node.id,node]));
  const indegree = new Map(nodes.map(node => [node.id, 0]));
  const successors = new Map(nodes.map(node => [node.id, []]));
  edges.forEach(edge => {
    if (byId.has(edge.from) && byId.has(edge.to)) {
      indegree.set(edge.to, indegree.get(edge.to) + 1);
      successors.get(edge.from).push(edge.to);
    }
  });
  const queue = nodes.filter(node => !indegree.get(node.id)).map(node => node.id);
  const layers = new Map(nodes.map(node => [node.id, 0]));
  const visited = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);
    for (const next of successors.get(id)) {
      layers.set(next, Math.max(layers.get(next), layers.get(id) + 1));
      indegree.set(next, indegree.get(next) - 1);
      if (!indegree.get(next)) queue.push(next);
    }
  }
  // Cyclic proposed graphs have no strict dataflow order; preserve supplied
  // order rather than inventing a topological one.
  if (visited.size !== nodes.length)
    nodes.forEach((node, i) => layers.set(node.id, Math.floor(i / 2)));
  const columns = Math.max(...layers.values()) + 1;
  const columnRows = new Map();
  for (const node of nodes) {
    const column = layers.get(node.id);
    columnRows.set(column, [...(columnRows.get(column) || []), node.id]);
  }
  const rows = Math.max(...[...columnRows.values()].map(items => items.length));
  const width = Math.max(660, columns * 226 + 56);
  const height = Math.max(240, rows * 122 + 64);
  svg.setAttribute("xmlns", ns);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", offline ?
    "待验证的科研计划步骤图" : "按原文候选和拟议设计区分的研究方法拓扑");
  const make = (tag, attrs, text, parent = svg) => {
    const item = document.createElementNS(ns, tag);
    for (const [name,value] of Object.entries(attrs))
      item.setAttribute(name, String(value));
    if (text != null) item.textContent = text;
    parent.append(item); return item;
  };
  const defs = make("defs", {});
  const marker = make("marker", {id:"method-arrow",viewBox:"0 0 10 10",
    refX:8,refY:5,markerWidth:7,markerHeight:7,orient:"auto"}, null, defs);
  make("path", {d:"M 0 0 L 10 5 L 0 10 z",fill:"#6d8e7f"},null,marker);
  const positions = new Map();
  for (const [column, ids] of columnRows) {
    ids.forEach((id, row) => {
      positions.set(id,{x:28 + column * 226,
        y:32 + row * 122 + (rows - ids.length) * 61});
    });
  }
  edges.forEach((edge, index) => {
    const from = positions.get(edge.from), to = positions.get(edge.to);
    if (!from || !to) return;
    const goesBack = to.x <= from.x;
    const sx = from.x + 172, sy = from.y + 34;
    const tx = goesBack ? to.x + 86 : to.x - 5;
    const ty = goesBack ? to.y - 5 : to.y + 34;
    const mid = goesBack ? Math.max(12, Math.min(from.y,to.y) - 31 - (index%3)*13)
      : undefined;
    const d = goesBack ?
      `M${sx},${sy} C${sx+40},${mid} ${tx+30},${mid} ${tx},${ty}` :
      `M${sx},${sy} C${sx+22},${sy} ${tx-23},${ty} ${tx},${ty}`;
    const route = make("path",{d,fill:"none",stroke:goesBack?"#c58a42":"#6d8e7f",
      "stroke-width":2,"marker-end":"url(#method-arrow)"});
    make("title",{},`${edge.from} → ${edge.to}：${edge.label}`,route);
  });
  nodes.forEach(node => {
    const {x,y} = positions.get(node.id);
    const origin = node.kind === "source";
    const roleColors = {
      input: {fill:"#e7f1fa", stroke:"#397da4", ink:"#235879"},
      step: {fill:"#e6f4ee", stroke:"#3d9274", ink:"#217555"},
      output: {fill:"#f3ebfa", stroke:"#765ab4", ink:"#5b458d"},
    };
    const role = roleColors[node.role];
    const group = make("g",{"data-method-node": node.id});
    make("rect",{x,y,width:172,height:68,rx:11,
      fill:role?.fill || (origin?"#e6f4ee":"#fff6e9"),
      stroke:role?.stroke || (origin?"#3d9274":"#c99042"),
      "stroke-width":1.6},null,group);
    const raw = node.label.replace(/\s+/g," ").trim();
    const short = raw.length > 18 ? raw.slice(0,17)+"…" : raw;
    make("text",{x:x+12,y:y+27,"font-size":13,"font-weight":700,
      fill:"#234b3f"},short,group);
    make("text",{x:x+12,y:y+51,"font-size":10,
      fill:role?.ink || (origin?"#217555":"#926225")},
      node.role ? `${node.formulas.join("、") || node.source_id} · p.${node.page_no}`
        : origin ? `${node.source_id} · PDF 来源候选` : "拟议方法 · 待验证",group);
    make("title",{},`${node.id}：${raw}；${origin?
      "来源仅可定位原文" : "方案假设，未开展实验"}`,group);
  });
  return svg;
}
$("#diagram-ai-btn").onclick = async () => {
  const ids = [...$("#writing-choices").querySelectorAll("input:checked")]
    .map(item => item.value);
  const idea = $("#idea").value.trim();
  if (!ids.length || ids.length > 8 || idea.length < 5)
    return toast("先输入至少 5 字的 Idea 并勾选 1–8 篇已解析论文");
  if (!window.confirm("AI 方法拓扑会把选中论文的命中原文片段发送给模型，"
    + "发生一次可能计费的请求；生成的节点/箭头仅是草稿。继续吗？")) return;
  const button = $("#diagram-ai-btn"), status = $("#diagram-ai-status");
  button.disabled = true;
  status.replaceChildren(el("p", "hint", "正在提取证据与生成候选拓扑…"));
  try {
    const result = await api("/api/writing/diagram", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({idea, paper_ids: ids, confirm_cost: true}),
    });
    status.replaceChildren(el("p",
      result.diagram ? "capability-note" : "paper-alert",
      `${result.message} · 审计 #${result.audit_id}`),
    el("p", "hint", result.note));
    if (result.usage?.total_tokens) status.append(el("p", "metering",
      `${result.usage.total_tokens} tokens；费用请按服务商账单核对`));
    if (result.diagram?.system_quote_anchors?.length) status.append(
      el("p", "paper-alert",
        `${result.diagram.system_quote_anchors.join("、")} 的模型引文无法在对应原文中逐字找到；`
        + "系统只替换为本地 PDF 抽取的定位锚点，不表示节点或箭头的科研含义得到证明。")
    );
    if (result.diagram) renderProposedTopology(result);
    loadAudit();
  } catch (error) {
    status.replaceChildren(el("p", "paper-alert", error.message));
  } finally { button.disabled = !state.modelConfigured; }
};
$("#graph-btn").onclick = drawGraph;
$("#graph-review").onclick = async () => {
  const box = $("#graph-review-results");
  box.replaceChildren(el("p", "hint", "正在整理本地引文事实…"));
  try {
    const report = await api("/api/graph/review");
    box.replaceChildren(el("p", "hint", report.summary + " " + report.note));
    for (const item of report.statements) {
      const row = el("div", "graph-review-item");
      const source = el("button", "nav-link", item.claim + " ↗");
      source.onclick = () => jumpPaperOrNewWorkspace(item.source_paper_id, item.source_page);
      row.append(source, el("p", "graph-snippet", item.source_excerpt));
      box.append(row);
    }
    if (!report.statements.length)
      box.append(el("p", "hint", "没有可核查的局域引用事实，不能编造综述内容。"));
  } catch (error) { box.replaceChildren(el("p", "hint", error.message)); }
};
$("#frontier-refresh").onclick = async () => {
  const box = $("#frontier-results");
  box.replaceChildren(el("p", "hint", "正在整理本地论文、引用边与未来工作原文…"));
  try {
    const data = await api("/api/frontier");
    box.replaceChildren(el("h3", "", data.summary), el("p", "paper-alert", data.note));
    const timeline = el("details", "compare-panel");
    timeline.append(el("summary", "", `本地时间线（${data.timeline.length} 篇）`));
    data.timeline.forEach(paper => {
      const jump = el("button", "nav-link",
        `${paper.arxiv_first_month || "初投月份未知"} · ${paper.title}`);
      jump.onclick = () => jumpPaperOrNewWorkspace(paper.paper_id);
      timeline.append(jump);
    });
    box.append(timeline);
    const references = el("details", "compare-panel");
    references.append(el("summary", "",
      `有原文来源的引文事实（${data.citation_facts.length} 条）`));
    data.citation_facts.forEach(item => {
      const jump = el("button", "nav-link",
        `${item.claim} · 打开来源 PDF ↗`);
      jump.onclick = () => jumpPaperOrNewWorkspace(item.source_paper_id, item.source_page);
      references.append(jump, el("p", "nav-snippet", item.excerpt));
    });
    box.append(references);
    box.append(el("h3", "", `待进一步检索的未来方向（${data.future_directions.length} 条）`));
    data.future_directions.forEach((item, index) => {
      const entry = el("details", "compare-panel");
      entry.append(el("summary", "",
        `${index + 1}. ${item.origin_title} · 第 ${item.source_page} 页 · ${item.status}`));
      const jump = el("button", "nav-link",
        `原文：${item.signal} · PDF 第 ${item.source_page} 页 ↗`);
      jump.onclick = () => jumpPaperOrNewWorkspace(item.origin_paper_id, item.source_page);
      entry.append(jump, el("p", "future-quote", item.source_excerpt));
      const single = el("button", "btn light", "到当前论文 Future Work 面板查看完整线索");
      single.onclick = async () => {
        if (state.selected && state.selected !== item.origin_paper_id) {
          openPaperWorkspace(item.origin_paper_id, item.source_page);
          return;
        }
        selectPaper(item.origin_paper_id, item.source_page);
        await $("#future-btn").onclick();
        document.querySelector(".horizon-panel")?.scrollIntoView?.({
          behavior:"smooth",block:"start"
        });
      };
      entry.append(single);
      for (const lead of item.later_local_matches) {
        const link = el("button", "nav-link",
          `较晚本地候选（仅共同词）：${lead.title} · 第 ${lead.page_no} 页 ↗`);
        link.onclick = () => jumpPaperOrNewWorkspace(lead.paper_id, lead.page_no);
        entry.append(link);
      }
      const recent = el("button", "btn light",
        "手动查近期 arXiv 主题候选（不判定已解决）");
      const recentResults = el("div");
      recent.onclick = async () => {
        recent.disabled = true;
        recentResults.replaceChildren(el("p","hint","正在核查当前 Future Work 页并请求最近投稿元数据…"));
        try {
          const checked = await api(
            `/api/frontier/${item.origin_paper_id}/recent?page=${item.source_page}`
          );
          recentResults.replaceChildren(el("p","hint",
            `主题词：${checked.topic}；${checked.note}`));
          if (!checked.items.length) recentResults.append(
            el("p","paper-alert","本次最近窗口没有可靠双关键词候选，不代表没有后续论文。"));
          checked.items.forEach(candidate => {
            const a = el("a","nav-link",
              `${candidate.published} · ${candidate.title} · ${candidate.identifier} ↗`);
            a.href = `https://arxiv.org/abs/${encodeURIComponent(candidate.identifier)}`;
            a.target="_blank"; a.rel="noopener noreferrer";
            recentResults.append(a,el("p","hint",
              `共同词：${candidate.shared_terms.join(", ")} · ${candidate.status}`));
          });
        } catch(error) {
          recentResults.replaceChildren(el("p","paper-alert",error.message));
        } finally { recent.disabled = false; }
      };
      entry.append(recent,recentResults);
      box.append(entry);
    });
  } catch (error) {
    box.replaceChildren(el("p", "paper-alert", error.message));
  }
};
$("#frontier-model").onclick = async () => {
  if (!window.confirm("仅将当前已导入论文中最多 8 条可定位的未来工作原文片段发送"
    + "模型，发起一次可能计费的局域短综述请求。引用和数字只能词面检查，"
    + "不能自动判定方向已解决/具有新颖性。继续吗？")) return;
  const button = $("#frontier-model"), box = $("#frontier-model-results");
  button.disabled = true;
  box.replaceChildren(el("p","hint","正在核对本地未来工作来源…"));
  try {
    const data = await api("/api/frontier/review",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({confirm_cost:true}),
    });
    box.replaceChildren(el("p", data.answer ? "capability-note":"paper-alert",
      `${data.answer || data.warning} · 审计 #${data.audit_id}`),
      el("p","hint",data.note));
    if (data.usage?.total_tokens) box.append(el("p","metering",
      `${data.usage.total_tokens} tokens；实际费用以服务商账单为准。`));
    data.sources.forEach((item,index) => {
      const link = el("button","nav-link",
        `[${index+1}] 《${item.title}》PDF 第 ${item.page_no} 页 ↗`);
      link.onclick = () => showEvidence(item);
      box.append(link,el("p","nav-snippet",item.content));
    });
    loadAudit();
  } catch(error) {
    box.replaceChildren(el("p","paper-alert",error.message));
  } finally { button.disabled = !state.modelConfigured; }
};
$("#future-btn").onclick = async () => {
  const selected = state.papers.find(paper => paper.id === state.selected);
  if (!selected || selected.status !== "ready") return toast("请先选择已解析的论文");
  const paperId = selected.id, box = $("#future-results");
  const local = $("#future-local-papers");
  local.replaceChildren(el("p", "hint", "正在汇总本地文献与引文关系…"));
  box.replaceChildren(el("p", "hint", "正在读取 Future Work 原文和本地相关片段…"));
  try {
    const data = await api(`/api/papers/${paperId}/future-work`);
    if (state.selected !== paperId) return;
    local.replaceChildren();
    const choices = data.local_paper_options || [];
    const neighbors = data.citation_neighbors || [];
    const lookup = new Map(choices.map(paper => [paper.paper_id, paper]));
    const relationships = new Map();
    for (const edge of neighbors) {
      const entry = relationships.get(edge.paper_id) || [];
      entry.push(edge);
      relationships.set(edge.paper_id, entry);
    }
    const header = el("div", "future-local-header");
    const selector = el("select");
    selector.setAttribute("aria-label", "选择本地候选论文以打开独立阅读工作区");
    selector.append(new Option("选择本地候选论文…", ""));
    choices.forEach(paper => selector.append(
      new Option(`${paper.title}${relationships.has(paper.paper_id) ? " · 有局域引文边" : ""}`,
        paper.paper_id)));
    const open = el("button", "btn light", "打开候选论文 ↗");
    open.type = "button";
    open.onclick = () => {
      if (selector.value) openPaperWorkspace(selector.value);
      else toast("先从本地论文列表选择一篇");
    };
    header.append(el("strong", "", `本地已导入论文候选（${choices.length} 篇）`),
      selector, open);
    local.append(header, el("p", "hint",
      `当前论文在局域引文图中有 ${neighbors.length} 条直接引用边。该列表是可人工核查的文献入口，不判断方向相似、问题已解决或创新性。`));
    if (neighbors.length) {
      const connected = el("details", "compare-panel");
      connected.append(el("summary", "", `与当前论文相连的局域引文关系（${neighbors.length} 条）`));
      for (const edge of neighbors) {
        const neighbor = lookup.get(edge.paper_id);
        if (!neighbor) continue;
        const link = el("button", "nav-link",
          `${edge.direction} · ${neighbor.title} · 引文证据 p.${edge.source_page} ↗`);
        link.onclick = () => jumpPaperOrNewWorkspace(edge.source_paper_id, edge.source_page);
        connected.append(link);
      }
      local.append(connected);
    }
    box.replaceChildren(el("p", "hint", data.note));
    if (!data.items.length) {
      box.append(el("p", "empty",
        "未在本文索引中命中明确的 Future Work、计划或“Limitations and Outlook”信号；" +
        "这不是研究新颖性判断。下方如有结论/讨论页，请打开原 PDF 人工核对。"));
      (data.review_pages || []).forEach(page => {
        const jump = el("button", "nav-link", `人工核查：结论/讨论附近 · PDF 第 ${page} 页 ↗`);
        jump.onclick = () => selectPaper(paperId, page);
        box.append(jump);
      });
      return;
    }
    data.items.forEach((item, index) => {
      const card = el("div", "future-card");
      const original = el("button", "nav-link",
        `线索 ${index + 1} · ${item.signal.trim().replace(/\s+/g, " ")} · 原文第 ${item.source_page} 页 ↗`);
      original.onclick = () => {
        selectPaper(paperId, item.source_page);
        document.querySelector(".reader").scrollIntoView({ behavior: "smooth" });
      };
      card.append(original, el("p", "future-quote", item.source_excerpt),
        el("p", "hint", item.status));
      const translate = el("button", "btn light", "翻译这条原文为中文（可选）");
      translate.type = "button";
      const translated = el("p", "future-quote");
      translated.hidden = true;
      translate.onclick = async () => {
        if (!state.translationConfigured) {
          translated.hidden = false;
          translated.textContent = "未配置模型：仍可直接查看上方英文原文。";
          return;
        }
        if (!window.confirm(
          `仅将当前第 ${item.source_page} 页的这条原文（约 ${
            item.source_excerpt.length} 字符）发送到已配置翻译服务？`
          + (state.translationMode === "local"
            ? "本机运行不按云调用计费，仍需计算资源。"
            : "外部服务可能计费。")
        )) return;
        translate.disabled = true;
        translated.hidden = false;
        translated.textContent = "正在翻译；英文原文始终保留…";
        try {
          const response = await api("/api/translate", {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
              text: item.source_excerpt, source_language: "en",
              target_language: "zh-CN"
            })
          });
          translated.textContent = `中文译文（模型生成，数字/术语须对照原文；审计 #${
            response.audit_id}）：${response.translation}`;
        } catch (error) {
          translated.textContent = `翻译未完成：${error.message}。上方英文原文仍可核对。`;
        } finally { translate.disabled = false; }
      };
      card.append(translate, translated);
      if (item.related_local_papers.length) {
        card.append(el("strong", "future-related-title",
          `仅关键词检索线索 · 源论文初投月份：${item.origin_arxiv_first_month || "未能从 arXiv ID 确认"} · 不证明研究相关或问题已解决`));
        item.related_local_papers.forEach(related => {
          const relation = {
            later_arxiv_month: "初投月份较晚（不能证明解决）",
            earlier_arxiv_month: "初投月份较早（不能算后续研究）",
            same_arxiv_month_unknown_order: "同月顺序未知",
            unknown: "时间未核实（不能列为后续成果）"
          }[related.time_relation] || "时间未核实";
          const link = el("button", "nav-link",
            `${related.title} · 第 ${related.page_no} 页 · ${relation} · 仅共同词：${related.shared_terms.join(", ")}${relationships.has(related.paper_id) ? " · 局域引文图有直接边" : " · 无直接引文边"}`);
          link.onclick = () => {
            const same = !state.selected || state.selected === related.paper_id;
            jumpPaperOrNewWorkspace(related.paper_id, related.page_no);
            if (same) document.querySelector(".reader").scrollIntoView({ behavior: "smooth" });
          };
          card.append(link, el("p", "nav-snippet", related.excerpt));
        });
      } else {
        card.append(el("p", "hint", "当前本地文献库未检索到相关候选；并非证明其他研究不存在。"));
      }
      box.append(card);
    });
  } catch (error) {
    local.replaceChildren(el("p", "hint", error.message));
    box.replaceChildren(el("p", "hint", error.message));
  }
};
$("#graph-search").oninput = event => {
  state.graphFocus = "";
  state.graphQuery = event.target.value.trim().toLowerCase();
  renderGraph();
};
$("#graph-edge-filter").onchange = event => {
  state.graphEdgeFilter = event.target.value;
  renderGraph();
};
$("#graph-clear").onclick = () => {
  state.graphFocus = "";
  state.graphQuery = "";
  state.graphEdgeFilter = "all";
  $("#graph-search").value = "";
  $("#graph-edge-filter").value = "all";
  graphFuturePapers.clear();
  ++futureSelectionRequest;
  $("#future-extra-results").replaceChildren();
  renderGraph();
};
async function drawGraph() {
  try {
    state.graphData = await api("/api/graph");
    if (state.graphFocus && !state.graphData.nodes.some(n => n.id === state.graphFocus))
      state.graphFocus = "";
    renderGraph();
  } catch (error) { toast(error.message); }
}
function renderGraph() {
  const data = state.graphData, box = $("#graph");
  if (!data) return;
  try {
    for (const id of [...graphFuturePapers])
      if (!data.nodes.some(node => node.id === id)) graphFuturePapers.delete(id);
    renderGraphFutureChoice();
    box.replaceChildren();
    if (data.nodes.length < 2) {
      box.append(el("p", "empty", "至少导入两篇已完成解析的论文。")); return;
    }
    if (!data.edges.length) {
      box.append(el("p", "hint", `${data.nodes.length} 篇不同作品，尚无可核对的局域引用边。仅凭正文提及某论文，不会自动生成引用关系。`));
    }
    const nodeById = new Map(data.nodes.map(node => [node.id, node]));
    const matchIds = new Set(data.nodes.filter(node =>
      state.graphQuery && (
        node.title.toLowerCase().includes(state.graphQuery) ||
        node.filename.toLowerCase().includes(state.graphQuery) ||
        (node.arxiv_id || "").includes(state.graphQuery)
      )).map(node => node.id));
    const selectedEdges = data.edges.filter(edge =>
      state.graphEdgeFilter === "all" || edge.match_type === state.graphEdgeFilter
    );
    const adjacent = new Set();
    if (state.graphFocus) {
      adjacent.add(state.graphFocus);
      selectedEdges.forEach(edge => {
        if (edge.source === state.graphFocus) adjacent.add(edge.target);
        if (edge.target === state.graphFocus) adjacent.add(edge.source);
      });
    }
    const focus = nodeById.get(state.graphFocus);
    $("#graph-selection").textContent = focus
      ? `${focus.title}：在当前边筛选下直接邻居 ${adjacent.size - 1} 篇；橙色外环表示纳入 Future Work 分析，重复点击可取消（当前阅读论文除外）。`
      : state.graphQuery
        ? `搜索「${state.graphQuery}」：匹配 ${matchIds.size} 篇；点击节点查看局部邻居。`
        : `显示 ${data.nodes.length} 篇论文、${selectedEdges.length} 条筛选后的引用边；点击节点可看邻居。`;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 650 200");
    const xy = new Map();
    data.nodes.forEach((node, i) => {
      const angle = 2 * Math.PI * i / data.nodes.length;
      xy.set(node.id, [325 + 240 * Math.cos(angle), 100 + 75 * Math.sin(angle)]);
    });
    for (const edge of selectedEdges) {
      const [x1, y1] = xy.get(edge.source), [x2, y2] = xy.get(edge.target);
      const line = document.createElementNS(ns, "line");
      const relevant = !state.graphFocus ||
        edge.source === state.graphFocus || edge.target === state.graphFocus;
      for (const [key, val] of Object.entries({
        x1, y1, x2, y2,
        stroke: relevant && state.graphFocus ? "#295378" : "#8faabe",
        "stroke-width": relevant && state.graphFocus ? 3.4 : 2,
        opacity: relevant ? 1 : 0.12
      }))
        line.setAttribute(key, String(val));
      const edgeTitle = document.createElementNS(ns, "title");
      edgeTitle.textContent = `${nodeById.get(edge.source)?.title || "论文"} → ${nodeById.get(edge.target)?.title || "论文"}；源论文第 ${edge.page_no} 页`;
      line.append(edgeTitle);
      line.setAttribute("data-edge-source", edge.source);
      line.setAttribute("data-edge-page", edge.page_no);
      line.style.cursor = "pointer";
      line.onclick = () => jumpPaperOrNewWorkspace(edge.source, edge.page_no);
      svg.append(line);
    }
    for (const [i, node] of data.nodes.entries()) {
      const [x, y] = xy.get(node.id);
      const g = document.createElementNS(ns, "g");
      const emphasized = state.graphFocus ? adjacent.has(node.id)
        : !state.graphQuery || matchIds.has(node.id);
      g.setAttribute("opacity", emphasized ? "1" : "0.2");
      g.setAttribute("data-paper-id", node.id);
      const r =
        8 + Math.min(7, node.in_degree * 2) +
        (state.graphFocus === node.id || matchIds.has(node.id) ? 4 : 0);
      const role = node.role || "孤立节点";
      const shape = document.createElementNS(ns, role === "基石论文"
        ? "polygon" : role === "局部枢纽" ? "rect" : "circle");
      if (role === "基石论文")
        shape.setAttribute("points", `${x},${y-r} ${x+r},${y} ${x},${y+r} ${x-r},${y}`);
      else if (role === "局部枢纽") {
        shape.setAttribute("x", x-r); shape.setAttribute("y", y-r*.75);
        shape.setAttribute("width", r*2); shape.setAttribute("height", r*1.5);
        shape.setAttribute("rx", 5);
      } else {
        shape.setAttribute("cx", x); shape.setAttribute("cy", y);
        shape.setAttribute("r", r);
      }
      shape.setAttribute("fill", "#f7f8f9");
      shape.setAttribute("stroke", {
        "基石论文":"#295378", "局部枢纽":"#4d7ea9",
        "边缘衍生论文":"#718da3", "孤立节点":"#9dabb7",
      }[role] || "#718da3");
      shape.setAttribute("stroke-width", role === "孤立节点" ? "1.6" : "2.5");
      if (role === "孤立节点") shape.setAttribute("stroke-dasharray", "3 3");
      g.append(shape);
      if (graphFuturePapers.has(node.id) || state.selected === node.id) {
        const ring = document.createElementNS(ns, "circle");
        ring.setAttribute("cx", x); ring.setAttribute("cy", y);
        ring.setAttribute("r", r+4);
        ring.setAttribute("fill", "none");
        ring.setAttribute("stroke", state.selected === node.id ? "#276254" : "#b78456");
        ring.setAttribute("stroke-width", "2.3");
        g.append(ring);
      }
      const title = document.createElementNS(ns, "title");
      title.textContent = `${node.title} · ${role}（当前本地引文结构） · 入度 ${node.in_degree} · PageRank ${node.pagerank.toFixed(4)}`;
      g.append(title); g.style.cursor = "pointer";
      g.onclick = () => {
        toggleGraphFuturePaper(node.id);
      };
      if (data.nodes.length < 12 || i < 5) {
        const text = document.createElementNS(ns, "text");
        text.setAttribute("x", x + 13); text.setAttribute("y", y + 4);
        text.setAttribute("font-size", "10"); text.setAttribute("fill", "#334f68");
        text.textContent = node.title.slice(0, 18) + (node.title.length > 18 ? "…" : "");
        g.append(text);
      }
      svg.append(g);
    }
    box.append(svg, el("p", "hint", `${data.nodes.length} 篇不同论文，${selectedEdges.length}/${data.edges.length} 条筛选引用边。${data.collapsed_versions ? "已合并重复 arXiv 版本。" : ""}${data.note}`));
    $("#graph-expand").disabled = false;
    if (selectedEdges.length) {
      const ranking = el("div", "graph-ranking");
      ranking.append(el("strong", "", "局域排名 · PageRank / 入度（非全领域影响力）"));
      data.nodes.slice(0, 5).forEach((node, i) => {
        const line = el("button", "graph-row", `${i + 1}. ${node.title} · ${node.pagerank.toFixed(4)} / ${node.in_degree}`);
        line.onclick = () => {
          toggleGraphFuturePaper(node.id);
        };
        ranking.append(line);
      });
      box.append(ranking);
      const evidenceList = el("div", "graph-evidence");
      evidenceList.append(el("strong", "", "引用边 · 点击核对原文"));
      selectedEdges.filter(edge => !state.graphFocus ||
        edge.source === state.graphFocus || edge.target === state.graphFocus
      ).forEach(edge => {
        const citing = nodeById.get(edge.source);
        const cited = nodeById.get(edge.target);
        const button = el("button", "graph-row", `${citing?.title || "未知"} → ${cited?.title || "未知"} · 第 ${edge.page_no} 页 · ${edge.match_type === "arxiv_id" ? "arXiv ID" : "完整题名"}`);
        button.onclick = () => {
          const same = !state.selected || state.selected === edge.source;
          jumpPaperOrNewWorkspace(edge.source, edge.page_no);
          if (same) document.querySelector(".reader").scrollIntoView({ behavior: "smooth", block: "start" });
        };
        evidenceList.append(button, el("p", "graph-snippet", edge.excerpt));
      });
      box.append(evidenceList);
    }
  } catch (error) { toast(error.message); }
}
function parseCsv(text) {
  // 支持引号转义和字段中的逗号/换行；不使用 eval 或第三方依赖。
  const rows = []; let row = [], cell = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); if (row.some(x => x.trim())) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("CSV 引号未闭合");
  row.push(cell); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
const MAX_CSV_BYTES = 256 * 1024 * 1024;
const MAX_CSV_RECORDS = 2000000;
function groupedCsvRows(column, counts) {
  const ranked = [...counts].sort((a, b) =>
    b[1] - a[1] || a[0].localeCompare(b[0]));
  const displayed = ranked.slice(0, 12);
  const remaining = ranked.slice(12).reduce((total, item) => total + item[1], 0);
  if (remaining) displayed.push(["其余类别（合并）", remaining]);
  return [[column, "样本数"], ...displayed.map(([label, count]) =>
    [label, String(count)])];
}
function csvPriority(index) {
  // Deterministic bounded priority sample; no claim of statistical inference.
  let x = (index + 1) >>> 0;
  x = Math.imul(x ^ x >>> 16, 0x7feb352d);
  x = Math.imul(x ^ x >>> 15, 0x846ca68b);
  return (x ^ x >>> 16) >>> 0;
}
async function sampleCsvFile(file, sampleSize = 20) {
  if (file.size > MAX_CSV_BYTES) throw new Error("CSV 文件最多 256 MB；更大的原始数据请先聚合后绘图");
  if (!Number.isInteger(sampleSize) || sampleSize < 2 || sampleSize > 200)
    throw new Error("CSV 抽样数须为 2–200");
  let header = null, total = 0, valid = 0, discarded = 0;
  let groupColumns = [], groups = {}, grouped = false;
  let multilabel = false, labelColumns = [], labelCounts = new Map(), ignored = 0;
  const sample = [], maxima = [], minima = [];
  let first = null, last = null;
  let quoted = false, pendingQuote = false, pendingCR = false, cell = "", row = [];
  const addCell = () => {
    if (row.length >= 512) throw new Error("CSV 超过 512 列，请先选择用于绘图的列");
    row.push(cell); cell = "";
  };
  const addRow = () => {
    addCell();
    if (!row.some(value => value.trim())) { row = []; return; }
    if (!header) {
      header = row.map(value => value.trim().replace(/^\uFEFF/, ""));
      if (header.length < 2) throw new Error("CSV 至少需要类别列和一个数值列");
      const imageIdAt = header.findIndex(name => /^image[_\s-]?id$/i.test(name));
      multilabel = (imageIdAt === 0 ||
        (imageIdAt === 1 && (!header[0] || /^(?:unnamed(?::\s*\d+)?|index)$/i.test(header[0]))))
        && header.length - imageIdAt >= 5;
      if (multilabel) {
        labelColumns = header.map((name, index) => ({name, index}))
          .filter(item => item.index > imageIdAt && item.name);
        labelCounts = new Map(labelColumns.map(item => [item.name, 0]));
      }
      groupColumns = header.map((name, index) => ({name, index}))
        .filter(item => item.index > 0 &&
          /(?:label|category|class|group|partition|scale|type)$/i.test(item.name))
        .slice(0, 8);
      grouped = /^(?:md5hash|sha256|.*(?:_id|_hash|_url|_path)|image|filename|url|id)$/i.test(header[0])
        && groupColumns.length > 0;
      if (grouped)
        groups = Object.fromEntries(groupColumns.map(item => [item.name, new Map()]));
      row = []; return;
    }
    total++;
    if (total > MAX_CSV_RECORDS) throw new Error("CSV 超过 200 万条记录；请先按实验指标聚合");
    if (multilabel) {
      if (labelColumns.some(({index}) =>
        row[index]?.trim() !== "0" && row[index]?.trim() !== "1")) {
        discarded++; row = []; return;
      }
      const ignore = labelColumns.find(({name}) =>
        /^do not consider this image$/i.test(name));
      if (ignore && row[ignore.index].trim() === "1") {
        ignored++; row = []; return;
      }
      valid++;
      for (const column of labelColumns) {
        if (column !== ignore && row[column.index].trim() === "1")
          labelCounts.set(column.name, labelCounts.get(column.name) + 1);
      }
      row = []; return;
    }
    if (grouped) {
      valid++;
      for (const column of groupColumns) {
        const label = (row[column.index] || "未标注").trim().slice(0, 100) || "未标注";
        const mapping = groups[column.name];
        const name = mapping.has(label) || mapping.size < 79 ? label : "其他类别（合并）";
        mapping.set(name, (mapping.get(name) || 0) + 1);
      }
      row = []; return;
    }
    const values = header.slice(1, 5).map((_, i) => Number(row[i + 1]));
    if (!row[0]?.trim() || values.some((v, i) =>
      !row[i + 1]?.trim() || !Number.isFinite(v))) { discarded++; row = []; return; }
    valid++;
    values.forEach((value, i) => {
      maxima[i] = Math.max(maxima[i] ?? -Infinity, value);
      minima[i] = Math.min(minima[i] ?? Infinity, value);
    });
    if (!first) first = values;
    last = values;
    const item = {index: total, priority: csvPriority(total),
      row: [row[0].slice(0, 160), ...values.map(String)]};
    if (sample.length < sampleSize) sample.push(item);
    else {
      let worst = 0;
      for (let i = 1; i < sample.length; i++)
        if (sample[i].priority > sample[worst].priority) worst = i;
      if (item.priority < sample[worst].priority) sample[worst] = item;
    }
    row = [];
  };
  const take = text => {
    for (const char of text) {
      if (pendingQuote) {
        pendingQuote = false;
        if (char === '"') { cell += '"'; continue; }
        quoted = false;
      }
      if (pendingCR) { pendingCR = false; if (char === "\n") continue; }
      if (quoted) {
        if (char === '"') pendingQuote = true;
        else cell += char;
      } else if (char === '"' && !cell.length) quoted = true;
      else if (char === '"') throw new Error("CSV 引号只允许出现在字段首位");
      else if (char === ",") addCell();
      else if (char === "\r" || char === "\n") {
        addRow();
        if (char === "\r") pendingCR = true;
      } else cell += char;
      if (cell.length > 100000) throw new Error("CSV 单字段超过 10 万字符，请先聚合");
    }
  };
  if (typeof file.stream === "function") {
    const reader = file.stream().getReader(), decoder = new TextDecoder("utf-8");
    try {
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        take(decoder.decode(value, {stream: true}));
      }
      take(decoder.decode());
    } finally { reader.releaseLock(); }
  } else take(await file.text()); // Small-file fallback for older browsers.
  if (pendingQuote) { pendingQuote = false; quoted = false; }
  if (quoted) throw new Error("CSV 引号未闭合");
  if (cell || row.length) addRow();
  if (!header || (multilabel ? valid < 1 : valid < 2)) throw new Error(
    grouped ? "分组统计至少需要两行数据" :
      `这份 CSV 的前五列中没有至少两行“类别名 + 数值”。`
      + `例如 category,accuracy / A,0.9 / B,0.8。`
      + `当前列：${(header || []).slice(0, 5).join("、") || "未识别"}。`
      + "如是图像/标签元数据，请选择类别列进行频数统计，而不是把文件名或标签当准确率。"
  );
  if (multilabel) {
    const labels = [...labelCounts].filter(([name]) =>
      !/^do not consider this image$/i.test(name));
    return {
      rows: groupedCsvRows("图像特征标签", labels), groups: null,
      summary: {total, valid, discarded, ignored,
        mode: "multilabel_count", column: "图像特征标签",
        label_count: labels.length, sampled: 0,
        algorithm: "逐行统计多标签为 1 的图像数量；同一图像可计入多个类别"},
    };
  }
  if (grouped) {
    const pick = groupColumns.find(column => /^fitzpatrick_scale$/i.test(column.name))
      || groupColumns[0];
    return {rows: groupedCsvRows(pick.name, groups[pick.name]), groups: {
      columns: groupColumns.map(column => column.name),
      counts: Object.fromEntries(groupColumns.map(column => [
        column.name, [...groups[column.name].entries()]
      ])),
    }, summary: {total, valid, discarded, sampled: 0,
      mode: "category_count", column: pick.name,
      algorithm: "逐行全量类别频数统计，非模型结果"}};
  }
  const ordered = sample.sort((a, b) => a.index - b.index).map(item => item.row);
  return {rows: [header.slice(0, 5), ...ordered], groups: null,
    summary: {total, valid, discarded, sampled: ordered.length, maxima,
      minima, first, last, algorithm: "确定性哈希优先级抽样；全量逐行统计"}};
}
$("#csv").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const result = await sampleCsvFile(file);
    state.csvRows = result.rows;
    state.csvSummary = result.summary;
    state.csvGroups = result.groups;
  const select = $("#csv-group"), chooser = $("#csv-group-control");
    chooser.hidden = !result.groups;
    select.replaceChildren();
    if (result.groups) {
      for (const column of result.groups.columns) select.append(new Option(column, column));
      select.value = result.summary.column;
      $("#chart-type").value = "bar";
    }
    drawChart();
  } catch (error) { toast(error.message); }
};
$("#csv-group").onchange = () => {
  if (!state.csvGroups || !state.csvSummary) return;
  const column = $("#csv-group").value;
  if (!state.csvGroups.columns.includes(column)) return;
  state.csvRows = groupedCsvRows(column, state.csvGroups.counts[column]);
  state.csvSummary.column = column;
  drawChart();
};
$("#chart-type").onchange = drawChart;
function closeChartWindow() {
  $("#chart-window").hidden = true;
  $("#page-layout").inert = false;
  $("#chart-open").focus();
}
$("#chart-open").onclick = () => {
  const svg = $("#chart svg");
  if (!svg) return toast("请先上传并生成图表");
  const copy = svg.cloneNode(true);
  const width = Number(svg.getAttribute("viewBox")?.split(/\s+/)[2]) || 900;
  copy.style.width = `${Math.max(700, width)}px`;
  copy.style.maxWidth = "none";
  copy.style.height = "auto";
  $("#chart-window-preview").replaceChildren(copy);
  $("#chart-window-caption").textContent = $("#caption").textContent;
  $("#chart-window").hidden = false;
  $("#page-layout").inert = true;
  $("#chart-close").focus();
};
$("#chart-close").onclick = closeChartWindow;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#chart-window").hidden) closeChartWindow();
});
$("#export-chart").onclick = () => {
  const svg = $("#chart svg");
  if (!svg) return;
  const data = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([data], {type: "image/svg+xml;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url; link.download = "sourcelab_figure.svg"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
};
function drawChart() {
  const rows = state.csvRows;
  if (!rows) return;
  const box = $("#chart");
  if (rows.length < 3 || rows[0].length < 2) return toast("CSV 至少需要表头及两行、两列数据");
  const headers = rows[0].slice(1, 5);
  const full = state.csvSummary;
  const multilabel = full?.mode === "multilabel_count";
  const datasetGroups = multilabel || full?.mode === "category_count";
  const validRows = rows.slice(1).filter(row =>
    row[0]?.trim() && headers.every((_, i) =>
      row[i + 1]?.trim() && Number.isFinite(Number(row[i + 1]))));
  const points = (datasetGroups ? validRows : validRows.slice(0, 20)).map(row => ({
      label: row[0], values: headers.map((_, i) => Number(row[i + 1]))
    }));
  if (points.length < (datasetGroups ? 1 : 2))
    return toast(datasetGroups ? "没有可展示的类别频数" :
      "需至少两条类别+数值完整记录；图像/标签 CSV 请使用类别频数统计");
  const chartKind = $("#chart-type").value;
  if ((chartKind === "radar" || chartKind === "radar3d") && (
    points.length < 3 || points.length > 10 || valuesOutsideUnitRange(points)
  )) return toast("雷达图只适合 3–10 个维度，且数值须预先归一化到 0–1；频数请改用柱状图");
  const values = points.flatMap(x => x.values);
  const high = Math.max(0, ...values), low = Math.min(0, ...values);
  const min = low === high ? low - 1 : low, max = low === high ? high + 1 : high;
  const colors = ["#23876d", "#d08b3e", "#4675b5", "#a05591"];
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
  svg.setAttribute("xmlns", ns);
  const plotWidth = Math.max(660, points.length * 100 + 135);
  svg.setAttribute("viewBox",
    chartKind === "radar" ? "0 0 600 280"
      : chartKind === "radar3d" ? "0 0 600 325" : `0 0 ${plotWidth} 340`);
  svg.style.width = chartKind === "radar" || chartKind === "radar3d"
    ? "600px" : `${plotWidth}px`;
  svg.style.height = chartKind === "radar3d" ? "325px" :
    chartKind === "radar" ? "280px" : "340px";
  const mk = (tag, attrs) => {
    const n = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, String(value));
    svg.append(n); return n;
  };
  if (chartKind === "radar") {
    const cx = 300, cy = 134, radius = 94;
    const spot = (i, value) => {
      const angle = -Math.PI / 2 + 2 * Math.PI * i / points.length;
      return [cx + Math.cos(angle) * radius * value,
        cy + Math.sin(angle) * radius * value];
    };
    for (const level of [.25,.5,.75,1]) {
      mk("polygon", {
        points: points.map((_,i) => spot(i,level).join(",")).join(" "),
        fill:"none",stroke:"#ccdcd3","stroke-width":1
      });
    }
    points.forEach((point,i) => {
      const [x,y] = spot(i,1);
      mk("line",{x1:cx,y1:cy,x2:x,y2:y,stroke:"#d3e4d8"});
      const [lx,ly] = spot(i,1.16);
      mk("text",{x:lx,y:ly,"text-anchor":"middle","font-size":10,fill:"#3c6151"})
        .textContent = point.label.slice(0,8);
    });
    headers.forEach((header,series) => {
      mk("polygon", {
        points:points.map((point,i) => spot(i,point.values[series]).join(",")).join(" "),
        fill:colors[series], "fill-opacity":.13,
        stroke:colors[series],"stroke-width":2
      });
    });
  } else if (chartKind === "radar3d") {
    // Data geometry: x,y = radial value on each category axis.
    // z = *categorical series index*, not a third measured outcome.
    // Isometric projection is deterministic so exported SVG is reproducible.
    const centerX = 260, baseY = 225, radius = 88, layerStep = 36;
    const project = (i, value, layer) => {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / points.length;
      const dx = Math.cos(angle) * radius * value;
      const dy = Math.sin(angle) * radius * value;
      return [
        centerX + dx + layer * 14,
        baseY + dy * .68 - layer * layerStep - dx * .20
      ];
    };
    headers.forEach((header, series) => {
      const outer = points.map((_,i) => project(i,1,series));
      mk("polygon", {
        points:outer.map(pair => pair.join(",")).join(" "),
        fill:"none",stroke:"#cbded1","stroke-width":1
      });
      const origin = [centerX + series * 14, baseY - series * layerStep];
      outer.forEach(([x,y]) => mk("line", {
        x1:origin[0],y1:origin[1],x2:x,y2:y,stroke:"#e0ebe2"
      }));
      mk("polygon", {
        points:points.map((point,i) =>
          project(i,point.values[series],series).join(",")).join(" "),
        fill:colors[series],"fill-opacity":.19,stroke:colors[series],
        "stroke-width":2
      });
      if (series > 0) {
        const previous = [centerX + (series-1)*14,
          baseY - (series-1)*layerStep];
        mk("line", {
          x1:previous[0],y1:previous[1],x2:origin[0],y2:origin[1],
          stroke:"#8ba999","stroke-dasharray":"4,3"
        });
      }
      const plane = mk("text", {
        x:415,y:48 + series*17,"font-size":10,fill:colors[series]
      });
      plane.textContent = `z=${series+1}: ${header.slice(0,18)}（系列层）`;
    });
    points.forEach((point,i) => {
      const [x,y] = project(i,1,0);
      const label = mk("text", {
        x:x+(x>=centerX?12:-12),y:y+(y>=baseY?14:-9),
        "text-anchor":x>=centerX?"start":"end",
        "font-size":10,fill:"#33574a"
      });
      label.textContent = point.label.slice(0,8);
    });
  } else {
    const left = 90, right = plotWidth - 30, top = 34, bottom = 198;
    const lower = Math.min(0, low), upper = Math.max(0, high);
    const y = value => bottom - (value - lower) * (bottom - top) /
      (upper === lower ? 1 : upper - lower);
    const x = i => left + (i + 0.5) * (right - left) / points.length;
    const tick = value => Number.isInteger(value) ? String(value) :
      Number(value.toPrecision(3)).toString();
    for (let step = 0; step <= 4; step++) {
      const value = lower + step * (upper - lower) / 4;
      const yy = y(value);
      mk("line", {x1: left, x2: right, y1: yy, y2: yy,
        stroke: step === 0 ? "#aebeb6" : "#e3ede6", "stroke-width": 1});
      mk("text", {x: left - 9, y: yy + 4, "text-anchor": "end",
        "font-size": 11, fill: "#36554a"}).textContent = tick(value);
    }
    mk("line", {x1: left, y1: top, x2: left, y2: bottom,
      stroke: "#879f92", "stroke-width": 1.4});
    mk("line", {x1: left, y1: y(0), x2: right, y2: y(0),
      stroke: "#719481", "stroke-width": 1.4});
    mk("text", {x: left, y: 23, "font-size": 12, fill: "#345a4b"})
      .textContent = datasetGroups ? "样本数" : headers.join(" / ").slice(0, 54);
    points.forEach((point, i) => {
      const xx = x(i);
      const t = mk("text", {x: xx, y: 221, "text-anchor": "end",
        transform: `rotate(-46 ${xx} 221)`, "font-size": 11, fill: "#36584b"});
      t.textContent = point.label.length > 17
        ? point.label.slice(0, 16) + "…" : point.label;
      const tooltip = document.createElementNS(ns, "title");
      tooltip.textContent = point.label;
      t.append(tooltip);
    });
    mk("text", {x: (left + right) / 2, y: 298, "text-anchor": "middle",
      "font-size": 12, fill: "#345a4b"}).textContent = rows[0][0] || "类别";
    headers.forEach((header, series) => {
      if ($("#chart-type").value === "bar") {
        points.forEach((point, i) => {
          const w = Math.max(3, (right - left) / points.length * .68 / headers.length);
          const top = Math.min(y(point.values[series]), y(0));
          mk("rect", { x: x(i) - w * headers.length / 2 + w * series, y: top,
            width: w - 1, height: Math.max(1, Math.abs(y(0) - y(point.values[series]))),
            fill: colors[series], rx: 2 });
        });
      } else {
        const path = points.map((point, i) =>
          `${i ? "L" : "M"}${x(i)},${y(point.values[series])}`).join(" ");
        mk("path", { d:path, fill:"none", stroke:colors[series], "stroke-width":2.5 });
        points.forEach((point, i) => mk("circle", {
          cx:x(i), cy:y(point.values[series]), r:3.2, fill:colors[series]
        }));
      }
    });
  }
  headers.forEach((header, series) => {
    const legendX = 75 + series * 150;
    const legendY = chartKind === "radar" ? 255
      : chartKind === "radar3d" ? 300 : 320;
    mk("rect", {x:legendX,y:legendY,width:10,height:9,fill:colors[series]});
    mk("text", {x:legendX+14,y:legendY+9,"font-size":10,fill:"#52655b"}, header.slice(0,16))
      .textContent = header.slice(0,16);
  });
  box.replaceChildren(svg);
  $("#chart-open").disabled = false;
  $("#export-chart").disabled = false;
  const summaries = headers.map((header, index) => {
    if (datasetGroups) return `展示类别的最高频数 ${Math.max(...points.map(p => p.values[index]))}`;
    if (full) return `${header} 全量最大值 ${full.maxima[index]}`;
    const best = points.reduce((a, b) =>
      a.values[index] >= b.values[index] ? a : b);
    return `${header} 的最大值 ${best.values[index]}（${best.label}）`;
  });
  const radar = chartKind === "radar" || chartKind === "radar3d";
  const trend = chartKind === "line"
    ? `首末行变化：${headers.map((name,i) => {
      const delta = full
        ? full.last[i] - full.first[i]
        : points.at(-1).values[i] - points[0].values[i];
      return `${name} ${delta > 0 ? "增加" : delta < 0 ? "减少" : "不变"} ${Math.abs(delta).toFixed(4)}`;
    }).join("；")}。` : "";
  $("#caption").textContent =
    `Figure. ${chartKind === "radar3d"
      ? "三维分层雷达等轴投影（z仅表示数据系列层级，不是额外测量维度；数值均已在0–1）"
      : radar ? "二维雷达图（各维度原始数值均在 0–1）" : "数值图"}：`
    + `${rows[0][0] || "类别"}与 ${headers.join("、")}（${
      multilabel ? `原表 ${full.total} 行、有效 ${full.valid} 张图像；忽略“Do not consider this image”标记 ${full.ignored} 行，丢弃无效 ${full.discarded} 行；${full.label_count} 种标签中显示前列高频标签和合并的其他标签；一张图像可同时有多个标签（不是模型准确率）` :
      datasetGroups ? `全量 ${full.total} 行按「${full.column}」分组；图示 ${points.length} 个类别的频数（不是论文模型准确率）` :
      full ? `全量 ${full.valid}/${full.total} 条有效；图示确定性抽样 ${points.length} 条` :
      `${points.length} 条完整记录`}；${summaries.join("；")}）。`
    + `${trend}${full?.discarded ? `跳过 ${full.discarded} 条缺失或非数值行。` :
      !full && rows.length - 1 - points.length ?
        `跳过 ${rows.length - 1 - points.length} 条缺失或非数值行。` : ""}`
    + (datasetGroups && !multilabel ?
      "类别值按 CSV 原样保留；-1 等编码的含义须查数据集说明，不自动当成有效肤色类别。"
      : "")
    + "此图仅描述数据，不作因果推断。";
  const table = el("table", "data-preview");
  const head = el("tr");
  [rows[0][0], ...headers].forEach(label => head.append(el("th", "", label)));
  table.append(head);
  points.forEach(point => {
    const tr = el("tr");
    [point.label, ...point.values].forEach(cell => tr.append(el("td", "", cell)));
    table.append(tr);
  });
  $("#data-table").replaceChildren(table);
}
function valuesOutsideUnitRange(points) {
  return points.some(point => point.values.some(value => value < 0 || value > 1));
}
async function startup() {
  try {
    const health = await api("/api/health");
    state.modelConfigured = health.model_configured;
    state.translationConfigured = Boolean(health.translation_configured);
    state.translationMode = health.translation_mode || "unconfigured";
    $("#inline-translation-status").textContent = !state.translationConfigured
      ? "尚未配置翻译模型；PDF 原文可正常阅读，不会伪造译文。"
      : state.translationMode === "local"
        ? "翻译已配置本机模型；实际连接与译文正确性仍须核验。"
        : "翻译已配置外部模型服务（若接入 DeepSeek 即直接使用 DeepSeek）；仅在明确确认后发送原文并可能产生费用。";
    $("#health").textContent = health.model_configured
      ? "● 已填写模型配置（鉴权待验证）" : "● 离线证据模式";
    $("#translation-mode").textContent = state.translationMode === "local"
      ? "翻译：已配置本机模型（实际连接待验证；可离线运行，首次需安装模型）"
      : state.translationConfigured
        ? "翻译：已配置模型服务（可能连接外部 API，实际鉴权待验证）"
        : "翻译：未配置；原文检索不受影响，可单独配置本机模型";
    $("#ask-mode").textContent = health.model_configured
      ? "已填写模型接口，但不保证密钥有效。检索原文后尝试生成带引用草稿；鉴权 401 或校验失败则退回原文证据。"
      : "未连接大模型：只检索并展示带 PDF 页码的原文证据，不自动生成科研结论。请先选论文并使用原文术语提问。";
    $("#writing-mode").textContent =
      health.model_configured
        ? "基础框架由本地证据生成；可自愿勾选模型背景草稿。发送命中的原文至所配模型；草稿只通过引用/数字规则，须人工核验。"
        : "未连接大模型：当前只能生成基于本地证据的框架模板；勾选论文并输入研究想法。";
    $("#writing-use-model").disabled = !health.model_configured;
    $("#frontier-model").disabled = !health.model_configured;
    $("#writing-plan-ai").disabled = !health.model_configured;
    $("#diagram-ai-btn").disabled = !health.model_configured;
    const samples = await api("/api/samples");
    for (const name of samples.files) $("#sample").append(new Option(name, name));
    await refresh();
    const params = new URLSearchParams(window.location?.search || "");
    const openedPaper = params.get("paper") || "";
    if (/^[0-9a-f]{14}$/.test(openedPaper)) {
      const paper = state.papers.find(item => item.id === openedPaper && item.status === "ready");
      if (paper) {
        const rawPage = Number(params.get("page"));
        const page = Number.isInteger(rawPage) && rawPage >= 1
          ? Math.min(rawPage, paper.pages || 1) : 1;
        selectPaper(openedPaper, page);
        const question = params.get("question") || "";
        if (question && question.length <= 300) $("#question").value = question;
        const rawChunk = params.get("chunk") || "";
        if (/^[1-9][0-9]{0,11}$/.test(rawChunk)) {
          // The reader checks this ID belongs to this paper and page. Do not
          // launch paid Q&A or translation just because a link was opened.
          await showEvidence({
            paper_id: openedPaper, page_no: page, chunk_id: Number(rawChunk)
          });
        }
      } else toast("目标论文未解析完成或已被移除；请从左侧文献库重新选择");
    }
    if (!openedPaper) await restoreReviewSession();
    await restoreWritingThread();
    restoreRecentResults();
    await loadSubscriptions();
    setInterval(async () => {
      if (state.papers.some(p => p.status === "processing")) {
        try { await refresh(); } catch { /* 网络暂断，下次再试 */ }
      }
    }, 1800);
    setInterval(() => {
      if (state.selected && state.translationJobId) {
        loadTranslationJobs(state.selected);
      }
      if (state.selected && inlineReader.active && !$("#inline-reader").hidden)
        refreshInlineTranslatedNotes(state.selected, state.currentPage || 1);
    }, 4000);
  } catch (error) { $("#health").textContent = "○ 服务不可用"; toast(error.message); }
}
startup();

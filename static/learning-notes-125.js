/* Per-paper structured reflection, stored only in this browser. */
(() => {
  "use strict";
  const STORAGE = "sourcelab-learn-125-v1";
  const $ = (selector) => document.querySelector(selector);
  const form = $("#learning-125");
  if (!form) return;
  const status = $("#learning-125-status");
  const fields = ["one-idea", "chart-one", "chart-two", "sentences"];
  let currentPaper = "";
  const selectedPaper = () => {
    try {
      const selected = state.papers.find((paper) => paper.id === state.selected);
      return selected?.status === "ready" && /^[a-f0-9]{14}$/.test(selected.id) ? selected : null;
    } catch { return null; }
  };
  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE) || "{}");
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch { return {}; }
  }
  function update() {
    const paper = selectedPaper();
    if (!paper) {
      form.hidden = true;
      currentPaper = "";
      return;
    }
    form.hidden = false;
    if (paper.id === currentPaper) return;
    currentPaper = paper.id;
    $("#learning-125-paper").textContent = paper.title || paper.filename;
    const saved = load()[paper.id] || {};
    fields.forEach((field) => { $(`#${field}`).value = saved[field] || ""; });
    status.textContent = saved.updated ? `上次修改：${saved.updated}` : "本篇尚无笔记。";
  }
  $("#learning-125-save").addEventListener("click", () => {
    const paper = selectedPaper();
    if (!paper) { status.textContent = "请先选择已解析的论文。"; return; }
    const entries = Object.fromEntries(fields.map((field) =>
      [field, $(`#${field}`).value.trim().slice(0, 800)]));
    if (!Object.values(entries).some(Boolean)) {
      status.textContent = "至少填写一项自己的阅读思考，再保存。";
      return;
    }
    const all = load();
    all[paper.id] = {
      title: (paper.title || paper.filename || "").slice(0, 200),
      ...entries,
      updated: new Date().toLocaleString("zh-CN"),
      notice: "本人学习笔记，不是系统核实的论文结论；原文、页码和图表仍需核对。",
    };
    try {
      localStorage.setItem(STORAGE, JSON.stringify(all));
      status.textContent = `已保存在当前浏览器，仅关联《${all[paper.id].title}》。`;
    } catch {
      status.textContent = "无法保存：浏览器空间不足或禁用了本地存储。";
    }
  });
  $("#learning-125-open").addEventListener("click", () => {
    const paper = selectedPaper();
    if (!paper) return;
    window.open(`/api/papers/${paper.id}/file`, "_blank", "noopener,noreferrer");
  });
  const observer = new MutationObserver(update);
  observer.observe($("#papers"), { childList: true, subtree: true,
    attributes: true, attributeFilter: ["class"] });
  update();
})();

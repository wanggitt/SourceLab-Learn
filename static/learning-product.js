/* Product layer: browser-only learner profile, server-generated reading path. */
(() => {
  "use strict";
  const $ = (selector) => document.querySelector(selector);
  const KEY = "sourcelab-learner-profile-v1";
  const fields = { field: "#profile-field", topic: "#profile-topic",
    objective: "#profile-objective", purpose: "#profile-purpose", level: "#profile-level" };
  const node = (tag, className, value) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  };
  const profile = () => Object.fromEntries(
    Object.entries(fields).map(([key, selector]) => [key, $(selector)?.value?.trim() || ""])
  );
  const normalize = (value) => typeof value === "string" ? value.trim() : "";
  function restore() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || "{}");
      Object.entries(fields).forEach(([field, selector]) => {
        if (typeof data[field] === "string" && $(selector)) $(selector).value = data[field];
      });
    } catch { /* Missing or malformed old profile is safe to ignore. */ }
  }
  function saveProfile() {
    try { localStorage.setItem(KEY, JSON.stringify(profile())); } catch {
      $("#product-status").textContent = "浏览器无法保存画像；本次输入仍可用于生成路线。";
    }
  }
  const links = (container, entries) => {
    container.replaceChildren();
    entries.forEach((entry) => {
      const a = node("a", "product-resource", entry.label);
      a.href = entry.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      container.append(a);
    });
  };
  function discoveryLinks(profileValue, query) {
    const q = encodeURIComponent(query || profileValue.topic || "");
    return [
      { label: "arXiv · 预印本", url: `https://arxiv.org/search/?query=${q}&searchtype=all` },
      { label: "DBLP · 计算机文献元数据", url: `https://dblp.org/search?q=${q}` },
      { label: "Google Scholar · 手动检索", url: `https://scholar.google.com/scholar?q=${q}` },
      { label: "Crossref · DOI 查询", url: `https://search.crossref.org/?q=${q}` },
    ];
  }
  function makeList(parent, label, items) {
    parent.append(node("h4", "", label));
    const list = node("ol", "product-list");
    (items || []).forEach((item) => list.append(node("li", "", item)));
    parent.append(list);
  }
  function setText(id, value) { $(id).textContent = value; }
  function render(result) {
    const box = $("#product-plan");
    box.replaceChildren();
    box.hidden = false;
    box.append(node("h3", "", `${result.purpose} · 推荐阅读路线`));
    box.append(node("p", "product-strategy", result.strategy));
    makeList(box, "阅读顺序", result.reading_order);
    makeList(box, "带着问题阅读", result.questions);
    box.append(node("p", "product-note", result.study_note));
    box.append(node("p", "product-boundary", result.boundary));
    if (result.model) {
      const section = node("section", "product-model-draft");
      section.append(node("strong", "", "AI 检索思路"));
      if (result.model.summary) section.append(node("p", "", result.model.summary));
      makeList(section, "建议检索词", result.model.queries);
      makeList(section, "核查问题", result.model.checks);
      section.append(node("small", "", result.model.note));
      box.append(section);
    }
    setText("#product-discover-note", result.discovery);
    links($("#product-links"), discoveryLinks(result.profile, result.query));
    window.dispatchEvent(new CustomEvent("sourcelab-reading-plan-ready", { detail: result }));

  }
  async function generate() {
    const user = profile();
    if (!user.field || !user.topic) {
      setText("#product-status", "请先填写研究领域和具体方向。");
      return;
    }
    // This is a user-initiated, possibly billable request, never a page-load call.
    if (!window.confirm("将研究领域、方向和学习目标发往已配置的模型以生成阅读路线；可能产生费用。是否继续？"))
      return;
    const button = $("#product-generate");
    button.disabled = true;
    setText("#product-status", "正在生成 AI 阅读路线…");
    try {
      const response = await fetch("/api/learning/path", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: user, use_model: true, confirm_cost: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(normalize(data.error) || "AI 暂不可用");
      if (!data.model || data.model.mode !== "model_draft_unverified")
        throw new Error("模型未返回可用的阅读路线");
      render(data);
      saveProfile();
      setText("#product-status", "AI 阅读路线已生成；文献来源与具体事实仍须核对。");
      $("#product-plan").scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    } catch (error) {
      // Keep the last successful plan, but never pass off a rules-only plan as AI.
      setText("#product-status", `${error.message || "模型调用失败"}。可稍后重试，未生成新的 AI 路线。`);
    } finally { button.disabled = false; }
  }
  function setPreset() {
    const value = $("#profile-purpose").value;
    const goal = $("#learn-goal");
    goal.value = value === "design" ? "method" : value === "direction" ? "critical" : "fact";
    goal.dispatchEvent(new Event("change", { bubbles: true }));
    const level = $("#learn-level");
    level.value = $("#profile-level").value;
    level.dispatchEvent(new Event("change", { bubbles: true }));
  }
  restore();
  $("#product-generate").addEventListener("click", generate);
  $("#product-open-reader").addEventListener("click", () => {
    setPreset();
    $("#learning-brief").scrollIntoView?.({ behavior: "smooth", block: "start" });
    $("#product-status").textContent = "已将目的与基础同步到单篇阅读；选择论文后开始练习。";
  });
  Object.values(fields).forEach((selector) => $(selector).addEventListener("change", saveProfile));
})();

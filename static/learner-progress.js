/* Local longitudinal learner progress, with no inference of academic ability. */
(() => {
  "use strict";
  const card = document.getElementById("product-profile");
  if (!card) return;
  const view = document.createElement("section");
  view.className = "learner-progress";
  view.setAttribute("aria-live", "polite");
  card.append(view);
  function render() {
    let sessions = [];
    try {
      const value = JSON.parse(localStorage.getItem("sourcelab-learn-v2") || "{}");
      sessions = Object.values(value.sessions || {}).filter(
        (session) => session && Array.isArray(session.records)
      );
    } catch { /* Incompatible previous local data should never block the UI. */ }
    const latest = sessions.flatMap((session) => {
      const byTask = new Map();
      session.records.forEach((record) => byTask.set(record.task, record));
      return [...byTask.values()];
    });
    const reviewed = latest.filter((record) => record.verified).length;
    const revisit = latest.filter((record) => record.rating === "need_help").length;
    view.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = "我的阅读轨迹";
    const line = document.createElement("p");
    line.textContent = latest.length
      ? `${sessions.length} 条阅读路线 · ${reviewed} 个任务自报已核对 · ${revisit} 个任务待重读`
      : "还没有学习记录。选一篇论文开始练习，进度就会出现在这里。";
    const note = document.createElement("small");
    note.textContent = revisit
      ? "上次标记“还不理解”的任务值得先回原文复查。"
      : "这里只统计人工记录和自评，不是学习效果评估。";
    view.append(title, line, note);
  }
  window.addEventListener("sourcelab-learning-record-saved", render);
  window.addEventListener("storage", (event) => {
    if (event.key === "sourcelab-learn-v2") render();
  });
  render();
})();

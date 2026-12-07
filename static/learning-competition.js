(() => {
  "use strict";
  const KEY = "sourcelab-learn-v2";
  const $ = (selector) => document.querySelector(selector);
  const TASKS = {
    fact: [
      { title: "识别论文与作者", question: "这篇论文的题目和作者是谁？请根据 PDF 首页原文核对。", hint: "在首页找到题目、作者；不要从 References 提取本文作者。" },
      { title: "核查实验事实", question: "这篇论文实验部分使用了什么数据集或评价指标？请给出原文页码。", hint: "检查实验表述；没有明确证据时保留不确定。" }
    ],
    method: [
      { title: "方法输入与步骤", question: "这篇论文的方法输入、关键步骤、输出是什么？请列出相应的原文页码。", hint: "先看 Method 章节；方法图的箭头只能作为待核查线索。" },
      { title: "公式与上下文", question: "文中关键公式的变量和作用是什么？请依据该公式附近原文核对。", hint: "公式识别和解释可能出错；逐项对照 PDF 原图。" }
    ],
    critical: [
      { title: "作者承认的局限", question: "论文在局限或未来工作中明确说了什么？请定位原文页码。", hint: "Future Work 是原文线索，不意味着问题已经解决。" },
      { title: "提出待验证问题", question: "根据论文局限，可以提出什么待验证的问题？哪些证据尚未提供？", hint: "把作者原文、AI 草稿和你的推测分开记录。" }
    ]
  };
  const GOALS = { fact: "定位原文事实", method: "理解方法与公式", critical: "批判性阅读与局限" };
  const LEVELS = { start: "刚入门", some: "已有基础", strong: "可以独立阅读" };
  const id = (value) => document.getElementById(value);
  const text = (node, content) => { node.textContent = content; };
  const validPaperId = (value) => /^[0-9a-f]{14}$/.test(String(value || ""));
  const blank = () => ({ sessions: {} });
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      return saved && saved.sessions && typeof saved.sessions === "object" ? saved : blank();
    } catch { return blank(); }
  }
  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(store));
      return true;
    } catch {
      text(id("learn-feedback"), "当前浏览器无法保存笔记；请先导出学习记录。");
      return false;
    }
  }
  let store = load();
  let activeTask = null;
  let activeKey = "";
  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) text(node, value);
    return node;
  };
  function selectedPaper() {
    try {
      const selected = typeof state === "object" ? state.selected : "";
      const paper = typeof state === "object" ? state.papers.find((entry) => entry.id === selected) : null;
      if (paper && paper.status === "ready" && validPaperId(paper.id)) {
        return { id: paper.id, title: paper.title || paper.filename || "未命名论文", pages: paper.pages || 0 };
      }
    } catch { /* Main application is not yet ready. */ }
    return null;
  }
  function sessionKey(paper, goal, level) {
    return [paper.id, goal, level].join(":");
  }
  function currentSession() {
    const paper = selectedPaper();
    const goal = id("learn-goal").value;
    const level = id("learn-level").value;
    const key = paper ? sessionKey(paper, goal, level) : "";
    return { paper, goal, level, key, session: key ? store.sessions[key] : null };
  }
  function setFeedback(message) { text(id("learn-feedback"), message); }
  function verifiedCompletion(session, index) {
    const last = (session?.records || []).filter((record) => record.task === index).slice(-1)[0];
    return Boolean(last && last.verified && last.rating === "can_explain");
  }
  function render() {
    const { paper, goal, level, key, session } = currentSession();
    const status = id("learn-paper");
    text(status, paper
      ? `当前论文：${paper.title}（PDF 共 ${paper.pages || "?"} 页）`
      : "请先在左侧上传并选择一篇已解析的论文；无授权演示论文不会预装。");
    const tasks = TASKS[goal];
    const container = id("learn-tasks");
    container.replaceChildren();
    const completed = tasks.filter((_, index) => verifiedCompletion(session, index)).length;
    text(id("learn-progress"), `本目标：${completed}/${tasks.length} 项“人工核对并自评可解释”；自评不等于测试成绩`);
    tasks.forEach((task, index) => {
      const button = element("button", "learn-task", "");
      button.type = "button";
      button.dataset.coachIndex = String(index);
      const mark = element("span", "learn-task-number",
        verifiedCompletion(session, index) ? "✓" : String(index + 1));
      const detail = element("span", "learn-task-detail");
      detail.append(element("strong", "", task.title), element("small", "", task.hint));
      button.append(mark, detail);
      button.disabled = !paper || !session;
      button.setAttribute("aria-pressed", String(activeTask === index && activeKey === key));
      button.addEventListener("click", () => chooseTask(index));
      container.append(button);
    });
    const guidance = session?.records?.length && session.records.at(-1).rating === "need_help"
      ? "你上次标记“还不理解”：建议重看证据页，再尝试同一任务；这里不会自动判分。"
      : level === "start" ? "入门提示：先找标题、章节或关键词，再打开 PDF 页核对。"
        : level === "strong" ? "进阶提示：区分原文陈述、推论与未验证假设。" : "提示：尝试概括论据与页码，再检查遗漏。";
    text(id("learn-guidance"), guidance);
    if (!paper || key !== activeKey) {
      activeTask = null; activeKey = "";
      id("learn-note-panel").hidden = true;
    }
    renderHistory();
  }
  function chooseTask(index) {
    const { paper, goal, key } = currentSession();
    if (!paper) return setFeedback("先在左侧导入并选择已解析的论文。");
    activeTask = index;
    activeKey = key;
    const task = TASKS[goal][index];
    text(id("learn-current-task"), `正在练习：${task.title}`);
    const question = id("question");
    question.value = task.question;
    const scope = id("scope");
    scope.value = paper.id; // Explicitly restrict evidence lookup to the selected PDF.
    if (scope.value !== paper.id) {
      setFeedback("当前论文尚未出现在问答范围中；请等解析完成后重试。");
      return;
    }
    id("learn-note-panel").hidden = false;
    id("learn-answer").value = "";
    id("learn-page").value = "";
    id("learn-evidence").value = "";
    id("learn-verified").checked = false;
    id("learn-rating").value = "need_help";
    render();
    setFeedback(`已为“${task.title}”限定当前论文并填写问题。请点击右侧“检索证据”，打开 PDF 后再记录理解。`);
    question.focus();
    question.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function renderHistory() {
    const container = id("learn-history");
    container.replaceChildren();
    const { session, paper } = currentSession();
    if (!paper || !session?.records?.length) {
      container.append(element("p", "hint", "本论文与目标尚无人工记录。"));
      return;
    }
    session.records.slice(-6).reverse().forEach((entry) => {
      const article = element("article", "learn-record");
      article.append(element("strong", "", TASKS[session.goal]?.[entry.task]?.title || "学习任务"));
      article.append(element("p", "", entry.answer));
      article.append(element("small", "", `PDF 第 ${entry.page} 页 · 来源短句：${entry.evidence}`));
      article.append(element("small", "", `${entry.verified ? "已勾选人工核对" : "未核对"} · ${
        entry.rating === "can_explain" ? "自评可解释" : "自评需重学"
      } · ${entry.time}`));
      container.append(article);
    });
  }
  function start() {
    const { paper, goal, level, key } = currentSession();
    if (!paper) return setFeedback("请先在左侧上传有使用许可的 PDF，并选择“已解析”的论文。");
    if (!store.sessions[key]) store.sessions[key] = {
      paperId: paper.id, paperTitle: paper.title, goal, level, records: [], created: new Date().toISOString()
    };
    persist();
    render();
    setFeedback(`已为“${paper.title}”开始 ${GOALS[goal]}（${LEVELS[level]}）学习。请选择任务。`);
  }
  function save() {
    const { paper, goal, key, session } = currentSession();
    if (!paper || !session || key !== activeKey || activeTask === null)
      return setFeedback("请先选择论文、开始本次学习，并选择一个任务。");
    const page = Number(id("learn-page").value);
    const answer = id("learn-answer").value.trim();
    const evidence = id("learn-evidence").value.trim();
    if (!Number.isInteger(page) || page < 1 || page > paper.pages)
      return setFeedback(`请填写 1–${paper.pages || "?"} 之间的 PDF 物理页码。`);
    if (answer.length < 10) return setFeedback("请至少用 10 字写下你自己的理解或修正。");
    if (evidence.length < 8) return setFeedback("请从原文记录至少 8 字的证据短句，或说明为什么目前无证据。");
    const record = {
      task: activeTask, page, answer: answer.slice(0, 1000), evidence: evidence.slice(0, 300),
      verified: id("learn-verified").checked, rating: id("learn-rating").value,
      time: new Date().toISOString()
    };
    session.records.push(record);
    session.records = session.records.slice(-30);
    persist();
    if (typeof window !== "undefined" && window.dispatchEvent) {
      window.dispatchEvent(new Event("sourcelab-learning-record-saved"));
    }
    render();
    setFeedback(record.verified
      ? "已记录你的页码、证据和自评；未由系统自动判定理解是否正确。"
      : "已保存未核对笔记；请打开 PDF 人工核查，核对后可再保存修正版。");
  }
  function exportData() {
    const { session, paper } = currentSession();
    if (!paper || !session?.records?.length) return setFeedback("本论文与目标没有可导出的学习记录。");
    const payload = { schema: "sourcelab-learn-v2", exportedAt: new Date().toISOString(),
      notice: "人工笔记和自评，不是自动判分或学习成效数据；不包含 PDF 全文。", session };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sourcelab-learn-study-record.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback("已导出当前论文和目标的人工学习记录；发送前请检查笔记是否含私人信息。");
  }
  const observer = new MutationObserver(() => render());
  observer.observe(id("papers"), { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  id("learn-goal").addEventListener("change", render);
  id("learn-level").addEventListener("change", render);
  id("learn-start").addEventListener("click", start);
  id("learn-save").addEventListener("click", save);
  id("learn-export").addEventListener("click", exportData);
  id("learn-advanced").addEventListener("change", (event) => {
    document.body.classList.toggle("learn-show-advanced", event.target.checked);
  });
  render();
})();

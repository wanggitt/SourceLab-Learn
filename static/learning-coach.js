/* Guided, offline paper-reading scaffolds. No paid request or automatic grading. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const el = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const LEVEL = {
    start: {
      label: "刚入门",
      technique: "先找标题、摘要和章节，不急着解释术语；用自己的话说清楚“它在研究什么”。",
      check: "先检查页码和原句，再说自己的理解；不认识的术语留在待查清单。",
      reflect: "试着用一句话回答：我在原文第几页看到了什么？还有哪个词不懂？"
    },
    some: {
      label: "已有基础",
      technique: "先预测作者会如何证明观点，再比较方法段与实验段是否一致。",
      check: "对照摘要与正文的定义、指标和限制，警惕“引用有页码但不支持结论”。",
      reflect: "用“作者原话—我的解释—未证实之处”三栏复述。"
    },
    strong: {
      label: "可以独立阅读",
      technique: "先列出可证伪的判断，再追踪方法假设、实验设置及局限是否支持它。",
      check: "寻找反例与替代解释；区分论文明确报告、自己的推论及后续实验提案。",
      reflect: "写出一个可检验的反问题，并标出当前 PDF 还缺少的证据。"
    }
  };
  const GOAL = {
    fact: {
      title: "定位原文事实",
      outcome: "学完后能独立找到作者、数据集等可核实信息，并给出原 PDF 页码。",
      pitfalls: "本文作者不等于参考文献作者；文中提到的数据集不一定用于实验。",
      pre: "先猜：这类事实通常出现在论文的哪部分？如果有多个同名实体，怎样排除误认？",
      search: "优先查看首页作者栏或实验设置；检索命中后仍要打开整页确认上下文。",
      steps: ["找标题、作者或实验章节", "标出你确实看到的词", "核对对象与原 PDF 页码"]
    },
    method: {
      title: "理解方法与公式",
      outcome: "学完后能区分方法输入、关键处理和输出，并解释公式附近文字的用途。",
      pitfalls: "相邻公式不一定属于图中同一节点；AI 生成的箭头不证明因果关系。",
      pre: "先猜：方法想解决什么问题？你预计它会从哪些输入得到什么输出？",
      search: "看 Method 章节与公式前后段落；图和公式识别可能不准，要核对原 PDF。",
      steps: ["找输入和输出", "按原文列出处理步骤", "核对公式变量及其限制"]
    },
    critical: {
      title: "批判性阅读与局限",
      outcome: "学完后能逐句定位作者承认的局限，提出一个尚待验证的问题。",
      pitfalls: "“未来工作”不是成果已经实现；未检索到不代表论文没有该信息。",
      pre: "先猜：什么实验、数据或假设可能限制作者的结论？",
      search: "看 Conclusion / Limitations / Future Work，并回查方法和实验是否真的支持结论。",
      steps: ["定位作者明确的局限", "分辨原文与自己推断", "写出仍需验证的问题"]
    }
  };
  const STAGES = ["先想一想", "按需揭示提示", "回原文核对", "自己解释与修正"];
  const state = { step: 0, task: -1, goal: "", level: "", guess: "", revealed: 0 };
  const container = $("learn-coach");
  const content = $("learn-coach-content");
  const feedback = $("learn-coach-feedback");
  if (!container || !content || !feedback) return;

  function selection() {
    return { goal: GOAL[$("learn-goal").value] || GOAL.fact,
      level: LEVEL[$("learn-level").value] || LEVEL.start };
  }
  function renderPlan() {
    const { goal, level } = selection();
    const plan = $("learn-plan");
    plan.replaceChildren();
    const title = el("h3", "", `${goal.title} · ${level.label}学习路线`);
    const result = el("p", "", `本次要做到：${goal.outcome}`);
    const method = el("p", "", `推荐读法：${level.technique}`);
    const caution = el("p", "", `容易踩坑：${goal.pitfalls}`);
    const list = el("ol");
    goal.steps.forEach((step) => list.append(el("li", "", step)));
    plan.append(title, result, method, caution, list);
  }
  function reset() {
    state.task = -1;
    state.step = 0;
    state.guess = "";
    state.revealed = 0;
    container.hidden = true;
    renderPlan();
  }
  function hintList(goal, level) {
    return [
      `方向提示：${goal.steps[0]}。先看相应的 PDF 章节标题。`,
      `操作提示：${goal.search}`,
      `检查提示：${level.check} ${goal.pitfalls}`
    ];
  }
  function linkButton(caption, target) {
    const button = el("button", "btn light", caption);
    button.type = "button";
    button.addEventListener("click", () => {
      const node = $(target);
      if (node) {
        node.scrollIntoView?.({ behavior: "smooth", block: "center" });
        node.focus?.();
      }
    });
    return button;
  }
  function render() {
    if (state.task < 0) return;
    const { goal, level } = selection();
    content.replaceChildren();
    feedback.textContent = "";
    $("learn-coach-title").textContent =
      `第 ${state.task + 1} 题 · ${goal.title} · ${level.label}`;
    $("learn-coach-step").textContent = `${state.step + 1}/${STAGES.length} · ${STAGES[state.step]}`;
    const bar = el("div", "learn-coach-track");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(STAGES.length));
    bar.setAttribute("aria-valuenow", String(state.step + 1));
    const fill = el("span");
    fill.style.width = `${(state.step + 1) * 100 / STAGES.length}%`;
    bar.append(fill);
    content.append(bar);
    if (state.step === 0) {
      content.append(el("p", "", goal.pre));
      content.append(el("p", "hint", `适合${level.label}的预读方法：${level.technique}`));
      const input = el("textarea");
      input.id = "learn-coach-guess";
      input.rows = 2;
      input.maxLength = 300;
      input.placeholder = "可选：先写下猜想或不懂的术语；不会传给模型";
      input.value = state.guess;
      input.addEventListener("input", () => { state.guess = input.value; });
      const label = el("label", "learn-coach-label", "我的初步猜想（可选）");
      label.append(input);
      content.append(label);
    } else if (state.step === 1) {
      content.append(el("p", "", "先自己试着找。卡住时逐条揭示提示，避免一开始就看“答案”。"));
      const hints = hintList(goal, level);
      const list = el("ol", "learn-hint-list");
      hints.slice(0, state.revealed).forEach((hint) => list.append(el("li", "", hint)));
      content.append(list);
      if (state.revealed < hints.length) {
        const reveal = el("button", "btn light", `查看第 ${state.revealed + 1} 层提示`);
        reveal.type = "button";
        reveal.addEventListener("click", () => { state.revealed++; render(); });
        content.append(reveal);
      } else content.append(el("p", "hint", "提示已全部显示；请自己核对原 PDF，不存在自动生成的标准答案。"));
    } else if (state.step === 2) {
      content.append(el("p", "", `核对清单：${goal.search}`));
      content.append(el("p", "hint", `阅读时注意：${level.check}`));
      content.append(linkButton("到右侧提问与检索证据 →", "question"));
      content.append(linkButton("打开论文 PDF 阅读区 →", "reader-title"));
      content.append(el("p", "hint", "提问可能触发已配置的模型；本引导本身不自动提交或调用模型。找不到证据时如实记录。"));
    } else {
      content.append(el("p", "", level.reflect));
      if (state.guess.trim()) {
        content.append(el("p", "learn-guess-compare", `我起初的想法：${state.guess.trim()}`));
      }
      content.append(el("p", "hint", "先分清原文短句与个人理解；保存笔记由你自己选择是否已经核对及是否能解释，不自动判分。"));
      content.append(linkButton("填写页码、证据与我的修正 ↓", "learn-page"));
    }
    $("learn-coach-back").disabled = state.step === 0;
    $("learn-coach-next").textContent = state.step === STAGES.length - 1 ? "返回阅读计划" : "下一步";
  }
  $("learn-tasks").addEventListener("click", (event) => {
    const button = event.target.closest?.(".learn-task");
    if (!button || button.disabled) return;
    const index = Number(button.dataset.coachIndex);
    if (index < 0) return;
    if (!Number.isInteger(index) || index < 0 || index >= 2) return;
    state.task = index;
    state.step = 0;
    state.guess = "";
    state.revealed = 0;
    state.goal = $("learn-goal").value;
    state.level = $("learn-level").value;
    container.hidden = false;
    render();
    // The guide stays visible; evidence search is a deliberate later step.
    setTimeout(() => container.scrollIntoView?.({ behavior: "smooth", block: "start" }), 30);
  });
  $("learn-coach-back").addEventListener("click", () => {
    if (state.step > 0) { state.step--; render(); }
  });
  $("learn-coach-next").addEventListener("click", () => {
    if (state.step < STAGES.length - 1) { state.step++; render(); }
    else { reset(); $("learn-tasks").scrollIntoView?.({ behavior: "smooth", block: "center" }); }
  });
  ["learn-goal", "learn-level"].forEach((field) => $(field).addEventListener("change", reset));
  renderPlan();
})();

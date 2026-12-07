(() => {
  const goals = {
    fact: {
      label: '定位原文事实',
      tasks: [
        ['作者与机构', '这篇论文的作者和机构是谁？请在首页原文核对。'],
        ['实验设置', '论文使用了什么数据集或硬件？请记录 PDF 页码。'],
      ],
    },
    method: {
      label: '理解方法与公式',
      tasks: [
        ['输入与输出', '方法的输入、关键步骤和输出分别是什么？先找 Method 原文。'],
        ['关键公式', '某个公式解决什么问题？先看公式所在页及其上下文，不确定就标记待核查。'],
      ],
    },
    critical: {
      label: '批判性阅读局限',
      tasks: [
        ['局限线索', '论文最后承认了什么局限或未来工作？请打开原文核对语气。'],
        ['证据边界', '哪些结论只有线索、没有充分证据？把自己的判断与原文分开记录。'],
      ],
    },
  };
  const goal = document.querySelector('#learning-goal');
  const start = document.querySelector('#learning-start');
  const tasks = document.querySelector('#learning-tasks');
  const status = document.querySelector('#learning-status');
  const question = document.querySelector('#question');
  if (!goal || !start || !tasks || !status) return;

  function render() {
    const item = goals[goal.value] || goals.fact;
    tasks.innerHTML = item.tasks.map(([title, prompt], index) =>
      `<button class="learning-task" type="button" data-prompt="${prompt.replace(/"/g, '&quot;')}">
        <span class="learning-task-number">${index + 1}</span>
        <span><strong>${title}</strong><small>${prompt}</small></span>
      </button>`
    ).join('');
    status.textContent = `当前目标：${item.label}。选择一条练习，问题会带入“依据原文提问”。`;
    tasks.querySelectorAll('.learning-task').forEach((button) => {
      button.addEventListener('click', () => {
        const prompt = button.dataset.prompt || '';
        if (question) {
          question.value = prompt;
          question.focus();
          question.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        tasks.querySelectorAll('.learning-task').forEach((node) => node.classList.remove('selected'));
        button.classList.add('selected');
        status.textContent = '练习已带入右侧问答框。提交后请打开证据页，确认原文再保存你的理解。';
      });
    });
  }
  goal.addEventListener('change', render);
  start.addEventListener('click', () => {
    render();
    document.querySelector('#question')?.focus();
    status.textContent = '学习任务已准备好：先选择一条练习，再用页码证据核对答案。';
  });
  render();
})();

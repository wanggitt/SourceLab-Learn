"""Run the competition learning loop in real headless Chrome, isolated local DB.

Uses only our synthetic teaching PDF. No internet, real PDF collection or API key.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ.update(LLM_CHAT_ENDPOINT="", LLM_MODEL="", LLM_API_KEY="")
import app

CHROME = Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
PAPER = ROOT.parent / "pdf" / "SourceLabLearn_Teaching_Example.pdf"


class QuietHandler(app.Handler):
    def handle(self):
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError):
            pass

    def log_message(self, *_args):
        pass


def main():
    if not CHROME.is_file() or not PAPER.is_file():
        raise SystemExit("Chrome and our generated teaching PDF are required")
    import websocket

    with tempfile.TemporaryDirectory() as folder:
        base = Path(folder)
        old = (app.DATA, app.FILES, app.DB_FILE)
        app.DATA = base / "data"
        app.FILES = app.DATA / "uploads"
        app.DB_FILE = app.DATA / "papers.sqlite3"
        app.init_db()
        server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        chrome = subprocess.Popen([
            str(CHROME), "--headless=new", "--disable-gpu", "--no-first-run",
            "--no-default-browser-check", "--no-proxy-server",
            "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
            "--remote-allow-origins=http://localhost",
            f"--user-data-dir={base / 'chrome'}", "--window-size=1480,1000", url,
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        connection = None
        try:
            active = base / "chrome" / "DevToolsActivePort"
            for _ in range(100):
                if active.is_file() or chrome.poll() is not None:
                    break
                time.sleep(.1)
            if not active.is_file():
                raise RuntimeError("Chrome DevTools failed to start")
            port = active.read_text().splitlines()[0]
            targets = json.load(urllib.request.urlopen(
                f"http://127.0.0.1:{port}/json", timeout=3))
            page = next(item for item in targets if item.get("type") == "page"
                        and url in item.get("url", ""))
            connection = websocket.create_connection(
                page["webSocketDebuggerUrl"], timeout=20, origin="http://localhost")
            serial = 0

            def evaluate(expression):
                nonlocal serial
                serial += 1
                connection.send(json.dumps({
                    "id": serial, "method": "Runtime.evaluate",
                    "params": {"expression": expression, "returnByValue": True,
                               "awaitPromise": True},
                }))
                while True:
                    packet = json.loads(connection.recv())
                    if packet.get("id") != serial:
                        continue
                    if packet.get("exceptionDetails"):
                        raise RuntimeError(str(packet["exceptionDetails"]))
                    return packet.get("result", {}).get("result", {}).get("value")

            def eventually(expression, expected=True):
                for _ in range(120):
                    result = evaluate(expression)
                    if result == expected:
                        return result
                    time.sleep(.15)
                raise AssertionError(f"{expression}: expected {expected!r}, got {result!r}")

            eventually("document.readyState === 'complete'")
            # product-onboarding-start: profile -> server plan -> manual search links
            eventually("document.readyState === 'complete'")
            eventually("document.querySelector('#product-generate')?.disabled === false")
            # Other deferred scripts may finish after the DOM enters complete.
            time.sleep(.5)

            evaluate("""(() => {
              document.querySelector('#profile-field').value = 'computer vision';
              document.querySelector('#profile-topic').value = 'image segmentation';
              document.querySelector('#profile-purpose').value = 'design';
              // This isolated test disables the paid action, then exercises
              // the same reader navigation with a local, explicit plan.
              window.confirm = () => false;
              document.querySelector('#product-generate').click();
              document.querySelector('#product-plan').hidden = false;
              document.querySelector('#product-plan').innerHTML =
                '<ol class="product-list"><li>摘要</li><li>结论</li><li>结果与讨论</li><li>材料与方法</li></ol>';
              window.dispatchEvent(new CustomEvent('sourcelab-reading-plan-ready', {
                detail: {reading_order:['摘要','结论','结果与讨论','材料与方法']}
              }));

            })()""")
            eventually("document.querySelector('#product-plan')?.hidden === false")
            # MOCKED CHINESE TRIAGE GRID: no model request and no arXiv download.
            evaluate("""(() => {
              const list = document.querySelector('#discover-items');
              for (let i = 1; i <= 3; i++) {
                const card = document.createElement('article');
                card.className = 'discover-paper';
                const a = document.createElement('a');
                a.href = `https://arxiv.org/abs/2601.1234${i}v1`;
                a.textContent = 'Source';
                const title = document.createElement('strong');
                title.textContent = `English paper ${i}`;
                const abstract = document.createElement('p');
                abstract.textContent = 'We study medical image segmentation.';
                const actions = document.createElement('div');
                actions.className = 'discover-paper-actions';
                actions.append(a);
                card.append(title, abstract, actions);
                list.append(card);
              }
              window.dispatchEvent(new CustomEvent('sourcelab-batch-screen-ready', {
                detail: {items: Array.from({length:3}, (_,i) => ({
                  identifier:`2601.1234${i+1}v1`, title:`English paper ${i+1}`,
                  title_zh:`中文标题 ${i+1}`,
                  abstract:'We study medical image segmentation.',
                  fields:{task:{zh:'医学图像分割',source:'medical image segmentation'}}
                }))}
              }));
            })()""")
            eventually("document.querySelectorAll('#discover-items .triage-pane:not([hidden])').length === 3")
            assert evaluate("document.querySelector('#discover-items').textContent.includes('中文标题 1')")
            assert evaluate("getComputedStyle(document.querySelector('#discover-items')).gridTemplateColumns.split(' ').length === 3")

            assert evaluate("getComputedStyle(document.querySelector('#page-layout')).display === 'none'")
            eventually("document.querySelectorAll('#reading-section-list button').length >= 4")
            evaluate("document.querySelector('#reading-section-list button:nth-child(2)').click()")
            assert evaluate("document.querySelector('#reading-section-preview').textContent.length > 40")
            evaluate("document.querySelector('.carousel-arrow[aria-label=\\\"下一章节\\\"]').click()")
            assert evaluate("document.querySelector('#reading-section-count').textContent.startsWith('3')")


            eventually("document.querySelector('#product-plan')?.textContent.includes('材料与方法')")
            evaluate("document.querySelector('#product-open-reader').click()")
            eventually("document.querySelector('#learn-goal').value === 'method'")
            eventually("getComputedStyle(document.querySelector('#product-onboarding')).display === 'none'")
            eventually("getComputedStyle(document.querySelector('#page-layout')).display !== 'none'")
            assert evaluate("getComputedStyle(document.querySelector('.writing')).display !== 'none'")
            evaluate("document.querySelector('#reading-back').click()")
            eventually("getComputedStyle(document.querySelector('#page-layout')).display === 'none'")
            evaluate("document.querySelector('#product-open-reader').click()")

            eventually("Boolean(document.querySelector('#learn-start'))")
            eventually("document.querySelector('#learn-plan')?.textContent.includes('刚入门')")
            eventually("document.querySelector('#learn-tasks button')?.disabled === true")
            # Use the actual importer so its UI refresh/poller runs.
            eventually("document.querySelector('#sample')?.options.length > 1")
            evaluate("""(() => {
              document.querySelector('#sample').value = 'SourceLabLearn_Teaching_Example.pdf';
              document.querySelector('#sample-btn').click();
            })()""")
            eventually("document.querySelector('.paper') !== null")
            eventually("""(async () => {
              const response = await fetch('/api/papers');
              const data = await response.json();
              return data.papers.length === 1 && data.papers[0].status === 'ready';
            })()""")
            eventually("document.querySelector('.paper .state')?.textContent.includes('已解析')")
            paper_id = evaluate("document.querySelector('#scope option:last-child')?.value")
            evaluate("document.querySelector('.paper')?.click()")
            eventually("document.querySelector('#learn-paper')?.textContent.includes('当前论文')")
            eventually("document.querySelector('#insights-section')?.hidden === false")
            eventually("document.querySelectorAll('.insight-read-step').length === 5")
            eventually("document.querySelector('#learning-125')?.hidden === false")
            evaluate("""(() => {
              document.querySelector('#one-idea').value = 'Compare this approach against an explicit baseline';
              document.querySelector('#chart-one').value = 'PDF page 2, method overview';
              document.querySelector('#learning-125-save').click();
            })()""")
            eventually("document.querySelector('#learning-125-status')?.textContent.includes('已保存')")
            assert evaluate("JSON.parse(localStorage.getItem('sourcelab-learn-125-v1'))[document.querySelector('#scope option:last-child').value]['one-idea'].includes('baseline')")

            eventually("document.querySelector('.insight-source')?.textContent.includes('PDF')")
            assert evaluate("document.querySelectorAll('#insights-content .insight-read-step').length") == 5

            evaluate("document.querySelector('#learn-start').click()")
            eventually("document.querySelector('#learn-tasks button')?.disabled === false")
            evaluate("document.querySelector('#learn-tasks button').click()")
            eventually("document.querySelector('#learn-coach')?.hidden === false")
            assert evaluate("document.querySelector('#learn-coach-step').textContent.includes('先想一想')")
            evaluate("document.querySelector('#learn-coach-guess').value = '我猜作者在首页'")
            evaluate("document.querySelector('#learn-coach-guess').dispatchEvent(new Event('input'))")
            evaluate("document.querySelector('#learn-coach-next').click()")
            eventually("document.querySelector('#learn-coach-step').textContent.includes('按需揭示提示')")
            evaluate("document.querySelector('#learn-coach-content button').click()")
            assert evaluate("document.querySelectorAll('.learn-hint-list li').length") == 1
            evaluate("document.querySelector('#learn-coach-next').click()")
            eventually("document.querySelector('#learn-coach-step').textContent.includes('回原文核对')")
            evaluate("document.querySelector('#learn-coach-next').click()")
            eventually("document.querySelector('#learn-coach-step').textContent.includes('自己解释与修正')")
            assert evaluate("document.querySelector('.learn-guess-compare').textContent.includes('首页')")

            assert evaluate("document.querySelector('#scope').value") == paper_id
            assert len(evaluate("document.querySelector('#question').value")) > 10
            # The upstream chat UI defaults to a live, possibly billable
            # agent loop. Exercise explicit evidence-only mode instead.
            evaluate("document.querySelector('#ask-live-mode').checked = false")
            evaluate("document.querySelector('#ask-auto-answer').checked = false")
            evaluate("document.querySelector('#ask-form').requestSubmit()")
            eventually("document.querySelector('#answer')?.textContent.includes('SourceLab Learn')")
            assert evaluate("document.querySelector('#answer')?.textContent.includes('页')")
            # Validate real browser note saving and task-specific progress.
            evaluate("""(() => {
              document.querySelector('#learn-page').value = '1';
              document.querySelector('#learn-evidence').value =
                'SourceLab Learn Education Team (fictional instructional attribution)';
              document.querySelector('#learn-answer').value =
                '我核对了教学示例 PDF 首页的作者行；这是虚构教学署名，并非真实论文。';
              document.querySelector('#learn-verified').checked = true;
              document.querySelector('#learn-rating').value = 'can_explain';
              document.querySelector('#learn-save').click();
            })()""")
            eventually("document.querySelector('#learn-progress')?.textContent.includes('1/2')")
            evaluate("""(() => {
              const select = document.querySelector('#learn-goal');
              select.value = 'critical'; select.dispatchEvent(new Event('change'));
            })()""")
            eventually("document.querySelector('#learn-progress')?.textContent.includes('0/2')")
            eventually("document.querySelector('#learn-plan')?.textContent.includes('未来工作')")
            assert evaluate("document.querySelector('#learn-coach').hidden")

            print(json.dumps({
                "browser": "Chrome headless", "pdf_pages": 3, "paper_scope": paper_id,
                "evidence_answer": True, "manual_progress": "1/2",
                "independent_goal_progress": "0/2", "external_model_calls": 0
            }, ensure_ascii=False, indent=2))
        finally:
            if connection is not None:
                connection.close()
            chrome.terminate()
            try:
                chrome.wait(timeout=5)
            except subprocess.TimeoutExpired:
                chrome.kill()
            server.shutdown()
            server.server_close()
            app.DATA, app.FILES, app.DB_FILE = old


if __name__ == "__main__":
    main()

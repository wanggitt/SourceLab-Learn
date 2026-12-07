"""Optional local Chrome screenshots, using an isolated empty document library.

Run manually; this never reads or modifies research_agent_mvp/data.
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import threading
import time
import json
import base64
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app

# This subprocess is exclusively an offline UI test. Never send the fixture's
# question or paper excerpt to a real configured API (or incur model charges).
app.os.environ["LLM_CHAT_ENDPOINT"] = ""
app.os.environ["LLM_MODEL"] = ""
app.os.environ["LLM_API_KEY"] = ""


class SmokeHandler(app.Handler):
    """Chrome may close idle keep-alive sockets when its process exits."""

    def handle(self):
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError):
            pass

    def log_message(self, *_args):
        pass


def check_interactions(chrome, url, folder):
    """Exercise real-browser DOM/CSS behaviour via local-only Chrome DevTools."""
    try:
        import websocket
    except ImportError:
        print("未安装 websocket-client，跳过自动点击验收；截图仍可使用")
        return
    profile = Path(folder) / "interaction"
    process = subprocess.Popen([
        str(chrome), "--headless=new", "--disable-gpu", "--no-first-run",
        "--no-default-browser-check", "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0", "--remote-allow-origins=http://localhost",
        f"--user-data-dir={profile}", "--window-size=1500,950", url,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    connection = None
    try:
        active = profile / "DevToolsActivePort"
        for _ in range(100):
            if active.is_file() or process.poll() is not None:
                break
            time.sleep(.1)
        if not active.is_file():
            raise RuntimeError("Chrome CDP 端口未启动")
        port = active.read_text().splitlines()[0]
        pages = json.load(urllib.request.urlopen(
            f"http://127.0.0.1:{port}/json", timeout=3
        ))
        target = next(page for page in pages if page.get("type") == "page"
                      and url in page.get("url", ""))
        connection = websocket.create_connection(
            target["webSocketDebuggerUrl"], timeout=18, origin="http://localhost"
        )
        serial = 0

        def call(method, params):
            nonlocal serial
            serial += 1
            request_id = serial
            connection.send(json.dumps(
                {"id": request_id, "method": method, "params": params}
            ))
            while True:
                result = json.loads(connection.recv())
                if result.get("id") == request_id:
                    if "error" in result:
                        raise RuntimeError(str(result["error"]))
                    return result.get("result", {})

        def evaluate(expression):
            result = call("Runtime.evaluate", {
                "expression": expression, "returnByValue": True,
                "awaitPromise": True,
            })
            if result.get("exceptionDetails"):
                raise RuntimeError(str(result["exceptionDetails"]))
            return result.get("result", {}).get("value")

        for _ in range(50):
            if evaluate("document.readyState === 'complete' && (document.getElementById('scope')?.options.length || 0) > 1"):
                break
            time.sleep(.1)
        assert evaluate("getComputedStyle(document.querySelector('main')).display") == "grid"
        independent = evaluate("""(() => {
          const main = document.querySelector('main');
          const reader = document.querySelector('.workspace');
          const evidence = document.querySelector('.qa');
          const writing = document.querySelector('.writing');
          const assistant = document.querySelector('.assistant');
          const overflow = node => getComputedStyle(node).overflowY;
          if (main.classList.contains('stacked-layout'))
            return {ok:false,reason:'desktop unexpectedly stacked'};
          const target = document.querySelector('#structure-panel');
          target.hidden = false;
          target.open = true;
          const spacer = document.createElement('div');
          spacer.id = 'scroll-regression-spacer';
          spacer.style.height = '3000px';
          target.append(spacer);
          const naturalRead = overflow(reader) !== 'auto'
            && reader.scrollHeight > window.innerHeight
            && getComputedStyle(assistant).position === 'sticky'
            && overflow(assistant) === 'auto'
            && overflow(evidence) !== 'auto' && overflow(writing) !== 'auto';
          const initialRightTop = assistant.getBoundingClientRect().top;
          const before = assistant.scrollTop;
          window.scrollTo({top:Math.min(700,document.documentElement.scrollHeight
            -window.innerHeight),behavior:'instant'});
          const fixedRightTop = assistant.getBoundingClientRect().top;
          const expectedRightTop = Math.min(initialRightTop,16);
          const stationary = window.scrollY > 0
            && Math.abs(fixedRightTop-expectedRightTop)<2
            && assistant.scrollTop === before;
          assistant.scrollTop = Math.min(80,assistant.scrollHeight-assistant.clientHeight);
          const rightIndependent = assistant.scrollTop > 0 && window.scrollY > 0
            && Math.abs(assistant.getBoundingClientRect().top-fixedRightTop)<2;
          window.scrollTo({top:0,behavior:'instant'});
          assistant.scrollTop = 0;
          spacer.remove();
          target.open = false;
          target.hidden = true;
          return {ok:naturalRead && stationary && rightIndependent,
            naturalRead,stationary,rightIndependent,
            initialRightTop,fixedRightTop,expectedRightTop,
            rightScrollHeight:assistant.scrollHeight,rightClientHeight:assistant.clientHeight,
            readerOverflow:overflow(reader),evidenceOverflow:overflow(evidence),
            writingOverflow:overflow(writing),assistantOverflow:overflow(assistant)};
        })()""")
        assert independent["ok"], independent
        assert evaluate("""(() => {
          const panel=document.getElementById('review-workflow');
          panel.hidden=false;
          const source='Example full PDF evidence passage. '.repeat(50);
          renderReviewEvidence([{chunk_id:1,paper_id:'aaaaaaaaaaaaaa',page_no:1,
            title:'Source A',content:source,retrieval:'BM25'}]);
          const paragraph=document.querySelector('#review-evidence .review-evidence p');
          const layout=getComputedStyle(paragraph);
          const full=paragraph.textContent === source
            && layout.maxHeight === 'none' && layout.overflowY === 'visible'
            && paragraph.scrollHeight <= paragraph.clientHeight + 2;
          document.getElementById('review-evidence').replaceChildren();
          panel.hidden=true;
          return full;
        })()""") is True
        assert evaluate("document.getElementById('font-larger').click(); document.getElementById('font-level').textContent") == "110%"
        assert evaluate("document.getElementById('toggle-library').click(); document.getElementById('library-panel').hidden") is True
        assert evaluate("document.getElementById('toggle-library').click(); document.getElementById('library-panel').hidden") is False
        assert evaluate("document.getElementById('focus-assistant').click(); getComputedStyle(document.querySelector('.workspace')).display") == "none"
        assert evaluate("document.getElementById('focus-assistant').click(); document.getElementById('focus-assistant').getAttribute('aria-pressed')") == "false"
        assert evaluate("document.getElementById('audit-expand').click(); document.getElementById('audit-window').hidden") is False
        assert evaluate("document.getElementById('audit-close').click(); document.getElementById('audit-window').hidden") is True
        assert evaluate("""(() => {
            state.graphData = {
              nodes: [
                {id:'aaaaaaaaaaaaaa',title:'Source A',filename:'a.pdf',
                 arxiv_id:'',in_degree:0,pagerank:.5},
                {id:'bbbbbbbbbbbbbb',title:'Source B',filename:'b.pdf',
                 arxiv_id:'',in_degree:1,pagerank:.5}
              ],
              edges:[{source:'aaaaaaaaaaaaaa',target:'bbbbbbbbbbbbbb',
                      page_no:1,match_type:'title',excerpt:'PDF source line'}],
              collapsed_versions:false,note:'local fixture'
            };
            renderGraph();
            document.getElementById('graph-expand').click();
            const visible = !document.getElementById('visual-window').hidden
              && !!document.querySelector('#visual-preview svg');
            document.getElementById('visual-larger').click();
            const scaled = document.getElementById('visual-scale').textContent === '125%';
            const svg = document.querySelector('#visual-preview svg');
            const first = svg.querySelector('[data-paper-id="aaaaaaaaaaaaaa"]');
            const interactive = !!first && typeof first.onclick === 'function';
            if (interactive) first.dispatchEvent(new MouseEvent('click',{bubbles:true}));
            else document.getElementById('visual-close').click();
            return visible && scaled && interactive
              && document.getElementById('visual-window').hidden;
        })()""") is True
        assert evaluate("""(() => {
            document.getElementById('idea').value = 'Source A experimental proposal';
            document.getElementById('diagram-btn').click();
            document.getElementById('diagram-expand').click();
            const svg = document.querySelector('#visual-preview svg');
            const visible = !!svg && !document.getElementById('visual-window').hidden
              && svg.querySelectorAll('rect').length >= 2;
            document.getElementById('visual-close').click();
            return visible && document.getElementById('visual-window').hidden;
        })()""") is True
        assert evaluate("""(async () => {
            state.selected = 'aaaaaaaaaaaaaa';
            document.getElementById('structure-panel').hidden = false;
            document.getElementById('structure-panel').open = true;
            await document.getElementById('load-structure').onclick();
            return !!document.querySelector('.structure-crop-row');
        })()""") is True
        method_smoke = evaluate("""(() => {
            const section = document.querySelector('.structure-group-equations');
            const row = section?.querySelector('.structure-crop-row');
            if (!row || !section.contains(document.getElementById('equation-actions')) ||
                !section.contains(document.getElementById('method-figure-inline')))
              return {ok:false, reason:'missing equation row or shared controls',
                hasSection:!!section,hasRow:!!row};
            const label = row.querySelector('.structure-link')?.textContent || '';
            const page = Number(label.match(/p\\.(\\d+)/)?.[1]);
            const excerpt = label.split(' · p.')[0];
            if (!page || !excerpt) return {ok:false,reason:'missing page/excerpt',label};
            methodFigureDraft = {
              paper_id: state.selected, title: 'Smoke method diagram',
              equations: [{id:'E1',page_no:page,excerpt}],
              diagram: {nodes:[
                {id:'N1',label:'输入图像',role:'input',source_id:'S1',
                 page_no:page,quote:'Input representation from the PDF',
                 formulas:['E1'],explanation:'待核查的输入来源解释。'},
                {id:'N2',label:'编码处理',role:'step',source_id:'S1',
                 page_no:page,quote:'Encoding from the PDF',
                 formulas:[],explanation:'待核查的编码过程解释。'}],
               edges:[{from:'N1',to:'N2',label:'待核查数据流'}]}
            };
            renderPaperMethodDraft();
            document.getElementById('method-figure-inline').hidden = false;
            const cards = [...document.querySelectorAll(
              '#method-figure-inline-preview [data-method-node]')];
            const noTextOverflow = cards.length === 2 && cards.every(card => {
              const background = card.querySelector('rect')?.getBBox();
              return !!background && [...card.querySelectorAll('text')].every(label => {
                const bounds = label.getBBox();
                return bounds.x >= background.x - 2
                  && bounds.x + bounds.width <= background.x + background.width + 2
                  && bounds.y + bounds.height <= background.y + background.height + 3;
              });
            });
            const locate = row.querySelectorAll('button')[1];
            locate.click();
            const focused = document.querySelector(
              '#method-figure-inline-preview [data-method-node="N1"]');
            const mapped = document.getElementById('method-figure-float').hidden
              && focused?.classList.contains('method-figure-active')
              && document.getElementById('method-figure-inline-status')
                .textContent.includes('N1');
            document.getElementById('method-zoom-in').click();
            const zoomed = document.getElementById('method-zoom-value')
              .textContent === '120%';
            focusMethodFormula(state.selected, 'E99', page);
            const fallback = document.getElementById('method-figure-inline-status')
              .textContent.includes('同页候选')
              && focused?.classList.contains('method-figure-page-candidate');
            document.getElementById('method-zoom-reset').click();
            document.getElementById('method-figure-inline').hidden = true;
            methodFigureDraft = null;
            return {ok:Boolean(mapped && zoomed && fallback && noTextOverflow),
              mapped:Boolean(mapped),zoomed:Boolean(zoomed),
              fallback:Boolean(fallback),noTextOverflow,label,page};
        })()""")
        assert method_smoke["ok"], method_smoke
        evaluate("document.querySelector('.structure-crop-row').scrollIntoView()")
        for _ in range(40):
            if evaluate("""(() => {
                const image = document.querySelector('.structure-crop-image');
                return !!image && image.complete && image.naturalWidth > 80;
            })()"""):
                break
            time.sleep(.1)
        assert evaluate("""(() => {
            const image = document.querySelector('.structure-crop-image');
            return !!image && image.complete && image.naturalWidth > 80;
        })()""") is True, evaluate("""JSON.stringify({
            text: document.querySelector('.structure-crop-row')?.innerText.slice(0, 400),
            image: document.querySelector('.structure-crop-image')?.getAttribute('src'),
            complete: document.querySelector('.structure-crop-image')?.complete,
            width: document.querySelector('.structure-crop-image')?.naturalWidth
        })""")
        evaluate("""(async () => {
          document.getElementById('inspect-page').value = '1';
          await document.getElementById('inspect-layout-preview').onclick();
        })()""")
        for _ in range(25):
            if evaluate("""(() => {
              const status = document.getElementById('layout-preview-status');
              return !!status && !status.textContent.includes('正在生成')
                && !status.textContent.includes('正在显示');
            })()"""):
                break
            time.sleep(.1)
        assert evaluate("""document.querySelectorAll('#layout-results #layout-preview-status').length""") == 1
        assert evaluate("""!document.getElementById('layout-preview-status').textContent.includes('正在')""")
        assert evaluate("""(async () => {
            const id = 'aaaaaaaaaaaaaa';
            document.getElementById('scope').value = id;
            document.getElementById('question').value = 'Transformer GPU';
            await document.getElementById('ask-form').onsubmit({preventDefault(){}});
            return document.getElementById('answer').textContent;
        })()""").find("已找到以下原文片段") >= 0
        assert evaluate("""(async () => {
            const original = HTMLAnchorElement.prototype.click;
            let opened = null;
            HTMLAnchorElement.prototype.click = function() {
              opened = {href: this.getAttribute('href'), target: this.target, rel: this.rel};
            };
            try {
              state.selected = 'aaaaaaaaaaaaaa';
              const before = state.selected;
              await showEvidence({
                paper_id: 'bbbbbbbbbbbbbb', page_no: 1, chunk_id: 3,
              });
              return before === state.selected
                && opened?.target === '_blank'
                && opened?.rel.includes('noopener')
                && opened?.href.includes('paper=bbbbbbbbbbbbbb')
                && opened?.href.includes('chunk=3')
                && opened?.href.includes('question=Transformer+GPU');
            } finally { HTMLAnchorElement.prototype.click = original; }
        })()""") is True
        assert evaluate("""(() => {
          const details = document.getElementById('reference-drilldown-panel');
          details.hidden = false; details.open = true;
          document.getElementById('references-close').click();
          return !details.open;
        })()""") is True
        matrix_check = evaluate("""(async () => {
            const choices = [...document.querySelectorAll('#compare-choices input')];
            choices.forEach(choice => { choice.checked = true; });
            await document.getElementById('compare-btn').onclick();
            return {
              dimensions: document.querySelectorAll('#compare-results .method-dimension').length,
              cards: document.querySelectorAll('#compare-results .method-cell').length,
              candidates: document.querySelectorAll('#compare-results .method-candidate').length,
            };
        })()""")
        assert matrix_check == {"dimensions": 6, "cards": 12, "candidates": 3}, matrix_check
        assert evaluate("""(() => {
            const card = document.querySelector('#compare-results .method-cell:has(input[type=radio])');
            const radio = card.querySelector('input[type=radio]');
            radio.click();
            const verified = card.querySelector('input[type=checkbox]');
            verified.click();
            const selected = verified.checked && radio.checked;
            [...card.querySelectorAll('button.btn')]
              .find(button => button.textContent.includes('排除本维度')).click();
            return selected && !radio.checked && !verified.checked;
        })()""") is True
        assert evaluate("""(async () => {
            const card = document.querySelector('#compare-results .method-cell:has(.method-candidate)');
            card.querySelector('.method-candidate button.btn').click();
            const selected = document.getElementById('meeting-source').textContent.includes('p.1');
            document.getElementById('meeting-note').value =
              'Could this observed setup transfer to the baseline?';
            await document.getElementById('meeting-save').onclick();
            const rows = document.querySelectorAll('#meeting-results .compare-row');
            return selected && rows.length === 1
              && rows[0].textContent.includes('Could this observed setup')
              && rows[0].textContent.includes('索引快照仍一致');
        })()""") is True
        assert evaluate("""(async () => {
            const originalFetch = window.fetch, create = URL.createObjectURL;
            const click = HTMLAnchorElement.prototype.click;
            let downloaded = '';
            window.fetch = (url, options) => {
                if (url !== '/api/meeting-brief/pptx') return originalFetch(url, options);
                return Promise.resolve(new Response(new Blob([new Uint8Array(6000)]), {status: 200}));
            };
            URL.createObjectURL = () => 'blob:qa-pptx';
            HTMLAnchorElement.prototype.click = function() { downloaded = this.download; };
            try {
                const button = document.getElementById('meeting-pptx');
                await button.onclick();
                return downloaded === 'SourceLab-weekly-meeting-editable.pptx'
                  && !button.disabled && button.textContent.includes('生成可编辑');
            } finally {
                window.fetch = originalFetch;
                URL.createObjectURL = create;
                HTMLAnchorElement.prototype.click = click;
            }
        })()""") is True
        assert evaluate("""(async () => {
            const card = document.querySelector('#compare-results .method-cell:has(input[type=radio])');
            card.querySelector('input[type=radio]').click();
            const verdict = card.querySelector('.method-verdict');
            verdict.value = 'relevant'; verdict.dispatchEvent(new Event('change'));
            const presence = card.querySelector('.method-presence select');
            presence.value = 'present'; presence.dispatchEvent(new Event('change'));
            const fields = card.querySelectorAll('.method-reviewer');
            fields[0].value = '1'; fields[0].dispatchEvent(new Event('input'));
            fields[1].value = 'Transformer attention'; fields[1].dispatchEvent(new Event('input'));
            const reviewer = document.querySelector('#compare-results > .method-reviewer');
            reviewer.value = 'browser-test';
            let captured = null;
            const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
            const click = HTMLAnchorElement.prototype.click;
            URL.createObjectURL = blob => { captured = blob; return 'blob:offline-smoke'; };
            URL.revokeObjectURL = () => {};
            HTMLAnchorElement.prototype.click = () => {};
            try {
                const button = [...document.querySelectorAll('#compare-results button')]
                  .find(node => node.textContent.includes('导出人工标注'));
                button.click();
                const exportData = JSON.parse(await captured.text());
                const first = exportData.reviews.find(x => x.paper_id === 'aaaaaaaaaaaaaa'
                  && x.dimension === 'input');
                return exportData.schema === 'sourcelab-method-review-v2'
                  && exportData.reviewer === 'browser-test'
                  && exportData.reviews.length === 12
                  && exportData.reviews.some(x => x.gold_presence === 'present'
                    && x.candidates.some(candidate => candidate.relevance === 'relevant'
                      && candidate.source_digest.length === 64));
            } finally {
                URL.createObjectURL = create;
                URL.revokeObjectURL = revoke;
                HTMLAnchorElement.prototype.click = click;
            }
        })()""") is True
        assert evaluate("""(async () => {
            document.getElementById('matrix-blind').checked = true;
            await document.getElementById('compare-btn').onclick();
            const box = document.getElementById('compare-results');
            const withheld = box.querySelectorAll('.method-candidate,.compare-row').length === 0
              && box.querySelectorAll('.method-cell').length === 12
              && !box.textContent.includes('Transformer GPU architecture');
            const reveal = [...box.querySelectorAll('button')]
              .find(node => node.textContent.includes('锁定盲标'));
            await reveal.onclick();
            const blocked = box.querySelectorAll('.method-candidate').length === 0;
            for (const selector of box.querySelectorAll('.method-cell select')) {
                selector.value = 'absent';
                selector.dispatchEvent(new Event('change'));
            }
            await reveal.onclick();
            return withheld && blocked
              && box.querySelectorAll('.method-candidate').length === 3
              && [...box.querySelectorAll('.method-presence select')].every(node => node.disabled);
        })()""") is True
        evaluate("""(async () => {
            document.getElementById('review-use-model').checked = false;
            await document.getElementById('review-start').onclick();
        })()""")
        for _ in range(60):
            if evaluate("document.getElementById('review-status').textContent") == "awaiting_review":
                break
            time.sleep(.1)
        assert evaluate("document.getElementById('review-status').textContent") == "awaiting_review"
        assert evaluate("document.querySelectorAll('#review-evidence input[type=checkbox]').length") >= 1
        evaluate("""(async () => {
            document.querySelector('#review-evidence input[type=checkbox]').checked = true;
            await document.getElementById('review-finalize').onclick();
        })()""")
        for _ in range(60):
            if evaluate("document.getElementById('review-status').textContent") == "complete":
                break
            time.sleep(.1)
        assert evaluate("document.getElementById('review-status').textContent") == "complete", evaluate(
            "JSON.stringify({status:document.getElementById('review-status').textContent,toast:document.getElementById('toast').textContent})"
        )
        assert evaluate("""(async () => {
            document.getElementById('review-query').value = 'attention mechanism';
            await document.getElementById('review-start').onclick();
            return document.getElementById('review-status').textContent;
        })()""") in ("retrieving", "awaiting_review")
        assert evaluate("""(async () => {
            document.getElementById('idea').value = 'Transformer attention';
            const checkbox = document.querySelector('#writing-choices input');
            checkbox.checked = true;
            await document.getElementById('outline-form').onsubmit({preventDefault(){}});
            return document.getElementById('outline').textContent;
        })()""").find("Related Work 候选") >= 0
        evaluate("window.scrollTo(0, 0)")
        before = evaluate("parseInt(document.documentElement.style.getPropertyValue('--left-width'))")
        rect = json.loads(evaluate("""JSON.stringify((() => {
            const r = document.getElementById('library-resizer').getBoundingClientRect();
            return {x:r.x+r.width/2,y:r.y+Math.min(r.height/2,180)};
        })())"""))
        for kind, shift in (("mousePressed", 0), ("mouseMoved", 55),
                            ("mouseReleased", 55)):
            call("Input.dispatchMouseEvent", {
                "type": kind, "x": rect["x"] + shift, "y": rect["y"],
                "button": "left", "buttons": 1 if kind != "mouseReleased" else 0,
                "clickCount": 1 if kind != "mouseMoved" else 0,
            })
        assert evaluate("parseInt(document.documentElement.style.getPropertyValue('--left-width'))") > before
        call("Emulation.setDeviceMetricsOverride", {
            "width": 680, "height": 950, "deviceScaleFactor": 1, "mobile": False,
        })
        for _ in range(25):
            if evaluate("document.getElementById('page-layout').classList.contains('stacked-layout')"):
                break
            time.sleep(.05)
        assert evaluate("document.getElementById('page-layout').classList.contains('stacked-layout')") is True
        assert evaluate("getComputedStyle(document.getElementById('library-resizer')).display") == "none"
        call("Page.navigate", {
            "url": url + "?paper=bbbbbbbbbbbbbb&page=1&question=Transformer+GPU",
        })
        for _ in range(100):
            if evaluate("""document.getElementById('reader-title')?.textContent === 'Comparison PDF'
              && document.getElementById('scope')?.value === 'bbbbbbbbbbbbbb'"""):
                break
            time.sleep(.1)
        assert evaluate("""(() => {
          const paper = document.getElementById('reader-title')?.textContent;
          return paper === 'Comparison PDF'
            && document.getElementById('scope').value === 'bbbbbbbbbbbbbb'
            && document.getElementById('question').value === 'Transformer GPU'
            && document.title.includes('Comparison PDF')
            && document.getElementById('reader-paper-name').textContent.includes('Comparison PDF')
            && !document.getElementById('reference-drilldown-panel').hidden
            && !document.getElementById('structure-panel').hidden;
        })()""") is True
        for _ in range(60):
            if evaluate("""document.getElementById('structure-paper-info')
              .textContent.includes('Abstract 中文译文')"""):
                break
            time.sleep(.1)
        assert evaluate("""(() => {
          const card = document.querySelector('#structure-paper-info .structure-paper-info');
          const heading = card?.querySelector('h3')?.textContent;
          const buttons = [...(card?.querySelectorAll('button') || [])]
            .map(item => item.textContent);
          const select = document.querySelector('#future-local-papers select');
          return heading === 'Comparison PDF'
            && buttons.some(text => text.includes('翻译摘要'))
            && !!select && select.options.length === 2
            && !document.querySelector('#reader-profile-panel');
        })()""") is True
        assert evaluate("""!document.getElementById('inline-reader').hidden
          && document.getElementById('pdf-view').hidden
          && document.getElementById('inline-reader-toggle').textContent.includes('原生 PDF')""") is True
        for _ in range(100):
            if evaluate("""document.querySelectorAll('#inline-text-layer span').length > 0
              && document.querySelector('#inline-page-canvas').width > 150
              && document.getElementById('inline-page-status').textContent.includes('PDF.js')"""):
                break
            time.sleep(.1)
        assert evaluate("""(() => {
          return document.querySelectorAll('#inline-text-layer span').length > 0
            && document.querySelector('#inline-page-canvas').width > 150
            && inlineReader.source === 'pdfjs'
            && !!window.SourceLabPdfJs
            && !document.getElementById('inline-reader').hidden;
        })()""") is True, evaluate("""JSON.stringify({
          status:document.getElementById('inline-page-status').textContent,
          count:document.querySelectorAll('#inline-text-layer span').length,
          canvas:document.getElementById('inline-page-canvas').width,
          pdfReady:!!window.SourceLabPdfJs
        })""")
        assert evaluate("""(() => {
          const shell = document.getElementById('inline-page-shell').getBoundingClientRect();
          const spans = [...document.querySelectorAll('#inline-text-layer span')];
          const long = spans.find(span => span.textContent.length > 20
            && span.getBoundingClientRect().width > 40);
          if (!long || getComputedStyle(long).overflow === 'hidden') return false;
          const last = long.textContent.slice(-10);
          const range = document.createRange();
          range.setStart(long.firstChild, long.textContent.length - 10);
          range.setEnd(long.firstChild, long.textContent.length);
          const rect = range.getBoundingClientRect();
          return range.toString() === last && rect.width > 1
            && rect.right <= shell.right + 8;
        })()""") is True, evaluate("""JSON.stringify((() => {
          const shell = document.getElementById('inline-page-shell').getBoundingClientRect();
          const spans = [...document.querySelectorAll('#inline-text-layer span')];
          const long = spans.find(span => span.textContent.length > 20
            && span.getBoundingClientRect().width > 40);
          if (!long) return {count:spans.length};
          const range = document.createRange();
          range.setStart(long.firstChild, long.textContent.length - 10);
          range.setEnd(long.firstChild, long.textContent.length);
          return {text:long.textContent.slice(-12), last:range.toString(),
            shellRight:shell.right, rangeRight:range.getBoundingClientRect().right,
            wordWidth:long.getBoundingClientRect().width,
            transform:long.style.transform, overflow:getComputedStyle(long).overflow};
        })())""")
        assert evaluate("""(() => {
          const spans = [...document.querySelectorAll('#inline-text-layer span')];
          const first = spans.findIndex(span => span.textContent.length > 20);
          const last = spans[Math.min(first + 4, spans.length - 1)];
          if (first < 0 || !last?.firstChild) return false;
          const range = document.createRange();
          range.setStart(spans[first].firstChild, 0);
          range.setEnd(last.firstChild, last.firstChild.textContent.length);
          window.getSelection().removeAllRanges();
          window.getSelection().addRange(range);
          document.getElementById('inline-text-layer').dispatchEvent(
            new PointerEvent('pointerup', {bubbles:true}));
          const selected = inlineReader.selection?.text || '';
          const valid = selected.includes(spans[first].textContent)
            && selected.includes(last.textContent.slice(-8))
            && !document.getElementById('inline-translate-selection').hidden;
          window.getSelection().removeAllRanges();
          hideInlineSelection();
          return valid;
        })()""") is True
        # Exercise an actual pointer drag to the rendered right edge: a DOM
        # Range test alone would miss a visually clipped/unreachable suffix.
        evaluate("""document.getElementById('inline-notes-layer').style.visibility='hidden'""")
        physical = json.loads(evaluate("""JSON.stringify((() => {
          const spans = [...document.querySelectorAll('#inline-text-layer span')];
          document.getElementById('inline-reader').scrollTop = 0;
          const span = spans.find(node => {
            if (node.textContent.length <= 25 || node.getBoundingClientRect().width <= 160)
              return false;
            node.scrollIntoView({block:'center',behavior:'instant'});
            const r = node.getBoundingClientRect();
            const y = r.top + r.height/2;
            return r.right < innerWidth - 15 && y > 100 && y < innerHeight - 60
              && document.elementFromPoint(r.left + 3,y) === node
              && document.elementFromPoint(r.right - 3,y) === node;
          });
          if (!span) return null;
          span.scrollIntoView({block:'center',behavior:'instant'});
          const r = span.getBoundingClientRect();
          return {start:r.left + 2, end:r.right - .2, y:r.top + r.height/2,
            tail:span.textContent.slice(-7),
            source:span.textContent.slice(0,40),
            contentEditable:document.elementFromPoint(r.left+3,r.top+r.height/2)?.outerHTML.slice(0,180)};
        })())""") or "null")
        assert physical and physical["end"] > physical["start"] + 100
        for kind, x, buttons in (("mouseMoved", physical["start"], 0),
                                 ("mousePressed", physical["start"], 1),
                                 ("mouseMoved", physical["end"], 1),
                                 ("mouseReleased", physical["end"], 0)):
            call("Input.dispatchMouseEvent", {
                "type":kind, "x":x, "y":physical["y"], "button":"left",
                "buttons":buttons, "clickCount":1 if kind == "mousePressed" else 0,
            })
        assert evaluate("""window.getSelection()?.toString().includes("""
                        + json.dumps(physical["tail"]) + """)""") is True, {
            "physical": physical,
            "selected": evaluate("window.getSelection()?.toString().slice(-120)"),
            "target": evaluate("""(() => {
              const n = document.elementFromPoint(""" + str(physical["end"]) + ","
                + str(physical["y"]) + """);
              const m = document.elementFromPoint(""" + str(physical["start"]) + ","
                + str(physical["y"]) + """);
              return `${m?.className}:${n?.className}:${n?.textContent?.slice(-60)}:count=${window.getSelection()?.rangeCount}:layer=${getComputedStyle(document.getElementById('inline-text-layer')).userSelect}:at=${document.caretPositionFromPoint?.("""
                + str(physical["start"]) + "," + str(physical["y"]) + """)?.offset}`;
            })()"""),
        }
        evaluate("window.getSelection().removeAllRanges();hideInlineSelection()")
        evaluate("""document.getElementById('inline-notes-layer').style.visibility=''""")
        for _ in range(50):
            if evaluate("document.getElementById('inline-notes-layer').textContent.includes('已有中文译注')"):
                break
            time.sleep(.1)
        assert evaluate("""document.getElementById('inline-notes-layer')
          .textContent.includes('已有中文译注')""") is True
        assert evaluate("""(async () => {
          const source = [...document.querySelectorAll('#inline-text-layer span')]
            .find(span => span.textContent.length >= 4);
          if (!source) return false;
          const range = document.createRange();
          range.setStart(source.firstChild, 0);
          range.setEnd(source.firstChild, Math.min(11, source.firstChild.textContent.length));
          window.getSelection().removeAllRanges();
          window.getSelection().addRange(range);
          const selected = window.getSelection().toString();
          document.getElementById('inline-text-layer').dispatchEvent(
            new PointerEvent('pointerup',{bubbles:true}));
          const fetchOriginal = window.fetch, confirmOriginal = window.confirm;
          const configured = state.translationConfigured, mode = state.translationMode;
          let posted = false;
          try {
            state.translationConfigured = true; state.translationMode = 'local';
            window.confirm = () => true;
            window.fetch = async (url, options) => {
              if (url !== '/api/translate') return fetchOriginal(url, options);
              posted = options?.method === 'POST'
                && JSON.parse(options.body).text === selected;
              return {ok:true,json:async () => ({translation:'变换器',note:'核对 PDF'})};
            };
            await document.getElementById('inline-translate-selection').onclick();
            return posted
              && document.getElementById('inline-notes-layer').textContent.includes('变换器');
          } finally {
            window.fetch = fetchOriginal; window.confirm = confirmOriginal;
            state.translationConfigured = configured; state.translationMode = mode;
          }
        })()""") is True
        assert evaluate("""(() => {
          const layer = document.getElementById('inline-notes-layer');
          const note = [...layer.querySelectorAll('.inline-note')]
            .find(element => element.title.includes('Example source text.'));
          if (!note) return false;
          const handle = note.querySelector('.inline-note-handle');
          const before = note.getBoundingClientRect();
          const highlight = layer.querySelector('.inline-source-highlight');
          const marked = highlight?.getBoundingClientRect();
          const autoId = 'eeeeeeeeeeeeeeee:1:0';
          const pointer = {bubbles:true, pointerId:19, button:0};
          handle.dispatchEvent(new PointerEvent('pointerdown',
            {...pointer, clientX: before.left + 16, clientY: before.top + 8}));
          document.dispatchEvent(new PointerEvent('pointermove',
            {...pointer, clientX: before.left + 66, clientY: before.top + 40}));
          document.dispatchEvent(new PointerEvent('pointerup',
            {...pointer, clientX: before.left + 66, clientY: before.top + 40}));
          const moved = inlineReader.notePositions.get(autoId);
          if (!moved || moved.x <= .04 || moved.y <= .04) return false;
          drawInlineNotes('bbbbbbbbbbbbbb', 1);
          const after = [...layer.querySelectorAll('.inline-note')]
            .find(element => element.title.includes('Example source text.'));
          const now = after?.getBoundingClientRect();
          const stillMarked = layer.querySelector('.inline-source-highlight')
            ?.getBoundingClientRect();
          return !!now && now.left > before.left + 20 && now.top > before.top + 10
            && Math.abs(stillMarked.left - marked.left) < 2
            && Math.abs(stillMarked.top - marked.top) < 2;
        })()""") is True
        assert evaluate("""(() => {
          const note = document.querySelector('#inline-notes-layer .inline-note');
          const content = note?.querySelector('.inline-note-content');
          const resize = note?.querySelector('.inline-note-resize');
          if (!note || !content || !resize) return false;
          content.style.height = '28px';
          content.style.overflowY = 'scroll';
          const before = note.getBoundingClientRect();
          const scrollBefore = content.scrollTop;
          const pdfScrollBefore = document.getElementById('inline-reader').scrollTop;
          const wheel = new WheelEvent('wheel',
            {bubbles:true,deltaY:180,cancelable:true});
          content.dispatchEvent(wheel);
          const scrolled = content.scrollTop > scrollBefore;
          const pdfStayed = wheel.defaultPrevented
            && document.getElementById('inline-reader').scrollTop === pdfScrollBefore;
          // Reaching the bottom must not make the PDF jump either.
          content.scrollTop = content.scrollHeight;
          const atEnd = new WheelEvent('wheel',
            {bubbles:true,deltaY:180,cancelable:true});
          content.dispatchEvent(atEnd);
          const endStopped = atEnd.defaultPrevented
            && document.getElementById('inline-reader').scrollTop === pdfScrollBefore;
          const sizeBefore = {width:before.width,height:before.height};
          const handle = resize.getBoundingClientRect();
          const pointer = {bubbles:true,pointerId:23,button:0};
          resize.dispatchEvent(new PointerEvent('pointerdown',
            {...pointer,clientX:handle.right-2,clientY:handle.bottom-2}));
          document.dispatchEvent(new PointerEvent('pointermove',
            {...pointer,clientX:handle.right+45,clientY:handle.bottom+35}));
          document.dispatchEvent(new PointerEvent('pointerup',
            {...pointer,clientX:handle.right+45,clientY:handle.bottom+35}));
          const after = document.querySelector('#inline-notes-layer .inline-note')
            .getBoundingClientRect();
          const bigger = after.width > sizeBefore.width + 20
            && after.height > sizeBefore.height + 15;
          const latestNote = document.querySelector('#inline-notes-layer .inline-note');
          const grip = latestNote.querySelector('.inline-note-resize').getBoundingClientRect();
          latestNote.querySelector('.inline-note-resize').dispatchEvent(
            new PointerEvent('pointerdown',
              {...pointer,pointerId:24,clientX:grip.right-2,clientY:grip.bottom-2}));
          document.dispatchEvent(new PointerEvent('pointermove',
            {...pointer,pointerId:24,clientX:grip.right-35,clientY:grip.bottom-28}));
          document.dispatchEvent(new PointerEvent('pointerup',
            {...pointer,pointerId:24,clientX:grip.right-35,clientY:grip.bottom-28}));
          const shrunk = document.querySelector('#inline-notes-layer .inline-note')
            .getBoundingClientRect();
          const persistedScroll = document.querySelector(
            '#inline-notes-layer .inline-note-content').scrollTop > 0;
          window.__inlineNoteQa = {scrolled,pdfStayed,endStopped,bigger,
            persistedScroll,
            smallerW:shrunk.width < after.width - 6,
            smallerH:shrunk.height < after.height - 6,
            before:[sizeBefore.width,sizeBefore.height],
            after:[after.width,after.height],
            shrunk:[shrunk.width,shrunk.height]};
          return scrolled && pdfStayed && endStopped && bigger && persistedScroll
            && shrunk.width < after.width - 6 && shrunk.height < after.height - 6;
        })()""") is True, evaluate("""JSON.stringify({detail:window.__inlineNoteQa, latest:(() => {
          const note=document.querySelector('#inline-notes-layer .inline-note');
          const content=note?.querySelector('.inline-note-content');
          return {width:note?.getBoundingClientRect().width,
            height:note?.getBoundingClientRect().height,
            scroll:content?.scrollTop,scrollHeight:content?.scrollHeight,
            clientHeight:content?.clientHeight,
            sizes:[...inlineReader.noteSizes.entries()]};
        })()})""")
        evaluate("document.getElementById('inline-reader').scrollIntoView({block:'start'})")
        image = call("Page.captureScreenshot", {"format": "png"})
        (ROOT / "tests" / "ui_inline_qa.png").write_bytes(
            base64.b64decode(image["data"]))
        assert evaluate("""(() => {
          const closes = [...document.querySelectorAll('#inline-notes-layer .inline-note-close')];
          const marked = document.querySelectorAll('#inline-notes-layer .inline-source-highlight');
          if (closes.length < 2 || marked.length < 2) return false;
          closes.forEach(close => close.click());
          return !document.querySelector('#inline-notes-layer .inline-note')
            && !document.querySelector('#inline-notes-layer .inline-source-highlight');
        })()""") is True
        print("Chrome interactions passed: separate-paper deep link, reference close, preview navigation, review stream, layout and narrow mode")
    finally:
        if connection:
            connection.close()
        process.terminate()
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def main():
    chrome = next((path for path in (
        Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
        Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    ) if path.is_file()), None)
    if chrome is None:
        raise SystemExit("未检测到 Chrome 或 Edge，跳过浏览器截图")
    original = (app.DATA, app.FILES, app.DB_FILE)
    server = None
    with tempfile.TemporaryDirectory(prefix="sourcelab-ui-") as folder:
        app.DATA = Path(folder)
        app.FILES = app.DATA / "uploads"
        app.DB_FILE = app.DATA / "test.sqlite3"
        try:
            app.init_db()
            with app.db() as connection:
                paper_id = "a" * 14
                sample = ROOT.parent / "pdf" / "1706.03762v7.pdf"
                connection.execute(
                    """INSERT INTO papers(id,filename,filepath,title,arxiv_id,version,
                       status,pages,chunks,created_at)
                       VALUES(?,?,?,?,?,?,'ready',15,2,?)""",
                    (paper_id, "sample.pdf", str(sample), "Attention Is All You Need",
                     "1706.03762", 7, app.now()),
                )
                source = "Transformer attention uses GPU acceleration in training."
                row = connection.execute(
                    "INSERT INTO chunks(paper_id,page_no,content) VALUES(?,?,?)",
                    (paper_id, 1, source),
                )
                connection.execute(
                    "INSERT INTO chunks_fts(rowid,paper_id,page_no,content) VALUES(?,?,?,?)",
                    (row.lastrowid, paper_id, 1, source),
                )
                caption = ("Figure 2: Multi-Head Attention diagram in the source PDF.\n"
                           "z = Wx (1)")
                connection.execute(
                    "INSERT INTO chunks(paper_id,page_no,content) VALUES(?,?,?)",
                    (paper_id, 4, caption),
                )
                second = "b" * 14
                connection.execute(
                    """INSERT INTO papers(id,filename,filepath,title,status,pages,chunks,created_at)
                       VALUES(?,?,?,'Comparison PDF','ready',1,1,?)""",
                    (second, "other.pdf", str(sample), app.now()),
                )
                other = "2 Methods\nTransformer GPU architecture."
                row = connection.execute(
                    "INSERT INTO chunks(paper_id,page_no,content) VALUES(?,?,?)",
                    (second, 1, other),
                )
                connection.execute(
                    "INSERT INTO chunks_fts(rowid,paper_id,page_no,content) VALUES(?,?,?,?)",
                    (row.lastrowid, second, 1, other),
                )
                connection.execute(
                    """INSERT INTO translation_jobs
                       (id,paper_id,first_page,last_page,target_language,status,
                        processed_units,total_units,created_at,updated_at)
                       VALUES(?,?,1,1,'zh-CN','completed',1,1,?,?)""",
                    ("e" * 16, second, app.now(), app.now()),
                )
                connection.execute(
                    """INSERT INTO translation_units
                       (job_id,page_no,ordinal,original,translated,bbox_json,source)
                       VALUES(?,1,0,?,?,?,'vector')""",
                    ("e" * 16, "Example source text.", "已有中文译注。" * 55,
                     json.dumps([30, 40, 160, 60])),
                )
            server = ThreadingHTTPServer(("127.0.0.1", 0), SmokeHandler)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/"
            for label, width, height in (
                ("desktop", 1500, 950), ("narrow", 680, 950)
            ):
                screenshot = ROOT / "tests" / f"ui_qa_{label}.png"
                result = subprocess.run([
                    str(chrome), "--headless=new", "--disable-gpu",
                    "--no-first-run", "--no-default-browser-check",
                    f"--user-data-dir={Path(folder) / label}",
                    f"--window-size={width},{height}",
                    "--virtual-time-budget=3000",
                    f"--screenshot={screenshot}", url,
                ], capture_output=True, text=True, encoding="utf-8",
                   errors="replace", timeout=45)
                if result.returncode or not screenshot.is_file() or screenshot.stat().st_size < 1000:
                    raise RuntimeError(
                        f"{label} 浏览器截图失败（退出码 {result.returncode}）："
                        + (result.stderr or "")[-800:]
                    )
                print(f"{label}: {screenshot} ({screenshot.stat().st_size} bytes)")
            check_interactions(chrome, url, folder)
        finally:
            if server is not None:
                server.shutdown()
                server.server_close()
            app.DATA, app.FILES, app.DB_FILE = original


if __name__ == "__main__":
    main()

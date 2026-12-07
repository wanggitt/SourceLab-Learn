// One PDF.js viewport drives both the canvas and text selection layer.
// Never load a PDF document from an arbitrary URL; caller uses the paper ID.
import * as pdfjsLib from "/vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
const loaded = new Map();
let currentTask = null;

async function documentFor(paperId) {
  if (!/^[a-f0-9]{14}$/.test(paperId))
    throw new Error("论文 ID 无效");
  if (!loaded.has(paperId)) {
    const promise = pdfjsLib.getDocument({
      url: `/api/papers/${paperId}/file`,
      cMapUrl: "/vendor/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/vendor/pdfjs/standard_fonts/",
      useSystemFonts: true,
    }).promise;
    loaded.set(paperId, promise);
    promise.catch(() => loaded.delete(paperId));
  }
  return loaded.get(paperId);
}

function clearPage() {
  if (currentTask) {
    currentTask.cancel();
    currentTask = null;
  }
  document.getElementById("inline-text-layer").replaceChildren();
  document.getElementById("inline-page-canvas").hidden = true;
}

async function renderPage(paperId, pageNo, stale) {
  clearPage();
  const pdf = await documentFor(paperId);
  if (stale()) return null;
  if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > pdf.numPages)
    throw new Error("PDF 页码不在文档范围内");
  const page = await pdf.getPage(pageNo);
  if (stale()) return null;
  const shell = document.getElementById("inline-page-shell");
  const canvas = document.getElementById("inline-page-canvas");
  const layer = document.getElementById("inline-text-layer");
  const base = page.getViewport({scale: 1});
  const available = Math.max(180, shell.parentElement.clientWidth - 24);
  const scale = Math.min(
    1.85, 800 / base.width, available / base.width, 2200 / base.height,
  );
  const viewport = page.getViewport({scale});
  // Display is a *single PDF.js viewport*. A high-DPI backing store never
  // affects selection coordinates.
  shell.style.width = `${viewport.width}px`;
  shell.style.height = `${viewport.height}px`;
  layer.style.setProperty("--total-scale-factor", String(scale));
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  canvas.hidden = false;
  layer.replaceChildren();
  const deviceScale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(viewport.width * deviceScale);
  canvas.height = Math.round(viewport.height * deviceScale);
  const ctx = canvas.getContext("2d", {alpha: false});
  const rendering = page.render({
    canvasContext: ctx,
    canvas,
    viewport,
    transform: [deviceScale, 0, 0, deviceScale, 0, 0],
  });
  currentTask = rendering;
  try {
    await rendering.promise;
  } catch (error) {
    if (stale() || error?.name === "RenderingCancelledException") return null;
    throw error;
  } finally {
    if (currentTask === rendering) currentTask = null;
  }
  if (stale()) return null;
  const textContent = await page.getTextContent();
  if (stale()) return null;
  const inkRects = textContent.items.slice(0, 2800).filter(item =>
    item.str?.trim() && item.width > 0 && item.transform).map(item => {
    const matrix = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const height = Math.max(3, Math.abs(item.height * viewport.scale) ||
      Math.hypot(matrix[2], matrix[3]));
    const x = Math.max(0, matrix[4] / viewport.width);
    const y = Math.max(0, (matrix[5] - height) / viewport.height);
    return {x, y, w: Math.max(0, Math.min(1 - x,
      item.width * viewport.scale / viewport.width)),
      h: Math.max(0, Math.min(1 - y, height / viewport.height))};
  }).filter(item => item.w > 0 && item.h > 0);
  let mode = "pdfjs";
  if (textContent.items.some(item => item.str?.trim())) {
    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: textContent,
      container: layer,
      viewport,
    });
    await textLayer.render();
  } else {
    mode = "ocr";
  }
  if (stale()) return null;
  return {
    width: base.width, height: base.height,
    origin: mode,
    inkRects,
    spans: textContent.items.filter(item => item.str?.trim()).length,
    page: pageNo,
  };
}

window.SourceLabPdfJs = Object.freeze({renderPage, clearPage});
window.dispatchEvent(new Event("sourcelab-pdfjs-ready"));

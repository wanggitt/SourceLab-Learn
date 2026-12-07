/* One visible stage at a time: discover first, read after an explicit click. */
(() => {
  "use strict";
  const root = document.body;
  const back = document.createElement("button");
  back.id = "reading-back";
  back.type = "button";
  back.className = "reading-back btn light";
  back.textContent = "← 返回 02 · 发现与筛选";
  const stage = document.createElement("div");
  stage.id = "reading-stage-header";
  stage.className = "reading-stage-header";
  const title = document.createElement("span");
  title.textContent = "03 · 精读与查证";
  stage.append(back, title);
  document.querySelector("#learning-brief")?.before(stage);
  function show(view, scroll = true) {
    const reading = view === "reading";
    root.classList.toggle("product-reading", reading);
    stage.hidden = !reading;
    if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    try { sessionStorage.setItem("sourcelab-view-stage-v1", reading ? "reading" : "discovery"); }
    catch { /* Viewing must work without storage. */ }
  }
  document.querySelector("#product-open-reader")?.addEventListener("click", () => show("reading"));
  back.addEventListener("click", () => show("discovery"));
  document.querySelector("#product-flow")?.addEventListener("click", (event) => {
    const button = event.target.closest?.("button[data-stage]");
    if (button) show(button.dataset.stage);
  });
  // A deep link opens reading; a plain root URL always starts in discovery.
  const deepLink = /^[0-9a-f]{14}$/.test(new URLSearchParams(window.location.search).get("paper") || "");
  show(deepLink ? "reading" : "discovery", false);
  // All upstream panels remain accessible in the reading stage.
})();

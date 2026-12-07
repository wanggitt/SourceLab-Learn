/**
 * Editable, evidence-labeled weekly meeting deck. No AI calls or inferred results.
 *
 * node tools/build_weekly_deck.mjs --input materials.json
 * Optional: --output-dir D:\cz\deliverables
 *
 * Requires @oai/artifact-tool >= 2.7.3. In the bundled Codex runtime it is
 * available locally; this script never downloads packages or reads API keys.
 */
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT), "..");
const require = createRequire(import.meta.url);
const P = {
  ink: "#173C38", secondary: "#46635C", green: "#137C61",
  accent: "#A6DAB8", pale: "#F2F7F3", white: "#FFFFFF",
  line: "#C8DAD0", orange: "#A26926", red: "#9C4242",
};
const ROLE = {observation: "人工观察", question: "待查问题", hypothesis: "待验证假设"};
const LAYOUT = {width: 1280, height: 720};
const transparent = "#00000000";
const line = (fill = transparent, width = 0) => ({style: "solid", fill, width});

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (!["--input", "--output-dir"].includes(argv[index]) || !argv[index + 1])
      throw new Error("用法: node tools/build_weekly_deck.mjs --input materials.json [--output-dir 路径]");
    args[argv[index].slice(2)] = argv[index + 1];
  }
  if (!args.input) throw new Error("必须指定 --input：从一周组会素材面板导出的 JSON");
  return args;
}

function trim(text, max = 150) {
  const str = String(text ?? "").replace(/\s+/g, " ").trim();
  return str.length <= max ? str : str.slice(0, max - 1).trimEnd() + "…";
}

export function validateBrief(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.notes)
    || !Number.isInteger(raw.window_days) || raw.window_days < 1
    || raw.window_days > 30 || raw.notes.length > 200
    || typeof raw.generated_at !== "string"
    || !Number.isFinite(Date.parse(raw.generated_at)))
    throw new Error("组会素材 JSON 结构、时间窗口或记录数无效");
  const valid = [];
  let stale = 0;
  const ids = new Set();
  for (const item of raw.notes) {
    if (!item || typeof item !== "object" || !Number.isSafeInteger(item.id)
      || item.id <= 0 || ids.has(item.id) || !/^[a-f0-9]{14}$/.test(item.paper_id)
      || !Number.isInteger(item.page_no) || item.page_no < 1
      || !/^[a-f0-9]{64}$/.test(item.source_digest)
      || !ROLE[item.kind] || typeof item.title !== "string"
      || !item.title.trim() || item.title.length > 500
      || typeof item.filename !== "string" || item.filename.length > 255
      || typeof item.note !== "string" || item.note.trim().length < 5
      || item.note.length > 1200 || typeof item.created_at !== "string"
      || !Number.isFinite(Date.parse(item.created_at))
      || typeof item.source_valid !== "boolean"
      || typeof item.source_excerpt !== "string")
      throw new Error("组会素材存在无效笔记、页码、来源哈希或时间");
    ids.add(item.id);
    if (!item.source_valid) { stale++; continue; }
    if (!item.source_excerpt.trim() || item.source_excerpt.length > 450)
      throw new Error("有效笔记缺少可检查的索引原文摘要");
    valid.push(item);
  }
  if (!valid.length) throw new Error("没有带有效索引来源的人工笔记：拒绝生成空白或虚构组会 PPT");
  const activity = Array.isArray(raw.activity_counts) ? raw.activity_counts : [];
  if (activity.length > 40 || activity.some(x => !x || typeof x.event_type !== "string"
    || !Number.isSafeInteger(x.count) || x.count < 0))
    throw new Error("操作类型统计无效");
  const paperIds = new Set(valid.map(note => note.paper_id));
  if (paperIds.size > 12)
    throw new Error("一周涉及超过 12 篇论文：请分专题制作，避免生成无法核对的巨型 PPT");
  return {valid: valid.slice(0, 24), stale, omitted: Math.max(0, valid.length - 24),
    activity, generated_at: raw.generated_at, window_days: raw.window_days};
}

export function planSlides(brief) {
  const all = brief.valid;
  const paperIds = [...new Set(all.map(x => x.paper_id))];
  const counts = Object.fromEntries(Object.keys(ROLE).map(key => [
    key, all.filter(item => item.kind === key).length,
  ]));
  const specs = [{kind: "cover", title: "组会 / 一周研究记录",
    claim: "只汇报本周实际保存的人工笔记", paperIds, counts}];
  specs.push({kind: "activity", title: "这一周记录了什么",
    claim: "笔记按观察、问题和假设分开呈现", paperIds, counts});
  for (const pid of paperIds) {
    const notes = all.filter(x => x.paper_id === pid);
    for (let offset = 0; offset < notes.length; offset += 3) {
      specs.push({
        kind: "paper", title: trim(notes[0].title, 78),
        claim: "人工笔记与 PDF 页码一一对应",
        filename: notes[0].filename, notes: notes.slice(offset, offset + 3),
        part: Math.floor(offset / 3) + 1,
      });
    }
  }
  const followups = all.filter(x => x.kind !== "observation");
  if (followups.length) specs.push({kind: "followup", title: "需要进一步核对的问题",
    claim: "这些是人工提出的下一步，不是实验结论", notes: followups.slice(0, 5)});
  specs.push({kind: "provenance", title: "证据与使用边界",
    claim: "索引快照一致 ≠ 原 PDF 已人工确认", notes: all,
    stale: brief.stale, omitted: brief.omitted});
  return specs;
}

function shape(slide, x, y, w, h, fill = transparent, stroke = transparent, border = 0) {
  return slide.shapes.add({
    geometry: "rect", position: {left: x, top: y, width: w, height: h},
    fill, line: line(stroke, border),
  });
}

function text(slide, value, x, y, w, h, opts = {}) {
  const element = shape(slide, x, y, w, h, opts.fill ?? transparent);
  element.text = trim(value, opts.max ?? 1400);
  element.text.typeface = "Microsoft YaHei";
  element.text.fontSize = opts.size ?? 22;
  element.text.color = opts.color ?? P.ink;
  element.text.bold = Boolean(opts.bold);
  element.text.alignment = opts.align ?? "left";
  element.text.verticalAlignment = opts.valign ?? "middle";
  element.text.insets = {left: 0, right: 0, top: 0, bottom: 0};
  return element;
}

function base(slide, ctx, spec, index, total) {
  slide.background.fill = P.white;
  shape(slide, 0, 0, 1280, 11, P.green);
  text(slide, "SOURCELAB   /   GROUP MEETING   /   HUMAN NOTES",
    62, 29, 1030, 25, {size: 13, color: P.green, bold: true});
  text(slide, spec.claim, 62, 73, 1126, 57, {size: 31, bold: true, max: 140});
  shape(slide, 62, 651, 1156, 1, P.line);
  text(slide, `人工笔记｜非自动语义认证   •   ${index + 1} / ${total}`,
    62, 668, 1138, 22, {size: 12, color: P.secondary});
}

function miniHeader(slide, label, x, y, w) {
  text(slide, label, x, y, w, 27, {size: 15, bold: true, color: P.green});
}

function sourceFooter(slide, notes) {
  const unique = [...new Set(notes.map(n => `p.${n.page_no}`))];
  text(slide, `本页源 PDF 物理页：${unique.join(" · ")}`,
    62, 614, 1145, 23, {size: 12, color: P.secondary});
}

export function buildSlide(presentation, ctx, spec, index, total, brief) {
  const slide = presentation.slides.add();
  base(slide, ctx, spec, index, total);
  if (spec.kind === "cover") {
    shape(slide, 62, 162, 700, 369, P.pale);
    text(slide, "这份演示只整理实际保存的人工记录。",
      94, 196, 608, 80, {size: 32, bold: true, max: 90});
    text(slide, `最近 ${brief.window_days} 天 · 生成于 ${trim(brief.generated_at, 28)}`,
      94, 316, 618, 35, {size: 18, color: P.secondary});
    text(slide, "论文结论、实验效果和新颖性均未由此自动验证。",
      94, 405, 594, 62, {size: 21, color: P.orange, max: 82});
    miniHeader(slide, "本周有效索引笔记", 803, 186, 370);
    text(slide, String(brief.valid.length), 800, 214, 350, 126,
      {size: 90, color: P.green, bold: true});
    miniHeader(slide, `来自 ${spec.paperIds.length} 篇本机论文`, 803, 373, 374);
    text(slide, "编辑本 PPT 前，请逐条核对 PDF 原页。",
      803, 414, 350, 65, {size: 19, color: P.secondary});
  } else if (spec.kind === "activity") {
    const values = Object.entries(ROLE);
    for (let k = 0; k < values.length; k++) {
      const [role, label] = values[k];
      const y = 190 + k * 123;
      miniHeader(slide, label, 90, y, 210);
      shape(slide, 280, y + 3, 730, 33, P.pale);
      if (spec.counts[role]) shape(slide, 280, y + 3,
        730 * spec.counts[role] / brief.valid.length, 33,
        role === "observation" ? P.green : role === "question" ? P.orange : P.ink);
      text(slide, String(spec.counts[role]), 1032, y - 4, 108, 45,
        {size: 28, bold: true});
    }
    text(slide, "统计口径 = 本机人工保存的有效索引笔记；不是模型准确率或实验结果。",
      92, 575, 1070, 32, {size: 16, color: P.secondary});
  } else if (spec.kind === "paper") {
    text(slide, `${spec.title}${spec.part > 1 ? `  / ${spec.part}` : ""}`,
      62, 145, 1100, 33, {size: 21, bold: true});
    text(slide, `本页来源：${trim(spec.filename, 68)} · PDF 原页需要人工打开核对`,
      62, 184, 1090, 20, {size: 12, color: P.secondary});
    spec.notes.forEach((item, idx) => {
      const y = 216 + idx * 125;
      shape(slide, 62, y, 1144, 108, idx % 2 ? P.white : P.pale);
      shape(slide, 62, y, 5, 108, P.green);
      text(slide, `${ROLE[item.kind]}    ·    PDF p.${item.page_no}    ·    人工记录 #${item.id}`,
        82, y + 9, 1110, 27, {size: 15, color: P.green, bold: true});
      text(slide, trim(item.note, 130), 82, y + 37, 1082, 40,
        {size: 18, max: 135});
      text(slide, `原文索引片段：${trim(item.source_excerpt, 148)}`,
        82, y + 79, 1090, 22, {size: 11, color: P.secondary, max: 154});
    });
    sourceFooter(slide, spec.notes);
  } else if (spec.kind === "followup") {
    spec.notes.forEach((item, idx) => {
      const y = 168 + idx * 79;
      text(slide, `${idx + 1}.  ${trim(item.note, 125)}`,
        80, y, 1070, 40, {size: 18, max: 130});
      text(slide, `${trim(item.title, 45)} · PDF p.${item.page_no} · ${ROLE[item.kind]}`,
        100, y + 43, 1050, 25, {size: 12, color: P.secondary});
      shape(slide, 80, y + 74, 1100, 1, P.line);
    });
  } else {
    miniHeader(slide, "证据链", 76, 164, 270);
    text(slide, "人工记录 → 本机索引文本 SHA-256 → PDF 物理页 → 人工复核",
      76, 202, 1100, 52, {size: 22, bold: true});
    shape(slide, 76, 284, 1120, 1, P.line);
    text(slide, `有效笔记 ${brief.valid.length} · 旧索引已变 ${brief.stale} · 超出展示上限 ${brief.omitted}`,
      76, 307, 1090, 50, {size: 22, color: brief.stale ? P.orange : P.ink});
    text(slide, "索引摘要不保证 OCR 正确或论文观点真实。不得把人工假设写成已获实验证实。",
      76, 393, 1040, 67, {size: 22, max: 98});
    text(slide, "每条笔记所在论文页码见前文；完整记录及快照哈希见组会素材 JSON。",
      76, 526, 1100, 42, {size: 17, color: P.secondary});
  }
  return slide;
}

async function resolveArtifact() {
  const direct = process.env.SOURCELAB_ARTIFACT_TOOL_DIR;
  const runtime = path.join(os.homedir(), ".cache", "codex-runtimes",
    "codex-primary-runtime", "dependencies", "node", "node_modules", "@oai", "artifact-tool");
  const candidates = [
    direct, path.join(ROOT, "node_modules", "@oai", "artifact-tool"), runtime,
  ].filter(Boolean);
  for (const dir of candidates) {
    const file = path.join(dir, "package.json");
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(await fs.readFile(file, "utf8"));
    if (pkg.name !== "@oai/artifact-tool") continue;
    const numbers = String(pkg.version).split(".").map(Number);
    if (numbers[0] < 2 || numbers[0] === 2
      && (numbers[1] < 7 || numbers[1] === 7 && numbers[2] < 3))
      throw new Error("@oai/artifact-tool 需 ≥ 2.7.3");
    return import(pathToFileURL(path.join(dir, "dist", "artifact_tool.mjs")).href);
  }
  throw new Error("缺少 @oai/artifact-tool 2.7.3+；仅可用 JSON 素材，不伪称 PPTX 已生成");
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), {recursive: true});
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

async function main(argv) {
  const args = parseArgs(argv);
  const input = path.resolve(args.input);
  if ((await fs.stat(input)).size > 300_000) throw new Error("素材 JSON 超过 300 KB");
  const brief = validateBrief(JSON.parse(
    (await fs.readFile(input, "utf8")).replace(/^\uFEFF/, "")
  ));
  const artifact = await resolveArtifact();
  const threadId = process.env.CODEX_THREAD_ID || `manual-${Date.now()}-${randomUUID().slice(0, 6)}`;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(threadId)) throw new Error("工作目录 ID 无效");
  const workspace = path.join(ROOT, "outputs", threadId, "presentations", "weekly-research");
  const output = args["output-dir"] ? path.resolve(args["output-dir"]) : path.join(workspace, "output");
  await fs.mkdir(workspace, {recursive: true});
  await fs.mkdir(output, {recursive: true});
  const slides = planSlides(brief);
  const qaDir = path.join(workspace, "qa");
  await fs.mkdir(qaDir, {recursive: true});
  const sourceNotes = `来源：用户导出的本机组会 JSON (${input})\n有效条目 ${brief.valid.length}，`
    + `失效 ${brief.stale}，未展示 ${brief.omitted}。\n`
    + "每个信息点都来自人工输入，索引哈希仅证明源片段未变，不证明 PDF 原文语义。\n"
    + "未嵌入徽标、外部图像、未做实验结果或第三方统计。\n";
  await fs.writeFile(path.join(workspace, "source-notes.txt"), sourceNotes, "utf8");
  await fs.writeFile(path.join(workspace, "claim-spine.txt"),
    slides.map((s, i) => `${i + 1}. ${s.claim} | ${s.kind} | PDF evidence or human log`).join("\n"),
    "utf8");
  await fs.writeFile(path.join(workspace, "design-system.txt"),
    "Engineering platform, human research notebook. 16:9; ink/green, light source rails; native editable text/shapes. No invented branding or scientific metrics.",
    "utf8");
  await fs.writeFile(path.join(workspace, "reference-audit.txt"),
    "未提供参考 PPT；只使用本地人工笔记、标题、索引证据摘录及 PDF 物理页；不引入外部身份资产。\n",
    "utf8");
  await fs.writeFile(path.join(workspace, "contact-sheet-plan.txt"),
    slides.map((spec, index) => `${index + 1}. ${spec.kind} | ${spec.claim}`).join("\n"),
    "utf8");
  const presentation = artifact.Presentation.create({slideSize: LAYOUT});
  const previews = [];
  for (let i = 0; i < slides.length; i++) {
    const slide = buildSlide(presentation, {}, slides[i], i, slides.length, brief);
    const preview = await presentation.export({slide, format: "png", scale: 0.8});
    const target = path.join(workspace, "preview", `slide-${String(i + 1).padStart(2, "0")}.png`);
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.writeFile(target, Buffer.from(await preview.arrayBuffer()));
    previews.push(target);
    try {
      const layout = await presentation.export({slide, format: "layout"});
      await fs.writeFile(path.join(qaDir, `slide-${String(i + 1).padStart(2, "0")}.layout.json`),
        await layout.text(), "utf8");
    } catch (error) {
      await fs.writeFile(path.join(qaDir, `slide-${String(i + 1).padStart(2, "0")}.layout-error.txt`),
        String(error?.message || error), "utf8");
    }
  }
  const ppt = await artifact.PresentationFile.exportPptx(presentation);
  const target = path.join(output, "SourceLab-一周组会-可编辑.pptx");
  await ppt.save(target);
  const stat = await fs.stat(target);
  if (stat.size < 5000 || previews.some(x => !existsSync(x)))
    throw new Error("PPTX 导出或逐页渲染验收失败");
  await writeJson(path.join(qaDir, "render-check.json"),
    {slides: slides.length, previewCount: previews.length,
      bytes: stat.size, validNotes: brief.valid.length, staleNotes: brief.stale});
  await fs.writeFile(path.join(qaDir, "comeback-scorecard.txt"),
    "工程技术/学术记录版；每页可编辑，覆盖原始 PDF 页码；已逐页渲染、无需模型调用。\n"
    + "此自动检查未完成人工视觉评分；正式答辩前需审查每页排版、溢出和原文来源。\n"
    + "完整审查清单：每个数值来自人工笔记数量或页码；图表只呈现这组数据；无未经核实的 logo、学术指标、结果或新颖性结论。\n",
    "utf8");
  if (process.env.SOURCELAB_PPTX_EPHEMERAL === "1") {
    const root = await fs.realpath(path.join(ROOT, "outputs"));
    const actual = await fs.realpath(workspace);
    const exported = await fs.realpath(output);
    const relation = path.relative(root, actual);
    const expected = path.join(threadId, "presentations", "weekly-research");
    const outputRelation = path.relative(actual, exported);
    if (relation !== expected || !path.isAbsolute(actual)
      || outputRelation === ""
      || (!path.isAbsolute(outputRelation) && !outputRelation.startsWith(".."))) {
      throw new Error("临时幻灯片清理路径未通过边界检查");
    }
    // All scratch was created by this one process under its random request ID.
    // Never traverse/clean the user-selected output directory.
    await fs.rm(actual, {recursive: true, force: true});
  }
  console.log(JSON.stringify({
    pptx: target, slides: slides.length, notes: brief.valid.length,
    stale_excluded: brief.stale, truncated: brief.omitted,
    previews: path.join(workspace, "preview"),
  }, null, 2));
}

if (path.resolve(process.argv[1] || "") === path.resolve(SCRIPT)) {
  main(process.argv.slice(2)).catch(error => {
    console.error("组会 PPTX 未生成：", error.message || error);
    process.exitCode = 1;
  });
}

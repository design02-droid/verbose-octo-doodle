/* Hansagreen BOQ Analyzer – page logic */
const $ = id => document.getElementById(id);
const E = window.HGEngine;
const M = window.HGMatch;
let history = [], datasheets = [];   // approved/rejected decisions (shared db) and extracted datasheets
let DATA = null, CAT_TEXT = "", sample = null, downloads = null;
let docs = [];                // {id,name,kind,text,images[],info}
let digest = { fittings: [], rooms: [], general: [], excluded: [], heights: [] };
let boqLines = [];            // consolidated fixtures to quote (luminaires + emergency)
let phase1 = { customer: "", project: "" };
let fixtures = [], exitInfo = null, removedItems = [];   // full consolidated list, exit-light summary, removed non-lighting items
let clientRows = [];          // every original client BOQ line, in the client's order (expanded back after review)
let result = null, isExample = true, rooms = [], ctl = null;
let useEst = true;

/* ---------------- prompts ---------------- */
const RULES = `You are a senior technical sales engineer at Hansagreen LED (UAE/KSA). You propose ONE Hansagreen catalogue product for every lighting line of a client BOQ.

MATCHING
- Use ONLY products from the catalogue. Never invent a model, code, wattage family or spec.
- Priority: product type & mounting -> IP rating (equal or higher is fine; lower = Deviation) -> lumen output / wattage -> dimensions (nearest; e.g. downlight cut-out, panel size, length) -> CCT, CRI, control, other details.
- Lumens = power x catalogue efficacy range, e.g. 50W x 134-144 lm/W = 6,700-7,200 lm.
- Wattage may be customised to hit the required lumens/wattage, only within that model family's range (family max = highest wattage listed for that model). Write "45W (customised)". Above the family max, choose a bigger family.
- When the specification documents give more detail for a BOQ line (flux, efficacy, IP, IK, CRI, UGR, size, control, emergency), use it.
- CCT: client's value if given; otherwise "3000K / 4000K / 6500K (TBC)".
- Driver: "TBC" unless the client names one. Body finish: the client's colour as stated; otherwise "TBC". Beam angle: as stated; otherwise "TBC".
- Control: DALI in spec -> "DALI Dimmable"; phase/triac as stated; otherwise "On/Off".
- Light source Bridgelux; 5 Years Warranty.
- Emergency versions: Hansagreen supplies 3-hour self-test emergency kits -> Complied; extra = "+ 3-hour emergency kit, self-test"; product may say "As item <sn>" in remarks.
- Not in our range (poles, brackets, ATEX fittings, exit signs, aircraft warning lights, separate controls/sensors, cabling, design services): status "Excluded", product_type = item kind in capitals, model = "Not in our product range", remarks "By others."
- Luminaire exclusions go in "extra", e.g. "Excluding pole and bracket".
- Never claim values the catalogue does not state (CRI, IK, surge, 60Hz, UGR, material, certificates): put "to confirm" in remarks.

STATUS: "Complied" (meets every stated parameter; confirm-points may be in remarks) | "Deviation" (a stated parameter not met; say which, e.g. "Efficacy 90-100 vs >=110 lm/W") | "To Confirm" (needs client info) | "Excluded".
QUANTITIES: copy qty and unit exactly from the BOQ; blank or missing -> "TBC".
ASSUMPTIONS: never ask the user questions. Where information is missing or conflicting, make the most reasonable professional assumption, apply it, and state it briefly in "assumptions" (e.g. "TYPE-B: CCT not specified – offered 3000K / 4000K / 6500K (TBC)").
STYLE: remarks 1-3 short lines starting with lumen output when relevant. type_area: BOQ ref/type on line 1, area/location on line 2. requirement: key client specs, short.`;

const ITEM_SHAPE = `{"sn":"1.9.1","type_area":"600x600 Panel\\nControl room","requirement":"4100-4500 lm, <=40W, CRI>=90, DALI","qty":"TBC","unit":"Nos.","status":"Complied|Deviation|To confirm|Excluded","product_type":"LED 60x60 PANEL LIGHT","model":"CIELO","model_no":"CIO-6060-44","power":"45W (customised)","efficacy":"90-100 lm/W","control":"DALI Dimmable","cct":"4000K","finish":"White","ip":"IP44","size":"L597 x W597 x H27 mm","extra":"","remarks":"4,050-4,500 lm. Efficacy 90-100 vs >=120 lm/W."}`;

function catBlock() { return `HANSAGREEN CATALOGUE (type | model | power | efficacy | IP | size | code):\n${CAT_TEXT}`; }
function digestText(maxLen = 60000) {
  const d = { fittings: digest.fittings, general: digest.general, excluded_scope: digest.excluded, heights: digest.heights };
  let s = JSON.stringify(d);
  if (s.length > maxLen) s = s.slice(0, maxLen) + "…";
  return s;
}

/* ---------------- helpers ---------------- */
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const norm = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function findCat(it) {
  if (!DATA) return null;
  const strip = x => norm(x).replace(/(3000|4000|6500|XXXX)K$/, "");
  const code = strip(it.model_no);
  if (code) {
    const mm = norm(it.model);
    let hit = DATA.catalogue.find(c => strip(c.c) === code && norm(c.m) === mm) || DATA.catalogue.find(c => strip(c.c) === code);
    if (!hit) hit = DATA.catalogue.find(c => code.startsWith(strip(c.c)) || strip(c.c).startsWith(code));
    if (hit) return hit;
  }
  const m = norm(it.model);
  return m ? DATA.catalogue.find(c => norm(c.m) === m) : null;
}
const imgPicked = it => it && it.imgFor && it.imgFor === `${it.model}|${it.model_no}` ? (it.imgData || (it.imgCat && DATA.thumbs[it.imgCat]) || null) : null;     // picture chosen by the user for this line (25 Nov)
const thumbFor = it => { const p = imgPicked(it); if (p) return p; const c = findCat(it); return c && DATA.thumbs[c.i] ? DATA.thumbs[c.i] : null; };
const isProduct = it => it.status !== "Excluded" && it.model && !/not in our/i.test(it.model);
// ADQCC-approved line: name carries "- ADQCC APPROVED" (Lighting Design, 24 Nov 2026)
function modelLabel(it) { return it && it.model ? it.model + (it.adq ? " - ADQCC APPROVED" : it.adqNot ? " - ADQCC NOT APPROVED" : "") : ""; }
function specLines(it) {
  if (it.acc) return String(it.accLines || "").split("\n").filter(Boolean).concat(it.size ? ["Size: " + it.size] : [], it.warranty ? [it.warranty] : []);     // profile / driver row: only what the team wrote
  return [["Power", it.power], ["Light source", it.chip || "Bridgelux"], ["Luminaire efficacy", it.efficacy], ["Driver", it.driver || "TBC"], ["Control", it.control],
    ["CCT", it.cct], ["CRI", it.cri ? String(it.cri).replace(/^CRI\s*/i, "") : ""], ["Body finish", it.finish], ["IP rating", it.ip], ["Size", it.size]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).concat(it.scope ? String(it.scope).split("\n") : [], [it.warranty || "5 Years Warranty"]);
}
function setStatus(t, err) { $("status").textContent = t; $("status").className = "status" + (err ? " err" : ""); }
function addMsg(kind, text) { if (kind !== "me") setStatus(text, kind === "sys"); return { remove() {} }; }
function errText(e) { return errText0(e) + (e?.code && e.code !== "cancelled" ? ` [${e.code}]` : ""); }
function errText0(e) {
  return ({ not_granted: "Claude access was not allowed for this page – reload the page, press Proceed again and tap Allow when Claude asks.", rate_limited: "Your Claude usage limit is reached or Claude is busy (each person uses their own Claude plan). Try again in a few minutes.",
    invalid_json: "Claude's answer could not be read.", prompt_too_large: "This part is too large for one pass.", image_rejected: "An image could not be read.",
    session_expired: "Please sign in to Claude again.", refused: "Claude declined this request.", cancelled: "Stopped." })[e?.code] || "Something went wrong talking to Claude.";
}
async function askJSON(prompt, opts = {}) {
  const o = { signal: ctl?.signal, modelTier: opts.tier || "default", cache: false };
  if (opts.images && opts.images.length) o.images = opts.images;
  try { return await sample.json(prompt, o); }
  catch (e) {
    if (e?.code === "invalid_json" || e?.code === "upstream_error") {     // one manual-style retry for unreadable / transient answers
      return await sample.json(prompt + "\n\nIMPORTANT: reply with valid JSON only, keep text fields short.", o);
    }
    throw e;
  }
}

/* ---------------- steps UI ---------------- */
const STEPS = [["read", "Read files"], ["digest", "Read specifications & room requirements"], ["boq", "Identify & consolidate light fixtures"], ["match", "Compare with DATABOOK"], ["rooms", "Estimate quantities"]];
function stepUI(active, detail, done = []) {
  if ((active === "match" || active === "rooms") && $("status2")) setStatus2((active === "match" ? "Comparing with DATABOOK – " : "Estimating quantities – ") + (detail || ""));
  $("steps").innerHTML = STEPS.map(([k, label]) => {
    const st = done.includes(k) ? "done" : k === active ? "run" : "wait";
    return `<li class="st-${st}"><span>${st === "done" ? "✓" : st === "run" ? "●" : "○"}</span>${label}${k === active && detail ? ` <em>${esc(detail)}</em>` : ""}</li>`;
  }).join("");
}

/* ---------------- files ---------------- */
/* a new upload after a consolidation starts a clean BOQ: earlier PDFs, pictures and fixtures are never mixed in (Manu, 10 Dec 2026) */
function freshIntake() {
  if (!docs.some(d => d.used)) return false;
  docs = []; visImgs = {}; fixtures = []; boqLines = []; clientRows = []; rooms = []; exitInfo = null; removedItems = [];
  digest = { fittings: [], rooms: [], general: [], excluded: [], heights: [] };
  result = null; isExample = true; projectNo = null; lastImgSig = ""; window.HGloadedAt = null;
  try { $("projNo").hidden = true; renderFixtures(); } catch (e) {}
  try { ["secFix", "secProp", "secPrev", "secQt"].forEach(id => { const el = $(id); if (el) el.hidden = true; }); } catch (e) {}
  try { setStatus2(""); } catch (e) {}
  setTimeout(() => setStatus("New BOQ started: earlier files were cleared, so only the files you add now are consolidated. The earlier project stays saved in Projects."), 0);
  return true;
}
async function addFiles(list) {
  freshIntake();
  for (const f of list) {
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(await f.arrayBuffer());
      const entries = Object.values(zip.files).filter(z => !z.dir && !/__MACOSX|\/\.|^\./.test(z.name));
      for (const z of entries) {
        const buf = await z.async("arraybuffer"); const nm = z.name.split("/").pop();
        const type = /\.png$/i.test(nm) ? "image/png" : /\.jpe?g$/i.test(nm) ? "image/jpeg" : /\.webp$/i.test(nm) ? "image/webp" : "";
        await addOne(new File([buf], nm, { type }));
      }
    } else await addOne(f);
  }
  renderDocs();
}
async function addOne(f) {
  const d = { id: Math.random().toString(36).slice(2), name: f.name, kind: "spec", text: "", images: [], info: "Reading…", bytes: f.size || 0 };
  docs.push(d); renderDocs();
  try {
    const n = f.name.toLowerCase(), buf = await f.arrayBuffer();
    if (/\.(dwg|dxf|rvt|ifc|skp)$/.test(n)) { d.info = "Drawing file – cannot be read here. Export it to PDF and add the PDF."; }
    else if (/\.(xlsx|xls|csv)$/.test(n)) {
      const wb = XLSX.read(buf, { type: "array" });
      d.text = wb.SheetNames.map(s => { const csv = XLSX.utils.sheet_to_csv(wb.Sheets[s], { blankrows: false }).split("\n").filter(l => l.replace(/,/g, "").trim()).join("\n"); return csv ? `=== Sheet: ${s} ===\n${csv}` : ""; }).filter(Boolean).join("\n\n");
      d.info = `${wb.SheetNames.length} sheet(s), ${d.text.split("\n").length} rows`;
      if (/\.xlsx$/.test(n)) { d.rowImages = await xlsxRowImages(buf, wb); if (d.rowImages.length) d.info += `, ${d.rowImages.length} picture(s)`; }
    } else if (n.endsWith(".pdf")) {
      d.pdfBuf = buf.slice(0);
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise; const parts = []; d.pages = pdf.numPages;
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p), tc = await page.getTextContent(), lines = {};
        tc.items.forEach(i => { const y = Math.round(i.transform[5] / 3); (lines[y] ||= []).push([i.transform[4], i.str]); });
        parts.push(`=== Page ${p} ===\n` + Object.keys(lines).sort((a, b) => b - a).map(y => lines[y].sort((a, b) => a[0] - b[0]).map(x => x[1]).join("  ").trim()).filter(Boolean).join("\n"));
      }
      d.text = parts.join("\n\n");
      if (d.text.replace(/=== Page \d+ ===/g, "").trim().length < 40 * pdf.numPages) {     // scanned / drawing PDF
        d.text = ""; const max = Math.min(pdf.numPages, 30);
        for (let p = 1; p <= max; p++) {
          const page = await pdf.getPage(p), vp = page.getViewport({ scale: max > 8 ? 1.5 : 2 }), cv = document.createElement("canvas");
          cv.width = vp.width; cv.height = vp.height;
          await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
          d.images.push(await new Promise(res => cv.toBlob(res, "image/png")));
        }
        d.info = `${pdf.numPages} page(s), no text – ${d.images.length} page image(s) will be read`;
      } else d.info = `${pdf.numPages} page(s) of text`;
    } else if (/^image\//.test(f.type) || /\.(png|jpe?g|webp)$/.test(n)) { d.images = [f]; d.info = "Image"; }
    else if (/\.(txt|eml|md)$/.test(n) || f.type === "text/plain") { d.text = new TextDecoder().decode(buf); d.info = `${d.text.split("\n").filter(l => l.trim()).length} line(s) of text`; }
    else d.info = "Unsupported file type – skipped";
    d.kind = (!d.text && !d.images.length) ? "skip" : E.classify(f.name, d.text, d.images.length > 0);
  } catch (e) { d.info = "Could not read this file"; d.kind = "skip"; }
}
/* pasted text, snips and photos */
let pasteN = 0;
function addTextDoc(text, kind = "boq", name) {
  text = String(text || "").replace(/\r/g, "").trim(); if (!text) return null;
  freshIntake();
  const lines = text.split("\n").filter(l => l.trim()).length;
  const d = { id: Math.random().toString(36).slice(2), name: name || `Pasted text ${++pasteN}`, kind, text: "=== Pasted text ===\n" + text, images: [], info: `${lines} line(s) of text` };
  docs.push(d); renderDocs(); return d;
}
async function addImageFiles(files, label = "Snip") {
  freshIntake();
  for (const f of files) {
    const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
    const file = f.name && !/^image\.\w+$/.test(f.name) ? f : new File([f], `${label} ${++pasteN}.${ext}`, { type: f.type || "image/png" });
    await addOne(file); const d = docs[docs.length - 1]; if (d && d.kind !== "skip") d.kind = "boq";
  }
  renderDocs();
}
async function pdfImages(d, max = 30) {
  if (d.images.length || !d.pdfBuf) return;
  const pdf = await pdfjsLib.getDocument({ data: d.pdfBuf.slice(0) }).promise;
  const n = Math.min(pdf.numPages, max);
  for (let p = 1; p <= n; p++) {
    const page = await pdf.getPage(p), vp = page.getViewport({ scale: n > 8 ? 1.5 : 2 }), cv = document.createElement("canvas");
    cv.width = vp.width; cv.height = vp.height;
    await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    d.images.push(await new Promise(res => cv.toBlob(res, "image/png")));
  }
}
let visImgs = {};
/* pages worth reading as pictures: pages with images (fitting photos, spec tables pasted as pictures) or with little text */
async function pdfVisualPages(d, max = 24) {
  const pdf = await pdfjsLib.getDocument({ data: d.pdfBuf.slice(0) }).promise; d.pages = pdf.numPages;
  const OPS = pdfjsLib.OPS, imgOps = new Set([OPS.paintImageXObject, OPS.paintJpegXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].filter(x => x !== undefined));
  const texts = String(d.text || "").split(/=== Page (\d+) ===/), byNo = {}; for (let i = 1; i < texts.length; i += 2) byNo[+texts[i]] = texts[i + 1] || "";
  const out = [];
  for (let p = 1; p <= pdf.numPages && out.length < max; p++) {
    const page = await pdf.getPage(p); let hasImg = false;
    try { const ol = await page.getOperatorList(); hasImg = ol.fnArray.some(f => imgOps.has(f)); } catch (e) {}
    const txt = (byNo[p] || "").trim();
    if (!hasImg && txt.length > 1500) continue;     // plain text page – already read word by word
    const vp = page.getViewport({ scale: 1.6 }), cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
    await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    out.push({ no: p, text: txt, blob: await new Promise(res => cv.toBlob(res, "image/jpeg", 0.85)) });
  }
  return out;
}
async function cropPage(blob, box) {
  const bm = await createImageBitmap(blob), W = bm.width, H = bm.height;
  const [l, t, r, b] = box.map(v => Math.max(0, Math.min(1000, +v)) / 1000), sx = l * W, sy = t * H, sw = (r - l) * W, sh = (b - t) * H;
  if (sw < 12 || sh < 12) return "";
  const k = Math.min(1, 320 / Math.max(sw, sh)), cv = document.createElement("canvas"); cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
  const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bm, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/jpeg", 0.82).split(",")[1];
}
function renderDocs() {
  $("doclist").innerHTML = docs.map(d => `<div class="filechip"><select data-id="${d.id}" aria-label="Role of ${esc(d.name)}">
      ${[["boq", "BOQ / schedule"], ["spec", "Specification"], ["drawing", "Drawing / plan"], ["skip", "Skip"]].map(([v, l]) => `<option value="${v}" ${d.kind === v ? "selected" : ""}>${l}</option>`).join("")}
    </select><b>${esc(d.name)}</b><small>${esc(d.info)}</small><button class="x" data-del="${d.id}" aria-label="Remove ${esc(d.name)}">×</button></div>`).join("");
  $("doclist").querySelectorAll("select").forEach(s => s.onchange = () => { docs.find(d => d.id === s.dataset.id).kind = s.value; checkReady(); });
  $("doclist").querySelectorAll("[data-del]").forEach(b => b.onclick = () => { docs = docs.filter(d => d.id !== b.dataset.del); renderDocs(); });
  checkReady();
}
function fileWarnings() {
  const w = [];
  for (const d of docs) {
    const n = d.name.toLowerCase();
    if (d.kind === "spec" && /plan|layout|level|drawing|elevation|section|floor/.test(n)) w.push(`"${d.name}" looks like a drawing but is tagged Specification.`);
    if (d.kind === "spec" && !d.text && d.images.length) w.push(`"${d.name}" has no text (scan or drawing) – tag it Drawing / plan, or BOQ if it is the schedule.`);
    if (d.kind === "boq" && /spec|requirement|annex/.test(n)) w.push(`"${d.name}" is tagged BOQ but its name suggests a specification.`);
    if (d.kind === "drawing" && d.text && d.text.length > 20000 && !/plan|layout|level|drawing/.test(n)) w.push(`"${d.name}" has a lot of text – is it really a drawing?`);
    if (/\.(dwg|dxf|rvt)$/.test(n)) w.push(`"${d.name}" cannot be read – export it to PDF and add the PDF.`);
  }
  return w;
}
function checkReady(keepErr) {
  const warn = fileWarnings();
  $("warns").innerHTML = warn.map(t => `<li>${esc(t)}</li>`).join("");
  $("warns").hidden = !warn.length;
  const hasBoq = docs.some(d => d.kind !== "skip");
  $("analyze").disabled = !sample || !hasBoq || docs.some(d => d.info === "Reading…");
  if ($("status").classList.contains("err") && keepErr) return;          // keep the error from the last run visible
  setStatus(!docs.length ? "" : !hasBoq ? "Add a readable BOQ, schedule, legend or drawing." : !sample ? "Claude cannot run in this view. If the link is shared as Public, Claude is switched off for everyone – the owner should open Share and change it to the organisation or named people, then reload." : "Ready. Press Consolidate fixtures.");
}

/* ---------------- pipeline ---------------- */
const REQ_SHAPE = `{"sn":"","fixture_type":"one of: ${M.TYPE_KEYS.join(", ")} – or empty if none fits","mounting":"recessed|surface|pendant|suspended|wall|track|pole|bracket|ground|inground|profile|",
"watt":number|null,"watt_op":"max|min|eq","per_metre":true|false,"not_in_range":"","lumen":number|null,"lumen_min":number|null,"lumen_max":number|null,"efficacy_min":number|null,"ip":"IP65|","ik":number|null,"cct":[4000],"cri_min":number|null,"ugr_max":number|null,
"dim_L":number|null,"dim_W":number|null,"dim_H":number|null,"dim_D":number|null,"cutout_min":number|null,"cutout_max":number|null,"beam":number|null,"control":"DALI|DALI-2|phase|triac|on/off|...","finish":"",
"emergency":{"required":true|false,"type":"maintained|non-maintained|self-test|central battery|separate fitting|","duration_h":number|null,"battery":"","em_lumen":number|null,"self_test":true|false|null},
"missing":["key data not stated, e.g. lumen output"],"conflicts":["contradictions, e.g. BOQ says 40W but spec says 60W"]}
HOUSE RULE: when title and description (or BOQ and spec) give different wattages, put the HIGHER wattage in "watt" (e.g. title 30-40W, description 50W → 50) and note it in "conflicts".`;
/* "as L1" / "same as TYPE-A" lines take the parameters of the referenced type when they state none themselves */
const reqByType = {};
const filled = v => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);
function inheritReq(l, raw, assumptions) {
  const ref = String(l.description || "").split(" – ")[0].trim();
  const m = String(l.description || "").match(/\b(?:as|same as|similar to|identical to)\s+(?:type\s+)?([A-Z]{1,5}[- ]?\d+[A-Z]?)\b/i);
  const base = m ? reqByType[norm(m[1])] : null;
  let out = raw;
  if (base && !filled(raw.watt) && !filled(raw.lumen) && !filled(raw.lumen_min)) {
    out = { ...base };
    Object.keys(raw).forEach(k => { if (filled(raw[k]) && k !== "missing") out[k] = raw[k]; });
    out.emergency = raw.emergency && raw.emergency.required ? raw.emergency : (raw.emergency || base.emergency);
    out.missing = (raw.missing || []).filter(x => !/lumen|watt|output|power/i.test(x));
    out.sn = raw.sn ?? l.sn;
    assumptions.push(`Line ${l.sn} is described "${m[0]}" – it takes the parameters of ${m[1]} plus its own differences.`);
  }
  if (ref && ref.length <= 14 && filled(out.fixture_type)) reqByType[norm(ref)] = out;
  return out;
}
async function matchAll(answers, done) {
  const items = [], assumptions = [], notes = []; const B = 20;
  Object.keys(reqByType).forEach(k => delete reqByType[k]);
  for (let i = 0; i < boqLines.length; i += B) {
    const batch = boqLines.slice(i, i + B);
    const rng = `${i + 1}–${Math.min(i + B, boqLines.length)} of ${boqLines.length}`;
    // Stage A – structured requirements (AI reads the text like a lighting engineer)
    stepUI("match", `reading requirements, lines ${rng}`, done || []);
    const ra = await askJSON(`You are a senior lighting design engineer. Convert each BOQ line into a structured technical requirement.
Read abbreviations and trade terms correctly (e.g. "DL" downlight, "R/S" recessed/surface, "EM"/"M3"/"NM3" emergency maintained/non-maintained 3 h, "ST" self-test, "CBS" central battery, "LOR", "UGR<19", "Ra>80" = CRI, "IK08", "Ø200 cut-out", "1200x600", "2x28W T5 equivalent", "DALI-2", "1-10V").
Use the specification digest when a BOQ line refers to a type, annex or legend. Use fixture_type "magnetic_track" ONLY when the line explicitly says magnetic track / magnetic system; ordinary track spotlights are "track". When a line says "as L1" / "same as TYPE-A", copy that type's parameters and apply only the stated differences (e.g. emergency pack). Copy numbers exactly; leave a field null/empty when the source does not state it – never guess values. Strips, neon and linear profiles are often given per metre (e.g. "9.6W/m, 910lm/m"): put those numbers in watt / lumen and set per_metre true. Otherwise lumen output is per fixture.
"PICTURE SHOWS: …" is what the client's own picture of the fitting shows (e.g. surface-mounted round downlight): use it for fixture_type and mounting when the words do not say them; when the words say recessed but the picture shows surface (or the reverse), follow the words and add a conflict. Read every word of the line – every number and spec counts.
Fixture type must follow the description word for word: a strip / tape line is "strip" (never neon unless it says neon), a downlight is a downlight. A batten / tube / weatherproof / vapour-proof linear fitting is "linear_weatherproof" (wall, ceiling or suspended). Always pick one of the listed fixture_type values – never invent a new one. Set not_in_range (short reason) for items Hansagreen does not make: fibre optic, chandeliers / decorative crystal fittings, exit signs, dedicated emergency fittings, poles, controls, pool / underwater / submersible lights.
SPECIFICATION DIGEST: ${digestText(40000)}
${answers ? "USER INSTRUCTIONS:\n" + answers + "\n" : ""}
BOQ LINES: ${JSON.stringify(batch.map(l => ({ sn: l.sn, description: l.description, area: l.area, category: l.category })))}
Reply with only JSON: {"reqs":[one per line, same order, shaped like ${REQ_SHAPE}]}`, { tier: "complex" });
    // match requirements to lines by position when Claude returned one per line; by S.No only when every S.No is unique (duplicate / blank S.No mixed lines up – 26 Nov 2026)
    const reqBySn = {}, RQ = (ra?.reqs || []).filter(Boolean), snU = new Set(batch.map(l => norm(l.sn))).size === batch.length;
    if (RQ.length === batch.length) batch.forEach((l, k) => { reqBySn[norm(l.sn) + "#" + k] = RQ[k]; });
    else if (snU) RQ.forEach(r => { if (r.sn !== undefined) reqBySn[norm(r.sn)] = r; });
    // Stage B – deterministic filtering and ranking against the DATABOOK (plus approved/rejected history)
    const ranked = batch.map((l, k) => {
      let raw = reqBySn[norm(l.sn) + "#" + k] || reqBySn[norm(l.sn)] || {};
      raw = inheritReq(l, raw, assumptions);
      if (l.category === "emergency") { raw.emergency = raw.emergency || {}; raw.emergency.required = true; }
      const req = M.normReq({ ...raw, raw: l.description });
      return { line: l, req, cands: M.rank(req, history, 6) };
    });
    // Stage C – AI chooses among the ranked candidates and explains why
    const pending = ranked.filter(x => x.cands.length);
    let sel = {};
    if (pending.length) {
      stepUI("match", `selecting products, lines ${rng}`, done || []);
      const past = history.filter(h => h.decision).slice(-40).map(h => ({ type: h.type, ip: h.ip, code: h.code, decision: h.decision, reason: h.reason }));
      const out = await askJSON(`You are a senior lighting technical sales engineer at Hansagreen LED. For each BOQ line choose products ONLY from its candidate list (candidates were filtered and ranked from the Hansagreen DATABOOK; use their ids exactly).
- best: the closest technical match. alternative: a technically suitable different model (state the differences). closest: only when no candidate meets every stated requirement – the best available option; otherwise "".
- Consider fixture type, mounting, lumen/wattage, IP, dimensions/cut-out, emergency and the user's past decisions. Prefer candidates without deviations.
- Hansagreen's own sent quotations are the house standard: when a candidate's strengths say "quoted N× in past quotations", prefer it over an unquoted model of equal technical fit (never over a better technical fit or one without deviations).
- rationale: 1-2 sentences an engineer would write (why this product; what differs). Do not claim CRI, UGR, IK, beam or emergency performance – those are verified separately.
- assumptions: anything you assumed for the line.
${answers ? "USER INSTRUCTIONS:\n" + answers + "\n" : ""}PAST DECISIONS (approved/rejected by engineers): ${JSON.stringify(past)}
LINES: ${JSON.stringify(pending.map(x => ({ sn: x.line.sn, description: x.line.description, requirement: x.req, candidates: x.cands.map(c => ({ id: c.id, model: c.model, type: c.type, code: c.code, watt: c.w, customised: c.custom, lumens: c.lumens ? c.lumens.map(Math.round) : null, ip: c.ip, size: c.size, deviations: c.dev, strengths: c.why })) }))).slice(0, 150000)}
Reply with only JSON: {"sel":[{"sn":"","best":"id","alternative":"id or empty","closest":"id or empty","rationale":"","assumptions":[]}],"notes":[]}`, { tier: "complex" });
      (out?.sel || []).forEach(x => { if (x) sel[norm(x.sn)] = x; });
      (out?.notes || []).forEach(n => n && notes.push(n));
    }
    // build items (missing selections fall back to the top-ranked candidate)
    for (const x of ranked) {
      const s0 = sel[norm(x.line.sn)] || {};
      (s0.assumptions || []).forEach(a => a && assumptions.push(`${x.line.sn}: ${a}`));
      items.push(buildItem(x.line, x.req, x.cands, s0));
    }
  }
  return { items, questions: [...new Set(assumptions)].slice(0, 40), notes: [...new Set(["Lumens = power x catalogue efficacy; final values as per datasheet / photometric files.", ...notes])].slice(0, 8) };
}
function candById(cands, id) { return id ? cands.find(c => c.id === id) || cands.find(c => norm(c.code) === norm(id)) : null; }
function buildItem(line, req, cands, s0) {
  const it = { sn: line.sn, type_area: [line.description.split(" – ")[0], line.area].filter(Boolean).join("\n"), requirement: line.description.split(" – ").slice(1).join(" – ") || line.description,
    qty: line.qty || "TBC", unit: line.unit || "", category: line.category, req, cands, rationale: s0.rationale || "", decision: null };
  if (!cands.length) {
    const ec = M.emergencyClass(req);
    if (req.not_in_range || (line.category === "emergency" && !req.fixture_type)) {
      Object.assign(it, { status: "Excluded", product_type: "NOT IN RANGE", model: "Not in our product range", model_no: "—",
        remarks: req.not_in_range ? `${req.not_in_range} – by others.` : "Dedicated emergency fitting – by others." });
      return it;
    }
    Object.assign(it, { status: req.fixture_type ? "Excluded" : "To Confirm", product_type: (req.fixture_type || "UNCLASSIFIED FIXTURE").replace(/_/g, " ").toUpperCase(),
      model: ec.cls === "separate" ? "Not in our product range" : req.fixture_type ? "Not in our product range" : "Fixture type not recognised – review", model_no: "—",
      remarks: ec.cls === "separate" ? "Dedicated emergency fitting – by others." : req.fixture_type ? "No matching product family in the DATABOOK – by others." : "Could not classify this line; check the description." });
    return it;
  }
  let best = candById(cands, s0.best) || cands[0];
  // the AI may only choose among close candidates – never one the house rules clearly rank lower (e.g. IP65 for an IP40 line)
  if (best !== cands[0] && typeof best.score === "number" && typeof cands[0].score === "number" && cands[0].score - best.score > 20) best = cands[0];
  let alt = candById(cands, s0.alternative); if (alt && alt.id === best.id) alt = null; if (!alt) alt = cands.find(c => c.id !== best.id && c.model !== best.model) || null;
  let closest = candById(cands, s0.closest); if (closest && (closest.id === best.id || (alt && closest.id === alt.id))) closest = null;
  it.rec = { best: best.id, alternative: alt ? alt.id : "", closest: closest ? closest.id : "" };
  applyCandidate(it, best);
  return it;
}
function applyCandidate(it, c) {
  const req = it.req; it.sel = c.id;
  const cct1 = req.cct.length === 1 && M.CCT_AVAILABLE.includes(req.cct[0]) ? req.cct[0] + "K" : "";
  Object.assign(it, {
    product_type: c.type.toUpperCase(), model: c.model,
    model_no: c.code.replace(/XXXXK$/, cct1 || "XXXXK") + (c.custom ? ` (${c.w}${c.perM ? "W/m" : "W"})` : ""),
    power: `${c.w}${c.perM ? "W/m" : "W"}${c.custom ? " (customised)" : ""}${c.wTotal ? ` – ${c.wTotal}W per L${c.cut} mm` : ""}`, efficacy: String(c.eff || "").replace(/\s*lm\/W/i, "").replace("-", "–") + (c.eff ? " lm/W" : ""),
    control: /dali/i.test(req.control) ? "DALI Dimmable" : /phase|trailing|leading/i.test(req.control) ? "Phase Dimmable" : /triac/i.test(req.control) ? "Triac Dimmable" : "On/Off",
    cct: req.cct.length ? req.cct.map(x => x + "K").join(" / ") : "3000K / 4000K / 6500K (TBC)",
    cri: req.cri_min > 80 ? "CRI ≥90" : "CRI ≥80",     // house rule (Manu, 22 Nov): 80 unless the client asks for 90
    finish: req.finish ? (/ral|special/i.test(req.finish) ? `Special RAL colour${(String(req.finish).match(/RAL\s*\d{4}/i) || [""])[0] ? " (" + String(req.finish).match(/RAL\s*\d{4}/i)[0].toUpperCase().replace(/\s+/, " ") + ")" : ""} – as specified` : req.finish.replace(/\b\w/g, s => s.toUpperCase())) : (/\bRAL\b/i.test(req.raw || "") ? "Special RAL colour – as specified" : "TBC"),     // client's colour as stated, otherwise TBC (Lighting Design, 22 Nov 2026)
    beam: req.beam ? beamFor(c, req.beam) : /downlight|spotlight|track|flood|facade|inground|step/.test(req.fixture_type || "") ? "Beam TBC" : "",
    ip: c.ip, size: String(c.size || "").replace(/x/g, " x ").replace(/\s+/g, " ").replace(/mm$/i, " mm"),
  });
  const ec = M.emergencyClass(req), hs = M.houseSpec(c, req);
  it.driver = hs.driver; it.warranty = hs.warranty; it.subs = hs.subs; it.scope = hs.scope || "";
  it.chip = /\b(cree|lumileds?|lumiled|osram|nichia|samsung|seoul|citizen)\b/i.test(req.raw || "") ? "TBC (client asks another LED chip – Bridgelux standard)" : "Bridgelux";     // Lighting Design, 22 Nov 2026
  const brand = String(req.raw || "").match(/\b(philips|signify|ledvance|osram|zumtobel|thorn|iguzzini|erco|ligman|delta light|flos|artemide|we-?ef|bega|cree|opple|trilux|fagerhult|targetti|reggiani|simes|lucifer|xal|kkdc|havells|wipro|disano|lumenpulse|ewo|hess)\b/i);
  const equiv = brand ? `Equivalent offered to the specified ${brand[1].replace(/\b\w/g, s => s.toUpperCase())}` : /or equivalent|or equal|approved equal|equivalent to/i.test(req.raw || "") ? "Equivalent offered" : "";
  it.extra = [equiv, ec.cls === "central" ? "Emergency from central battery system (driver compatibility TBC)" : req.emergency.required && ec.cls !== "separate" ? hs.emergency : "", ...hs.notes].filter(Boolean).join(" · ");
  evalItem(it);
}
// verification: compliance matrix, overall status, explanation – re-run whenever datasheets or the selection change
function evalItem(it) {
  if (!it.req) return;
  const c = (it.cands || []).find(x => x.id === it.sel);
  if (!c) { it.rows = []; return; }
  it.rows = M.compliance(it.req, c, { datasheets });
  it.status = M.overall(it.rows);
  // incomplete or contradictory requirements can never be fully Complied
  if (it.status === "Complied" && (it.req.missing.length || it.req.conflicts.length)) it.status = "To Confirm";
  it.explanation = M.explain(it.req, c, it.rows, it.rationale);
  it.remarks = [M.remarks(it.rows, c), it.req.missing.length ? `• Missing in BOQ: ${it.req.missing.join(", ")}` : "", ...(it.req.conflicts || []).map(x => `• Conflict in BOQ: ${x}`)].filter(Boolean).join("\n");
  it._lum = c.lumens ? [Math.round(c.lumens[0] / 10) * 10, Math.round(c.lumens[1] / 10) * 10] : null; it._lumU = c.perM ? "lm/m" : "lm";
  it._checks = [{ level: it.status === "Deviation" ? "warn" : "ok", text: it.status }];
  // efficacy written in the colleague's comment wins (Manu, 25 Nov 2026): lumens follow it
  if (Array.isArray(it.effUser) && it.effUser.length === 2 && c.w) { const [e1, e2] = it.effUser;
    it.efficacy = e1 === e2 ? `${e1} lm/W` : `${e1}–${e2} lm/W`; it._lum = [Math.round(c.w * e1 / 10) * 10, Math.round(c.w * e2 / 10) * 10];
    const f = n => n.toLocaleString("en-US"); it.remarks = String(it.remarks || "").replace(/^\s*[\d,]+(?:\s*[–-]\s*[\d,]+)?\s*lm(?:\/m)?\.?/, `${it._lum[0] === it._lum[1] ? f(it._lum[0]) : f(it._lum[0]) + "–" + f(it._lum[1])} ${it._lumU}.`); }
}

// time spent per BOQ (Lighting Design, 24 Nov 2026): from "Consolidate" to the first proposal, plus active working time on the project
let boqStartAt = null, lastInput = Date.now();
["pointerdown", "keydown", "wheel", "touchstart"].forEach(ev => document.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true }));
setInterval(() => {
  try {
    if (!result || isExample || document.visibilityState !== "visible" || Date.now() - lastInput > 120000) return;
    result.timing = result.timing || { start: Date.now(), active: 0 };
    result.timing.active = (result.timing.active || 0) + 15000;
    if ((result.timing.active / 15000) % 4 === 0) { saveDraft(); saveSoon(); }
  } catch (e) {}
}, 15000);
async function runPipeline() {
  boqStartAt = Date.now();
  ctl = new AbortController(); $("stop").hidden = false; $("analyze").disabled = true;
  setStatus("Analyzing… this can take several minutes for a full tender package.");
  digest = { fittings: [], rooms: [], general: [], excluded: [], heights: [] }; boqLines = []; rooms = []; const done = ["read"];
  let customer = "", project = "";
  try {
    // 1. specifications & drawings
    const specParts = [];
    for (const d of docs.filter(d => (d.kind === "spec" || d.kind === "drawing") && d.text)) E.chunk(d.text, 90000).forEach((c, i, a) => specParts.push({ d, c, i, n: a.length }));
    const drawings = docs.filter(d => d.kind === "drawing" || (d.kind === "spec" && !d.text && d.images.length));
    let k = 0;
    for (const p of specParts) {
      stepUI("digest", `${p.d.name}${p.n > 1 ? ` part ${p.i + 1}/${p.n}` : ""} (${++k}/${specParts.length + drawings.length})`, done);
      const out = await askJSON(`Extract the LIGHTING requirements from this part of a tender document ("${p.d.name}"). Be concise and factual; copy numbers exactly.
Include luminaire schedules and drawing LEGENDS (symbol / type ref with description, and quantity if the document states one).
Reply with only JSON: {"fittings":[{"ref":"item, annex or legend type ref","name":"e.g. 600x600 recessed panel","specs":"flux, power, efficacy, IP, IK, CRI, CCT, UGR, size, control, emergency, finish – only what is stated","qty":"if stated, else empty","source":"spec|legend|schedule"}],
"rooms":[{"no":"room number","name":"room name","level":"level/floor","lux":number or null,"fitting_hint":"luminaire type stated for the room","area":number or null,"L":number or null,"W":number or null,"ceiling_height":number or null,"atex":true|false,"notes":"short"}],
"general":["general lighting requirements, max 12 short lines"],"excluded_scope":["items that are not luminaires we could supply, e.g. aircraft warning lights, ATEX, controls"],"heights":[{"level":"","value":"floor-to-floor or ceiling height in m"}]}
Use empty arrays when nothing applies.

DOCUMENT PART:
${p.c}`);
      for (const key of ["fittings", "rooms", "general", "heights"]) if (Array.isArray(out?.[key])) digest[key].push(...out[key]);
      if (Array.isArray(out?.excluded_scope)) digest.excluded.push(...out.excluded_scope);
    }
    for (const d of drawings) {
      await pdfImages(d);
      stepUI("digest", `${d.name} – reading plan images (${++k}/${specParts.length + drawings.length})`, done);
      const imgs = d.images;
      for (let i = 0; i < imgs.length; i += 2) {
        stepUI("digest", `${d.name} – plan pages ${i + 1}–${Math.min(i + 2, imgs.length)} of ${imgs.length} (${k}/${specParts.length + drawings.length})`, done);
        const out = await askJSON(`These are pages ${i + 1}-${Math.min(i + 2, imgs.length)} of a tender drawing file ("${d.name}"). For every room you can read, give: room number, room name, the level/floor (from the title block or drawing title), and its length and width in metres taken from the dimension strings (mm on drawings -> convert to m) or the scale bar. If a room has no readable dimensions, give L and W as null and set "dims":"none". Also list ceiling heights or floor levels shown.
If the page has a lighting LEGEND or luminaire schedule, list each fixture type too (type ref/symbol, description, quantity if written).
Reply with only JSON: {"rooms":[{"no":"","name":"","level":"","L":number|null,"W":number|null,"area":number|null,"dims":"read|estimated|none"}],"heights":[{"level":"","value":""}],"legend":[{"ref":"","name":"","specs":"","qty":""}]}`, { images: imgs.slice(i, i + 2) });
        (out?.legend || []).forEach(f => digest.fittings.push({ ...f, source: "legend" }));
        (out?.rooms || []).forEach(r => digest.rooms.push({ ...r, src: r.dims === "none" || !(r.L && r.W) && !r.area ? "Enter area" : r.dims === "estimated" ? "Drawing (estimated)" : "Drawing (check)" }));
        if (Array.isArray(out?.heights)) digest.heights.push(...out.heights);
      }
    }
    // 1b. PDFs with text: read every page as a picture too – fitting pictures, specs in tables or images (Manu, 27 Nov 2026)
    visImgs = {};
    const visDocs = docs.filter(d => d.pdfBuf && d.text && (d.kind === "boq" || d.kind === "spec"));
    for (const d of visDocs) {
      const pages = await pdfVisualPages(d);
      for (let i = 0; i < pages.length; i += 2) {
        const set = pages.slice(i, i + 2);
        stepUI("digest", `${d.name} – reading pictures and specs, page ${set.map(p => p.no).join("–")} of ${d.pages || "?"}`, done);
        const out = await askJSON(`These are page(s) ${set.map(p => p.no).join(" and ")} of the client's file "${d.name}" (pictures attached in the same order), with their text below.
For EVERY light fitting type on these pages (luminaire schedule, legend, BOQ, data sheet) read every word and every number – nothing may be left out. Look at each fitting's picture and say the fitting type and mounting you SEE (recessed / surface / pendant / track / wall / pole / bollard / inground / strip / batten / panel / floodlight, round or square). When the words and the picture disagree, write both.
Give the box of that fitting's product picture as [left, top, right, bottom] in 0–1000 of the page, and which attached page it is on (1 or 2); null when it has no picture.
PAGE TEXT:
${set.map(p => `--- page ${p.no} ---\n${p.text}`).join("\n").slice(0, 30000)}
Reply with only JSON: {"fittings":[{"ref":"type ref, e.g. L1","name":"","specs":"every specification exactly as written","seen":"type and mounting seen in the picture, short","page":1,"box":[0,0,0,0],"qty":""}]}`, { images: set.map(p => p.blob) });
        for (const f of (out?.fittings || [])) {
          if (!f || !(f.ref || f.name)) continue;
          digest.fittings.push({ ref: f.ref || "", name: f.name || "", specs: [f.specs, f.seen ? "PICTURE SHOWS: " + f.seen : ""].filter(Boolean).join(" | "), qty: f.qty || "", source: "schedule" });
          const pg = set[(+f.page || 1) - 1] || set[0];
          if (Array.isArray(f.box) && f.box.length === 4 && f.box[2] > f.box[0] && f.box[3] > f.box[1]) { try { const im = await cropPage(pg.blob, f.box); if (im) visImgs[norm(f.ref || f.name)] = { img: im, seen: f.seen || "" }; } catch (e) {} }
          else if (f.seen) visImgs[norm(f.ref || f.name)] = { img: "", seen: f.seen };
        }
      }
    }
    done.push("digest");

    // 2. identify & consolidate light fixtures (BOQ + schedules + legends)
    const rawLines = [];
    const boqDocs = docs.filter(d => d.kind === "boq");
    const boqParts = []; boqDocs.forEach(d => d.text ? E.chunk(d.text, 25000).forEach(c => boqParts.push({ d, c })) : boqParts.push({ d, images: d.images }));
    k = 0;
    for (const p of boqParts) {
      stepUI("boq", `reading ${p.d.name} (${++k}/${boqParts.length})`, done);
      const out = await askJSON(`From this client file ("${p.d.name}") list EVERY line that is a light fitting or lighting item: luminaires, emergency luminaires / emergency packs, exit signs, and lighting accessories (poles, brackets, controls). Skip preliminaries, design, testing and non-lighting trades.
Copy the description word for word with every specification (wattage, lumens, IP, size, CCT, CRI, beam, control, finish, mounting). When a line only gives a type code (e.g. L1, LB) look for that code's description elsewhere in the file and add it. When the file shows a picture of the fitting, add "PICTURE SHOWS: <fitting type and mounting you see, e.g. surface-mounted round downlight>" to its description.
Reply with only JSON: {"customer":"","project":"","lines":[{"sn":"item no as written","description":"full description incl. type ref","area":"location if given","qty":"as written or empty","unit":"as written"}]}
${p.c ? "FILE:\n" + p.c : "The file is in the attached image(s)."}`, { images: p.images });
      if (out?.customer && !customer) customer = out.customer; if (out?.project && !project) project = out.project;
      (out?.lines || []).forEach(l => rawLines.push({ ...l, source: p.d.name }));
    }
    const legend = digest.fittings.filter(f => f && (f.source === "legend" || f.source === "schedule" || f.qty));
    if (!rawLines.length && !legend.length && !digest.fittings.length) throw { code: "no_lines" };
    // 2a. group identical client lines first (a 400-line tender is usually 30–60 distinct fittings)
    clientRows = rawLines.map((l, i) => ({ i, sn: l.sn || "", description: l.description || "", area: l.area || "", qty: l.qty || "", unit: l.unit || "", source: l.source || "", g: "" }));
    attachRowImages(clientRows, boqDocs.flatMap(d => d.rowImages || []));
    const gkey = l => norm(l.description).replace(/\b(nos?|no\.|pcs|each|set)\b/g, "") + "|" + norm(l.unit);
    const groups = [], gby = new Map();
    for (const r of clientRows) { const k = gkey(r); let g = gby.get(k); if (!g) { g = { gid: "G" + (groups.length + 1), description: r.description, unit: r.unit, rows: [] }; gby.set(k, g); groups.push(g); } g.rows.push(r.i); r.g = g.gid; }
    const gview = groups.map(g => { const rs = g.rows.map(i => clientRows[i]); const q = rs.reduce((s, r) => s + (parseFloat(String(r.qty).replace(/,/g, "")) || 0), 0);
      return { gid: g.gid, items: rs.slice(0, 6).map(r => r.sn).filter(Boolean).join(", ") + (rs.length > 6 ? ` … (+${rs.length - 6})` : ""), lines: rs.length, description: g.description, qty: q ? String(+q.toFixed(2)) : rs.map(r => r.qty).filter(Boolean).join(" + "), unit: g.unit, areas: [...new Set(rs.map(r => r.area).filter(Boolean))].slice(0, 8).join("; ") }; });
    stepUI("boq", `consolidating ${rawLines.length} BOQ line(s) – ${groups.length} distinct${legend.length ? ` + ${legend.length} legend/schedule entr${legend.length > 1 ? "ies" : "y"}` : ""}`, done);
    const cons = await askJSON(`You are consolidating the LIGHT FIXTURES of one tender before quoting.
SOURCES:
BOQ LINES (identical lines already grouped; gid = group id, lines = how many client lines it holds): ${JSON.stringify(gview).slice(0, 120000)}
LEGEND / SCHEDULE / SPEC FIXTURE TYPES: ${JSON.stringify(rawLines.length ? legend : digest.fittings).slice(0, 60000)}

Rules:
- Build ONE list of fixture types. Merge only lines that describe the SAME fixture (same type ref, or identical description and specification). Never merge technically different fixtures (different wattage, lumen, IP, size, mounting or emergency version).
- Keep normal and emergency versions as separate fixture types.
- groups: the gid of EVERY BOQ group merged into this fixture – every gid must appear in exactly one fixture, nothing may be lost. refs: may stay empty (the app fills them from the groups). qty = the sum of the groups' quantities when numeric, otherwise as written.
- A BOQ line and its legend/spec entry are the same fixture: keep the BOQ item number and quantity, add the legend/spec details to the description – every word and number. A BOQ line that only gives a type code (L1, LB, L2 …) takes the full description of that code from the legend / schedule.
- Keep "PICTURE SHOWS: …" (what the client's picture of the fitting shows) in the description, and use it for the mounting in key_spec when the words do not state it.
- If there are no BOQ lines, build the list from the legend / schedule types (qty as written, else empty).
- category: "luminaire" (normal light fittings), "emergency" (emergency luminaires or fittings with emergency pack / central-battery emergency), "exit" (exit signs / exit lights / escape signage), "other" (poles, brackets, lighting control systems, sensors, cables, aircraft warning lights, anything not a light fitting).
- flags: add "incomplete description" when key data (type, wattage/lumens, IP or size) is missing; "uncertain classification" when you are not sure of the category; "possible duplicate" when it may repeat another line.
- key_spec: rewrite each fixture as ONE clean proposal-ready line, in this order, separated by " | ": fixture type (e.g. recessed downlight, weatherproof batten, 60x60 panel, linear strip, floodlight) | mounting | size (Ø / L×W / length / cut-out, say which) | wattage | lumens | IP | CCT | CRI | anything else that decides the product (beam, UGR, dimming/DALI, emergency, colour). Use only what the client wrote – never invent a value; leave a field out when it is not given. When the title and the description disagree (e.g. 25-35W in the title, 36W in the text) write both and add the flag "title/description conflict".
- Keep quantities and units exactly as written; never invent quantities.
Reply with only JSON: {"customer":"","project":"","fixtures":[{"sn":"","type_ref":"","description":"","key_spec":"","area":"","qty":"","unit":"","category":"luminaire|emergency|exit|other","groups":["G1"],"refs":[],"flags":[],"source":"BOQ|legend|BOQ+legend"}],"exit_total":{"qty":"total number of exit lights if known, else empty","note":"short"}}`);
    if (cons?.customer && !customer) customer = cons.customer; if (cons?.project && !project) project = cons.project;
    fixtures = (cons?.fixtures || []).filter(f => f && (f.description || f.type_ref));
    // 2b. rebuild every fixture's client lines from its groups; any group the AI left out becomes its own fixture (no client line is ever lost)
    const gmap = Object.fromEntries(groups.map(g => [g.gid, g])), used = new Set();
    const gOfSn = new Map(); clientRows.forEach(r => { const k = norm(r.sn); if (k && !gOfSn.has(k)) gOfSn.set(k, r.g); });
    fixtures.forEach(f => { if (!Array.isArray(f.groups) || !f.groups.length) f.groups = [...new Set([...(f.refs || []).map(r => r.sn), f.sn].map(s => gOfSn.get(norm(s))).filter(Boolean))]; });
    fixtures.forEach((f, fi) => { const gs = (Array.isArray(f.groups) ? f.groups : []).filter(id => gmap[id] && !used.has(id)); gs.forEach(id => used.add(id));
      if (gs.length) { const rs = gs.flatMap(id => gmap[id].rows.map(i => clientRows[i])); f.refs = rs.map(r => ({ sn: r.sn, qty: r.qty, area: r.area, source: r.source })); f.rows = rs.map(r => r.i);
        if (!f.qty) { const q = rs.reduce((s, r) => s + (parseFloat(String(r.qty).replace(/,/g, "")) || 0), 0); if (q) f.qty = String(+q.toFixed(2)); } } });
    const lost = groups.filter(g => !used.has(g.gid));
    lost.forEach(g => { const rs = g.rows.map(i => clientRows[i]); const q = rs.reduce((s, r) => s + (parseFloat(String(r.qty).replace(/,/g, "")) || 0), 0);
      fixtures.push({ sn: rs[0].sn || g.gid, type_ref: "", description: g.description, area: [...new Set(rs.map(r => r.area).filter(Boolean))].join("; "), qty: q ? String(+q.toFixed(2)) : rs[0].qty, unit: g.unit, category: /exit/i.test(g.description) ? "exit" : "luminaire",
        refs: rs.map(r => ({ sn: r.sn, qty: r.qty, area: r.area, source: r.source })), rows: rs.map(r => r.i), flags: ["not consolidated – check"], source: "BOQ" }); });
    fixtures.forEach((f, fi) => (f.rows || []).forEach(i => { if (clientRows[i]) { clientRows[i].fx = fi; if (clientRows[i].img && !f.img) f.img = clientRows[i].img; } }));
    if (!fixtures.length) fixtures = rawLines.map(l => ({ ...l, type_ref: "", category: /exit/i.test(l.description) ? "exit" : "luminaire", refs: [{ sn: l.sn, qty: l.qty, area: l.area, source: l.source }] }));
    // the client's own picture of each type (from the PDF) is kept with the fixture and shown next to the specification
    fixtures.forEach(f => { const keys = [f.type_ref, f.sn, String(f.description || "").split(/[\s–:-]/)[0]].map(norm).filter(Boolean); const v = keys.map(k => visImgs[k]).find(Boolean); if (!v) return;
      if (v.img && !f.img) f.img = v.img;
      if (v.seen && !/PICTURE SHOWS/i.test(f.description || "")) f.description = `${f.description || ""} – PICTURE SHOWS: ${v.seen}`; });
    markDuplicates();
    const exits = fixtures.filter(f => f.category === "exit");
    const exitQty = exits.reduce((s, f) => s + (parseFloat(String(f.qty).replace(/,/g, "")) || 0), 0);
    exitInfo = exits.length ? { lines: exits.length, qty: exitQty || cons?.exit_total?.qty || "", note: cons?.exit_total?.note || "" } : null;
    removedItems = fixtures.filter(f => f.category === "other");
    boqLines = fixtures.filter(f => f.category === "luminaire" || f.category === "emergency")
      .map(f => ({ sn: f.sn || f.type_ref, description: [f.type_ref, f.description].filter(Boolean).join(" – ") + (f.key_spec ? `\nKEY SPEC: ${f.key_spec}` : ""), area: f.area || "", qty: f.qty || "", unit: f.unit || "", category: f.category }));
    if (!boqLines.length) throw { code: "no_lines" };
    done.push("boq"); stepUI("", "", done);
    phase1 = { customer, project };
    if (customer && !$("customer").value) $("customer").value = customer;
    if (project && !$("project").value) $("project").value = project;
    result = null; isExample = true; projectNo = null; $("projNo").hidden = true;
    renderFixtures(); reveal(["secFix"]); hide(["secProp", "secPrev", "secQt"]);
    docs.forEach(d => d.used = true); renderDocs();     // these files belong to this consolidation; a new upload starts fresh (Manu, 10 Dec 2026)
    setStatus(`Consolidated ${fixtures.length} fixture types. Check the list below, then press Proceed.`);
    $("secFix").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    if (e?.code === "no_lines") setStatus("No light fixtures were found in the files. Check the file roles, or add the BOQ / legend.", true);
    else setStatus(errText(e) + (e?.code !== "cancelled" ? " Press Consolidate again." : ""), e?.code !== "cancelled");
    stepUI("", "", done);
  } finally { $("stop").hidden = true; checkReady(true); }
}
function mergeRooms(list) {
  const by = new Map();
  for (const r of list) {
    const key = norm(r.no) || norm(r.name + r.level); if (!key) continue;
    const prev = by.get(key) || {};
    const pick = (a, b) => (b !== null && b !== undefined && b !== "" ? b : a);
    by.set(key, { no: pick(prev.no, r.no) || r.name, name: pick(prev.name, r.name), level: pick(prev.level, r.level), lux: pick(prev.lux, r.lux), fitting_hint: pick(prev.fitting_hint, r.fitting_hint),
      area: pick(prev.area, r.area), L: pick(prev.L, r.L), W: pick(prev.W, r.W), atex: prev.atex || r.atex, notes: pick(prev.notes, r.notes), src: pick(prev.src, r.src) });
  }
  return [...by.values()];
}
function counts() { const c = {}; (result?.items || []).forEach(it => c[it.status] = (c[it.status] || 0) + 1); return c; }

/* client picture vs our product pictures (Manu, 27 Nov 2026: "surface mounted image, you proposed recessed downlight – don't do that"):
   when the client gives a picture, the candidates' pictures are compared with it and the product that looks the same kind is proposed. */
const b64Blob = b => fetch("data:image/jpeg;base64," + b).then(r => r.blob());
async function pictureCheck(done) {
  let n = 0, checked = 0;
  for (const it of result.items) {
    if (it.locked || it.reused || it.userPick || (it.cands || []).length < 2) continue;
    const cur = (it.cands || []).find(c => c.id === it.sel); if (cur && (cur.why || []).some(w => /client named/i.test(w))) continue;
    const fx = fixtures.find(f => norm(f.sn || f.type_ref) === norm(it.parentSn || it.sn)); if (!fx || !fx.img) continue;
    const opts = [], seenM = new Set();
    const pref = ["CORILLO DC", "LUMINX", "SUPREMO ECO"];     // picture rules below need these in the comparison when they are candidates
    for (const c of [...it.cands.filter(c => pref.includes(c.model)), ...it.cands]) { if (seenM.has(c.model)) continue; const th = DATA.thumbs[c.img]; if (!th) continue; seenM.add(c.model); opts.push({ c, th }); if (opts.length === 5) break; }
    if (opts.length < 2) continue;     // every line with a client picture is checked: picture first, then the description (Manu, 30 Nov 2026)
    if (++checked > 40) break;
    stepUI("match", `comparing the client's picture of line ${it.sn} with our products`, done || []);
    const out = await askJSON(`The first picture is the client's own picture of a light fitting. BOQ line: ${String(lineOf(it).description).slice(0, 600)}
The next ${opts.length} pictures are Hansagreen products, in this order: ${opts.map((o, k) => `${k + 1}. ${o.c.model} – ${o.c.type}`).join("; ")}.
Work in this order:
1. Look at the client's picture: kind of fitting, mounting (recessed / surface / pendant / track / wall / inground / pole), shape (round / square / linear / oval), trim, diffuser or lens, single or multiple heads, indoor or outdoor look.
2. Read the BOQ description word by word: type, wattage, size, IP, area.
Hansagreen picture rules: a recessed downlight with an opal diffuser → CORILLO DC; a visible COB / SMD lens or reflector → LUMINX; a square flat panel → SUPREMO ECO; a round flat panel → CORILLO DC; a fixed spot (not adjustable) → QUADRILA RD.
3. Choose the Hansagreen product that matches BOTH the picture and the description. If they disagree on mounting, follow the description and say so in "conflict".
Reply with only JSON: {"best":1,"seen":"what the client's picture shows, short","why":"short","conflict":"picture vs description difference, or empty"}`, { images: [await b64Blob(fx.img), ...(await Promise.all(opts.map(o => b64Blob(o.th))))] });
    const b = opts[(+out?.best || 0) - 1]; if (!b) continue;
    it.picNote = `Client picture: ${out.seen || "checked"} – ${b.c.model} matches picture and description.${out.conflict ? " Check: " + out.conflict : ""}`;
    if (b.c.id !== it.sel) { applyCandidate(it, b.c); n++; }
  }
  if (n) { validateAll(); setStatus2(`${n} line(s) changed to the product that matches the client's picture.`); }
  return n;
}
async function runPropose() {
  if (!fixtures.length || !sample) return;
  boqLines = fixturesToLines();
  if (!boqLines.length) { setStatus2("No luminaire or emergency lines to propose – check the categories.", true); return; }
  ctl = new AbortController(); $("proceed").disabled = true; $("stop2").hidden = false;
  const done = ["read", "digest", "boq"]; rooms = [];
  setStatus2("Comparing the fixtures with the DATABOOK and building the proposal…");
  try {
    // 3. matching in batches
    const m = await matchAll("", done);
    done.push("match");
    result = { customer: phase1.customer, project: phase1.project, items: m.items, questions: m.questions, notes: fixtureNotes(m.notes) };
    isExample = false; validateAll();
    try { const n = reusePrev(); if (n) setStatus2(`${n} line(s) kept the same product as the earlier project for the same BOQ line.`); } catch (e) { console.warn("reuse", e); }
    try { await pictureCheck(done); } catch (e) { if (e?.code === "cancelled") throw e; console.warn("picture check", e); }
    try { const n = window.HGsub && HGsub.autoPanelOpt(); if (n) setStatus2(`${n} panel line(s) without size or picture got two options (round and square).`); } catch (e) { console.warn("panel options", e); }
    try { const n = window.HGsub && HGsub.autoAcc(); if (n) setStatus2(`${n} track / strip / neon line(s) got their accessories as rows (b, c …).`); } catch (e) { console.warn("track accessories", e); }
    const items = result.items;

    stepUI("", "", done);
    { const now = Date.now(), st = boqStartAt || now; result.timing = { start: st, proposalAt: now, firstMs: now - st, active: Math.max(0, now - st) }; }
    projectNo = null; saveDraft(); await saveProject(true);
    render(); renderRooms(); renderDash(); reveal(["secProp", "secPrev", "secQt"]); if (window.qtPrefill) qtPrefill(); showPageView(true);
    const c = counts();
    setStatus2(`Proposal ready: ${items.length} lines – ${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(", ")}${items.some(it => isProduct(it) && (!it.qty || /TBC/i.test(it.qty))) ? "; some quantities are blank – estimate them as an option" : ""}.`);
    $("secProp").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { setStatus2(errText(e) + (e?.code !== "cancelled" ? " Press Proceed again." : ""), e?.code !== "cancelled"); stepUI("", "", done); }
  finally { $("proceed").disabled = false; $("stop2").hidden = true; }
}

/* ---------- optional quantity estimate (Lighting Design, 22 Nov 2026: leave qty blank, estimate only on request) ---------- */
async function estimateQuantities() {
  if (!result || !digest.rooms.length) return;
  const items = result.items, btn = $("qEst"); if (btn) { btn.disabled = true; btn.textContent = "Estimating…"; }
  try {
      const merged = mergeRooms(digest.rooms);
      const prods = items.filter(isProduct).map(it => ({ sn: it.sn, type: it.type_area, product: it.product_type + " " + it.model, extra: it.extra }));
      const out = await askJSON(`Assign a fitting to each room for a lighting quantity estimate.
PROPOSED ITEMS: ${JSON.stringify(prods)}
ROOMS: ${JSON.stringify(merged.map(r => ({ no: r.no, name: r.name, level: r.level, lux: r.lux, fitting_hint: r.fitting_hint, atex: r.atex, notes: r.notes })))}
HEIGHTS: ${JSON.stringify(digest.heights).slice(0, 3000)}
GENERAL: ${JSON.stringify(digest.general).slice(0, 4000)}
Rules: fitting_sn = the normal item for the room's luminaire type; em_sn = the emergency version of that item if one exists, else ""; em = "pack" when emergency packs are used, "central" when emergency comes from a central/essential supply, "none" if no emergency is needed; skip ATEX rooms, roofs, terraces, shafts and lifts unless an item clearly covers them; lux from the room data or EN 12464 typical values; hm = mounting height above working plane in m (clear height for technical rooms; ceiling height - 0.8 for offices/WC with false ceiling; use HEIGHTS if given, else 3.0).
Reply with only JSON: {"rooms":[{"no":"","fitting_sn":"","em_sn":"","em":"pack|central|none","lux":number,"hm":number}],"assumptions":["max 3, e.g. assumed lux or heights"]}`);
      const map = Object.fromEntries((out?.rooms || []).map(r => [String(r.no), r]));
      rooms = merged.filter(r => map[String(r.no)] && map[String(r.no)].fitting_sn).map(r => {
        const m = map[String(r.no)];
        return { no: r.no, name: r.name, level: r.level || "", area: r.area || (r.L && r.W ? +(r.L * r.W).toFixed(1) : ""), L: r.L || "", W: r.W || "",
          hm: m.hm || 3, lux: m.lux || r.lux || "", fitting_sn: String(m.fitting_sn), em_sn: String(m.em_sn || ""), em: m.em || "pack", src: r.src || (r.area ? "Document" : "Enter area") };
      });
      (out?.assumptions || out?.questions || []).forEach(q => q && result.questions.push(q));
    saveDraft(); saveSoon(); render(); renderRooms(); renderDash();
    setStatus2(`Quantities estimated for ${rooms.length} rooms – marked "estimate".`);
  } catch (e) { setStatus2(errText(e), true); }
  finally { if (btn) { btn.disabled = false; btn.textContent = "Estimate quantities (optional)"; } }
}
function fixturesToLines() {
  removedItems = fixtures.filter(f => f.category === "other");
  const exits = fixtures.filter(f => f.category === "exit");
  const q = exits.reduce((s, f) => s + (parseFloat(String(f.qty).replace(/,/g, "")) || 0), 0);
  exitInfo = exits.length ? { lines: exits.length, qty: q || "", note: "" } : null;
  return fixtures.filter(f => f.category === "luminaire" || f.category === "emergency")
    .map(f => ({ sn: f.sn || f.type_ref, description: [f.type_ref, f.description].filter(Boolean).join(" – ") + (f.key_spec ? `\nKEY SPEC: ${f.key_spec}` : ""), area: f.area || "", qty: f.qty || "", unit: f.unit || "", category: f.category }));
}
function reveal(ids) { ids.forEach(i => $(i).hidden = false); }
function hide(ids) { ids.forEach(i => $(i).hidden = true); }
function setStatus2(t, err) { $("status2").textContent = t; $("status2").className = "status" + (err ? " err" : ""); }

function markDuplicates() {
  const key = f => norm(f.description).replace(/(QTY|NOS|NO)\d*$/, "").slice(0, 80);
  const seen = {};
  fixtures.forEach((f, i) => { f.flags = Array.isArray(f.flags) ? f.flags : []; f.refs = Array.isArray(f.refs) && f.refs.length ? f.refs : [{ sn: f.sn, qty: f.qty, area: f.area, source: f.source }];
    const k = key(f); if (k.length > 12) { if (seen[k] !== undefined && fixtures[seen[k]].category === f.category) { if (!f.flags.includes("possible duplicate")) f.flags.push("possible duplicate"); } else seen[k] = i; } });
}

/* ---------------- fixture list ---------------- */
function fixtureNotes(notes) {
  const n = (notes || []).slice();
  if (exitInfo) n.unshift(`Exit lights: ${exitInfo.qty ? exitInfo.qty + " Nos." : exitInfo.lines + " line(s)"} found in the tender – not quoted.`);
  if (removedItems.length) n.push(`Not included (not light fittings): ${removedItems.map(f => f.type_ref || f.description).slice(0, 8).join("; ")}${removedItems.length > 8 ? "…" : ""}.`);
  return [...new Set(n)];
}
const CAT = { luminaire: "Luminaire", emergency: "Emergency", exit: "Exit light – not quoted", other: "Not a light fitting – removed" };
function renderFixtures() {
  if (!fixtures.length) return;
  fixturesToLines();
  const c = {}; fixtures.forEach(f => c[f.category] = (c[f.category] || 0) + 1);
  const qtySum = cat => fixtures.filter(f => f.category === cat).reduce((s, f) => s + (parseFloat(String(f.qty).replace(/,/g, "")) || 0), 0);
  $("fixsum").innerHTML = `<div class="kpi"><b>${(c.luminaire || 0) + (c.emergency || 0)}</b><span>fixture types to quote</span></div>` +
    `<div class="kpi"><b>${c.luminaire || 0}</b><span>luminaire${qtySum("luminaire") ? ` · ${qtySum("luminaire").toLocaleString()} Nos.` : ""}</span></div>` +
    `<div class="kpi"><b>${c.emergency || 0}</b><span>emergency${qtySum("emergency") ? ` · ${qtySum("emergency").toLocaleString()} Nos.` : ""}</span></div>` +
    `<div class="kpi muted"><b>${(c.exit || 0) + (c.other || 0)}</b><span>excluded</span></div>`;
  const ex = [];
  if (c.exit) ex.push(`<b>Exit lights:</b> ${qtySum("exit") ? qtySum("exit").toLocaleString() + " Nos." : c.exit + " line(s)"} – counted, not quoted`);
  const others = fixtures.filter(f => f.category === "other");
  if (others.length) ex.push(`<b>Not light fittings (lighting controls, poles, accessories…):</b> ${others.map(f => esc((f.type_ref ? f.type_ref + " " : "") + (f.description || "")) + (f.qty ? ` (${esc(f.qty)} ${esc(f.unit || "")})` : "")).join("; ")}`);
  $("fixex").innerHTML = ex.length ? ex.map(x => `<div>${x}</div>`).join("") : "Nothing excluded.";
  $("fixbody").innerHTML = fixtures.map((f, i) => `<tr class="${f.category === "exit" || f.category === "other" ? "muted" : ""}"><td class="c">${esc(f.sn)}</td><td><b>${esc(f.type_ref)}</b></td><td>${esc(f.description)}${f.key_spec ? `<div class="keyspec" title="Clean specification used to pick the product">Key spec: ${esc(f.key_spec)}</div>` : ""}${(f.flags || []).length ? `<div class="fxflags">${f.flags.map(x => `<span class="fxflag">${esc(x)}</span>`).join("")}</div>` : ""}${(f.refs || []).length > 1 ? `<div class="sub">Merged ${f.refs.length} BOQ lines: ${f.refs.slice(0, 12).map(r => esc(r.sn) + (r.qty ? " (" + esc(r.qty) + ")" : "")).join(", ")}${f.refs.length > 12 ? ` … +${f.refs.length - 12} more` : ""}</div>` : ""}</td><td>${esc(f.area)}</td><td class="c"><b>${esc(f.qty || "TBC")}</b> ${esc(f.qty ? f.unit : "")}</td>
    <td><select class="catsel" data-i="${i}" aria-label="Category for ${esc(f.type_ref || f.sn)}">${Object.entries(CAT).map(([k, v]) => `<option value="${k}" ${f.category === k ? "selected" : ""}>${v}</option>`).join("")}</select></td><td class="sub">${esc(f.source || "")}</td></tr>`).join("");
  $("fixbody").querySelectorAll(".catsel").forEach(sel => sel.onchange = () => { fixtures[+sel.dataset.i].category = sel.value; renderFixtures(); saveDraft(); });
}
async function fixtureExcel() {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Consolidated Fixtures", { views: [{ showGridLines: false, state: "frozen", ySplit: 5 }] });
  const NAVY = "FF272554", LIME = "FF93BC42";
  const thin = { style: "thin", color: { argb: "FFC9CBD9" } }, B = { top: thin, left: thin, bottom: thin, right: thin };
  const F = (o = {}) => ({ name: "Arial", size: o.size || 10, bold: !!o.bold, italic: !!o.italic, color: { argb: o.color || "FF1F2140" } });
  ws.columns = [8, 16, 62, 24, 10, 8, 26, 14].map(w => ({ width: w }));
  ws.addImage(wb.addImage({ base64: "data:image/png;base64," + DATA.logo, extension: "png" }), { tl: { col: 0.1, row: 0.1 }, ext: { width: 110, height: 42 } });
  ws.mergeCells("C1:H1"); ws.getCell("C1").value = "CONSOLIDATED LIGHT FIXTURE LIST"; ws.getCell("C1").font = F({ size: 14, bold: true, color: NAVY }); ws.getCell("C1").alignment = { horizontal: "right" };
  ws.mergeCells("C2:H2"); ws.getCell("C2").value = `Customer: ${$("customer").value || "—"}   ·   Project: ${$("project").value || "—"}   ·   ${new Date().toLocaleDateString("en-GB")}`; ws.getCell("C2").font = F({ size: 9, color: "FF6A6E8A" }); ws.getCell("C2").alignment = { horizontal: "right" };
  ws.getRow(1).height = 24; ws.getRow(2).height = 20; ws.getRow(3).height = 4; for (let c = 1; c <= 8; c++) ws.getRow(3).getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: LIME } };
  const hr = ws.getRow(5); hr.height = 24;
  ["S.No", "Type ref", "Description", "Area", "Qty", "Unit", "Category", "Source"].forEach((t, i) => { const c = hr.getCell(i + 1); c.value = t; c.font = F({ bold: true, color: "FFFFFFFF" }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }; c.border = B; c.alignment = { horizontal: "center", vertical: "middle" }; });
  let r = 6;
  for (const f of fixtures) {
    const row = ws.getRow(r++); const grey = f.category === "exit" || f.category === "other";
    [f.sn, f.type_ref, f.description, f.area, f.qty || "TBC", f.unit, CAT[f.category] || f.category, f.source].forEach((v, j) => { const c = row.getCell(j + 1); c.value = v || ""; c.border = B; c.font = F({ size: 9.5, bold: j === 1, color: grey ? "FF8C8C8C" : "FF1F2140" }); c.alignment = { wrapText: true, vertical: "top", horizontal: [0, 4, 5].includes(j) ? "center" : "left" }; });
  }
  r++; ws.mergeCells(r, 1, r, 8); ws.getCell(r, 1).value = $("fixex").innerText.replace(/\n+/g, "   ·   "); ws.getCell(r, 1).font = F({ size: 9, italic: true }); ws.getCell(r, 1).alignment = { wrapText: true }; ws.getRow(r).height = 30;
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:5" };
  return wb.xlsx.writeBuffer();
}

/* ---------------- project register (shared database) ---------------- */
let db = null, user = null, uid = null, projectNo = null, projects = [], backupMeta = null, saveTimer = null;
const pad = n => String(n).padStart(4, "0");
function stripItems(items, maxCands = 6) { return (items || []).map(({ _checks, _lum, _open, rows, explanation, ...it }) => ({ ...it, cands: it.cands ? keepCands(it, maxCands) : undefined })); }
function keepCands(it, n) { const ids = [it.sel, it.rec?.best, it.rec?.alternative, it.rec?.closest]; return it.cands.filter((c, i) => ids.includes(c.id) || i < n); }
async function nextNo() {
  const ref = db.doc("meta/counter");
  for (let t = 0; t < 6; t++) {
    const lease = await ref.acquire({ holder: uid || "anon-" + Math.random().toString(36).slice(2), ttlMs: 5000 });
    if (lease.acquired) {
      const snap = await ref.get();
      const c = snap.data() || {}, recent = c.at && Date.now() - Date.parse(c.at) < 120000;     // a colleague's save still in flight keeps its number
      let n = Math.max(...projects.map(p => +p.no || 0), recent ? +c.last || 0 : 0, 0) + 1;     // otherwise next after the highest saved project – no skipped numbers
      for (let k = 0; k < 20; k++) { const ex = await db.doc("projects/p" + pad(n)).get(); if (!ex.exists) break; n++; }     // never reuse a number someone already saved
      await ref.set({ last: n, at: new Date().toISOString(), by: uid || "" });
      return n;
    }
    await new Promise(r => setTimeout(r, 600 + Math.random() * 600));
  }
  // never guess a number locally (two colleagues could get the same one) – the save retries on the next change
  throw new Error("project register busy");
}
function projectDoc() {
  const c = counts();
  return {
    no: projectNo, name: $("project").value || result.project || "Untitled project", customer: $("customer").value || result.customer || "",
    updated: new Date().toISOString(), by: uid || "", lines: result.items.length, counts: c,
    timeMin: result.timing ? Math.max(1, Math.round((result.timing.active || 0) / 60000)) : null, firstMin: result.timing && result.timing.firstMs ? Math.max(1, Math.round(result.timing.firstMs / 60000)) : null,
    exit: exitInfo, fixtures: fixtures.map(({ img, ...f }) => f), clientRows: clientRows.slice(0, 1500).map(({ img, ...r }) => ({ ...r, description: String(r.description).slice(0, 300) })), removed: removedItems.map(f => f.type_ref || f.description),
    result: { ...result, items: stripItems(result.items) }, rooms: rooms.map(({ _calc, ...r }) => r), boqLines,
    files: docs.map(d => d.name).slice(0, 60)
  };
}
/* Project numbers stay continuous and in save-time order: 1, 2, 3 … with no gaps (Lighting Design, 25 Nov 2026).
   If a number was skipped (a save that never finished) or two saves crossed, the master account renumbers the register
   by creation time – projects, their pictures and the counter move together. */
let healing = false;
async function healNumbers() {
  if (healing || !db || !projects.length) return;
  try { if (!(await window.HGisMaster(user))) return; } catch (e) { return; }
  const list = [...projects].sort((x, y) => String(x.created || x.updated || "").localeCompare(String(y.created || y.updated || "")) || (+x.no - +y.no));
  const moves = list.map((p, i) => ({ p, to: i + 1 })).filter(m => +m.p.no !== m.to);
  if (!moves.length) return;
  healing = true;
  try {
    const data = {}, imgs = {};
    for (const m of moves) { const s = await db.doc("projects/p" + pad(m.p.no)).get(); if (!s.exists) { healing = false; return; } data[m.p.no] = s.data();
      try { const im = await db.doc("projimg/p" + pad(m.p.no)).get(); if (im.exists) imgs[m.p.no] = im.data(); } catch (e) {} }
    for (const m of moves) { await db.doc("projects/p" + pad(m.to)).set({ ...data[m.p.no], no: m.to, renumberedFrom: +m.p.no });
      if (imgs[m.p.no]) { try { await db.doc("projimg/p" + pad(m.to)).set(imgs[m.p.no]); } catch (e) {} } }
    const newNos = new Set(list.map((p, i) => i + 1));
    for (const m of moves) if (!newNos.has(+m.p.no)) { try { await db.doc("projects/p" + pad(m.p.no)).delete(); } catch (e) {} try { await db.doc("projimg/p" + pad(m.p.no)).delete(); } catch (e) {} }
    await db.doc("meta/counter").set({ last: list.length, at: new Date().toISOString(), by: uid || "", healed: true });
    const mine = moves.find(m => +m.p.no === +projectNo); if (mine) { projectNo = mine.to; try { $("projNo").textContent = `Project #${projectNo}`; } catch (e) {} }
    setStatus3(`Project numbers tidied: ${moves.map(m => `#${m.p.no} → #${m.to}`).join(", ")}.`);
  } catch (e) { console.warn("renumber", e); }
  healing = false;
}
window.HGnextNo = () => nextNo(); window.HGpad = n => pad(n);
/* auto-save (Manu, 27 Nov 2026): every edit, comment, lock and option row is saved to the project straight away,
   again when the page is hidden or closed, and retried until it goes through – reopening shows the last edit. */
let saveDirty = false, saveRetry = null;
function setSave(st, t) { const c = $("saveChip"); if (!c) return; c.hidden = false; c.className = "savechip " + st; c.textContent = t; }
async function saveProject(isNew) {
  if (!result || isExample) return;
  if (!db) { saveDraft(); setSave("err", "Saved on this computer only – open the link signed in to Claude to save for the team"); return; }
  setSave("busy", "Saving…");
  try {
    if (isNew || !projectNo) { projectNo = await nextNo(); }
    const ref = db.doc("projects/p" + pad(projectNo));
    const body = projectDoc();
    if (isNew) body.created = body.updated;
    else {
      const old = projects.find(p => +p.no === +projectNo); body.created = old?.created || body.updated;
      // two colleagues on the same project: never overwrite a newer save by someone else – ask to refresh first
      // the last edit wins; a colleague's newer save is kept as a backup copy (projprev) so nothing is lost
      try { const cur = (await ref.get()).data(); if (cur && cur.by && cur.by !== (uid || "") && window.HGloadedAt && cur.updated && cur.updated > window.HGloadedAt) {
        try { await db.doc("projprev/p" + pad(projectNo)).set({ ...cur, keptAt: new Date().toISOString() }); } catch (e) {}
        setStatus(`A colleague also saved this project at ${new Date(cur.updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} – your latest edit is saved; their version is kept as a backup.`); } } catch (e) {}
    }
    body.digest = JSON.stringify(digest).slice(0, 60000);
    try { await ref.set(body); }
    catch (e) {
      if (e?.code !== "invalid_argument") throw e;
      delete body.digest; body.fixtures = fixtures.slice(0, 200); body.clientRows = (body.clientRows || []).map(r => ({ ...r, description: String(r.description).slice(0, 120) }));
      try { await ref.set(body); } catch (e2) { if (e2?.code !== "invalid_argument") throw e2; body.result = { ...result, items: stripItems(result.items, 1) }; body.boqLines = []; await ref.set(body); }
    }
    window.HGloadedAt = body.updated; saveDirty = false; clearTimeout(saveRetry);
    $("projNo").textContent = `Project #${projectNo}`; $("projNo").hidden = false;
    setSave("ok", `✓ Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
    saveProjImages();
  } catch (e) {
    saveDirty = true; clearTimeout(saveRetry); saveRetry = setTimeout(() => saveProject(false), 15000);
    setSave("err", "Not saved yet – retrying");
    setStatus(e?.code === "quota_exceeded" ? "Project register is full – download a backup and delete old projects." : "Could not save to the project register – it retries every 15 seconds. Your edits are also kept on this computer.", true);
  }
}
/* client pictures per fixture type are kept in their own record (projimg/pNNNN) so reopened projects show them too */
let lastImgSig = "";
async function saveProjImages() {
  if (!db || !projectNo) return;
  const imgs = {}; fixtures.forEach((f, i) => { if (f.img) imgs[i] = f.img; });
  const sig = projectNo + ":" + Object.keys(imgs).join(","); if (!Object.keys(imgs).length || sig === lastImgSig) return;
  let total = Object.values(imgs).reduce((s, b) => s + b.length, 0);
  if (total > 850000) { const keep = Math.floor(850000 / Object.keys(imgs).length); for (const k in imgs) if (imgs[k].length > keep) delete imgs[k]; }
  try { await db.doc("projimg/p" + pad(projectNo)).set({ no: projectNo, imgs }); lastImgSig = sig; } catch (e) { console.warn("pictures not saved", e); }
}
async function loadProjImages(no) {
  if (!db) return;
  try { const s = await db.doc("projimg/p" + pad(no)).get(); const im = s.exists ? (s.data().imgs || {}) : {};
    let n = 0; for (const k in im) if (fixtures[+k]) { fixtures[+k].img = im[k]; n++; }
    if (n) { lastImgSig = no + ":" + Object.keys(im).join(","); render(); }
  } catch (e) {}
}
function saveSoon() { saveDirty = true; clearTimeout(saveTimer); setSave("busy", "Saving…"); saveTimer = setTimeout(() => saveProject(false), 700); }
function saveNow() { clearTimeout(saveTimer); try { saveDraft(); } catch (e) {} if (saveDirty && result && !isExample) saveProject(false); }
window.HGsaveNow = saveNow;
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveNow(); });
window.addEventListener("pagehide", saveNow);
window.addEventListener("beforeunload", saveNow);
function openProject(p) {
  if (p && p.type === "plan") { if (window.HGopenPlan) window.HGopenPlan(p); return; }     // plan analyzer project
  window.HGloadedAt = p && p.updated;
  try { if (projectNo && +projectNo !== +p.no && saveDirty) saveNow(); } catch (e) {}
  // edits made on this computer that never reached the register (closed too fast, offline) win over the older saved copy
  let localNewer = false;
  try { const dr = loadDraft(); if (dr && dr.result && +dr.projectNo === +p.no && dr.t > Date.parse(p.updated || 0) + 1500) {
    p = { ...p, result: dr.result, rooms: dr.rooms || p.rooms, boqLines: dr.boqLines || p.boqLines, fixtures: dr.fixtures && dr.fixtures.length ? dr.fixtures : p.fixtures, clientRows: dr.clientRows || p.clientRows, exit: dr.exitInfo || p.exit, digest: dr.digest ? JSON.stringify(dr.digest) : p.digest }; localNewer = true; } } catch (e) {}
  result = p.result; result.items = result.items || []; rooms = p.rooms || []; boqLines = p.boqLines || []; fixtures = p.fixtures || []; clientRows = p.clientRows || []; exitInfo = p.exit || null;
  removedItems = (p.removed || []).map(x => ({ description: x, category: "other" }));
  try { digest = p.digest ? JSON.parse(p.digest) : digest; } catch (e) {}

  $("customer").value = p.customer || ""; $("project").value = p.name || "";
  docs.forEach(d => d.used = true);
  projectNo = p.no; isExample = false; validateAll(); renderFixtures(); loadProjImages(p.no);
  result.questions = result.questions || []; try { $("qSearch").value = result.uiSearch || ""; } catch (e) {}
  $("projNo").textContent = `Project #${projectNo}`; $("projNo").hidden = false;
  reveal(["secFix", "secProp", "secPrev", "secQt"]); if (window.qtPrefill) qtPrefill(); render(); renderRooms(); renderDash(); showPageView(true);
  $("secProp").scrollIntoView({ behavior: "smooth", block: "start" });
  if (localNewer) { saveDirty = true; saveSoon(); setStatus("Your latest edits from this computer were restored and are being saved."); }
  else setSave("ok", `✓ Saved ${p.updated ? new Date(p.updated).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}`);
}
function renderProjects() {
  const q = ($("projSearch").value || "").toLowerCase();
  const list = projects.filter(p => !q || `${p.no} ${p.name} ${p.customer}`.toLowerCase().includes(q));
  $("projEmpty").hidden = !!projects.length || !db; $("projNoDb").hidden = !!db;
  try { const nm = window.HGmeName || ""; $("projSrc").textContent = db ? `Shared register – ${projects.length} project${projects.length === 1 ? "" : "s"}, the same list for every colleague${nm ? ` · you are signed in as ${nm}` : ""}.` : ""; } catch (e) {}
  $("projBody").innerHTML = list.map(p => {
    const c = p.counts || {};
    return `<tr class="rowlink" tabindex="0" data-open="${esc(p.no)}" title="Open this project"><td class="c"><b>${esc(p.no)}</b></td><td><b>${esc(p.name)}</b>${p.type === "plan" ? ' <span class="pill s-Plan">Plan count</span>' : ""}${p.files && p.files.length ? `<div class="sub">${esc(p.files.slice(0, 3).join(", "))}${p.files.length > 3 ? "…" : ""}</div>` : ""}</td><td>${esc(p.customer)}</td>
      <td class="c">${p.created ? new Date(p.created).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : ""}</td><td class="c">${esc(p.lines)}</td>
      <td>${["Complied", "Deviation", "To Confirm", "Excluded"].filter(k => c[k]).map(k => `<span class="pill s-${k.replace(" ", "")}">${c[k]} ${k}</span>`).join(" ")}</td>
      <td class="c">${p.exit ? esc(p.exit.qty || p.exit.lines) : "–"}</td><td class="c"><button class="btn small ghost" data-runp="${esc(p.no)}" title="Open and re-check every line with the current rules and catalogue">Run</button></td></tr>`;
  }).join("");
  $("projBody").querySelectorAll("[data-open]").forEach(b => b.onkeydown = e => { if (e.key === "Enter" && e.target === b) b.click(); });
  $("projBody").querySelectorAll("[data-open]").forEach(b => b.onclick = e => { if (e.target.closest("button,a,input,select")) return; const p = projects.find(x => String(x.no) === b.dataset.open); if (p) openProject(JSON.parse(JSON.stringify(p))); });
  // Run: re-check a saved project with today's rules and catalogue (no re-upload, no AI)
  $("projBody").querySelectorAll("[data-runp]").forEach(b => b.onclick = async () => { const p = projects.find(x => String(x.no) === b.dataset.runp); if (!p) return;
    b.disabled = true; b.textContent = "Running…"; openProject(JSON.parse(JSON.stringify(p)));
    await new Promise(r => setTimeout(r, 400)); const rc = $("qRecheck"); if (rc) rc.click(); });
  const last = backupMeta?.last ? new Date(backupMeta.last) : null;
  const due = projects.length && (!last || Date.now() - last.getTime() > 7 * 864e5);
  $("backupDue").hidden = !due;
  $("backupInfo").textContent = last ? `Last backup: ${last.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "No backup yet";
  $("regCount").textContent = projects.length ? `${projects.length} project${projects.length > 1 ? "s" : ""}${due ? " · backup due" : ""}` : "";
}
$("projSearch").oninput = renderProjects;

/* ---------------- weekly backup ---------------- */
function backupHTML() {
  const when = new Date();
  const data = JSON.stringify({ app: "Hansagreen BOQ Analyzer", version: 1, created: when.toISOString(), projects }).replace(/</g, "\\u003c");
  const reg = projects.map(p => `<tr><td>${esc(p.no)}</td><td>${esc(p.name)}</td><td>${esc(p.customer)}</td><td>${p.created ? new Date(p.created).toLocaleDateString("en-GB") : ""}</td><td>${esc(p.lines)}</td><td>${Object.entries(p.counts || {}).map(([k, v]) => `${v} ${esc(k)}`).join(", ")}</td><td>${p.exit ? esc(p.exit.qty || p.exit.lines) : "–"}</td></tr>`).join("");
  const sections = projects.map(p => `<section><h2>#${esc(p.no)} · ${esc(p.name)}</h2><p class="m">Customer: ${esc(p.customer || "—")} · Created: ${p.created ? new Date(p.created).toLocaleString("en-GB") : ""} · Updated: ${p.updated ? new Date(p.updated).toLocaleString("en-GB") : ""}${p.exit ? ` · Exit lights: ${esc(p.exit.qty || p.exit.lines)} (not quoted)` : ""}</p>
    <table><thead><tr><th>S.No</th><th>Type / Area</th><th>Requirement</th><th>Proposed product</th><th>Model No.</th><th>Qty</th><th>Status</th><th>Remarks</th></tr></thead><tbody>
    ${(p.result?.items || []).map(it => `<tr><td>${esc(it.sn)}</td><td>${esc(it.type_area).replace(/\n/g, "<br>")}</td><td>${esc(it.requirement)}</td><td><b>${esc(it.product_type)}</b><br>${esc(it.model)} ${esc(it.power || "")}<br><small>${[it.efficacy, it.ip, it.cct, it.size].filter(Boolean).map(esc).join(" · ")}</small>${it.extra ? `<br><i>${esc(it.extra)}</i>` : ""}</td><td>${esc(it.model_no)}</td><td>${esc(it.qty)} ${esc(it.unit || "")}</td><td>${esc(it.status)}</td><td>${esc(it.remarks)}</td></tr>`).join("")}
    </tbody></table>${(p.result?.questions || []).length ? `<h3>Points to confirm</h3><ol>${p.result.questions.map(q => `<li>${esc(q)}</li>`).join("")}</ol>` : ""}${(p.result?.notes || []).length ? `<h3>Notes</h3><ol>${p.result.notes.map(q => `<li>${esc(q)}</li>`).join("")}</ol>` : ""}</section>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BOQ Analyzer backup ${when.toISOString().slice(0, 10)}</title>
<style>body{font:12px/1.45 Arial,sans-serif;color:#1f2140;margin:0;padding:24px;max-width:1200px;margin:auto}h1{color:#272554;border-bottom:4px solid #93bc42;padding-bottom:8px}h2{color:#272554;margin-top:28px;border-bottom:2px solid #93bc42;padding-bottom:4px}h3{color:#272554;font-size:13px}.m{color:#6a6e8a}table{width:100%;border-collapse:collapse;margin-top:6px}th{background:#272554;color:#fff;padding:6px;font-size:11px;text-align:left}td{border:1px solid #c9cbd9;padding:5px;vertical-align:top}section{page-break-before:always}</style></head><body>
<h1>Hansagreen BOQ Analyzer – Project backup</h1><p class="m">Created ${when.toLocaleString("en-GB")} · ${projects.length} project(s). Keep this file safe. To restore, open the BOQ Analyzer → Projects → Restore from backup, and choose this file.</p>
<table><thead><tr><th>No.</th><th>Project</th><th>Customer</th><th>Created</th><th>Lines</th><th>Status</th><th>Exit lights</th></tr></thead><tbody>${reg}</tbody></table>
${sections}
<script type="application/json" id="hg-backup-data">${data}</script></body></html>`;
}
$("backupBtn").onclick = async () => {
  if (!projects.length) { setStatus3("No projects to back up yet."); return; }
  if (!downloads) { setStatus3("Download is not available in this view.", true); return; }
  try {
    await downloads.save({ filename: `BOQ_Analyzer_backup_${new Date().toISOString().slice(0, 10)}.html`, data: backupHTML() });
    if (db) { try { await db.doc("meta/backup").set({ last: new Date().toISOString(), by: uid || "", projects: projects.length }); } catch (e) {} }
    setStatus3("Backup saved. Keep the file in your backup folder.");
  } catch (e) { setStatus3(e?.code === "declined" ? "Backup cancelled." : "Could not save the backup.", e?.code !== "declined"); }
};
$("restoreBtn").onclick = () => $("restoreFile").click();
$("restoreFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  if (!db) { setStatus3("Restore needs the project register (open the page inside Claude).", true); return; }
  try {
    const txt = await f.text();
    const m = txt.match(/<script type="application\/json" id="hg-backup-data">([\s\S]*?)<\/script>/);
    const data = JSON.parse(m ? m[1] : txt);
    let added = 0, skipped = 0;
    for (const p of data.projects || []) {
      if (!p || !p.no) continue;
      if (projects.some(x => +x.no === +p.no)) { skipped++; continue; }
      await db.doc("projects/p" + pad(p.no)).set(p); added++;
    }
    const maxNo = Math.max(0, ...projects.map(p => +p.no || 0), ...(data.projects || []).map(p => +p.no || 0));
    const cref = db.doc("meta/counter"); const cur = await cref.get(); if (+(cur.data()?.last || 0) < maxNo) await cref.set({ last: maxNo });
    setStatus3(`Restore done: ${added} project(s) added, ${skipped} already in the register.`);
  } catch (err) { setStatus3("That file is not a BOQ Analyzer backup.", true); }
};
function setStatus3(t, err) { $("status3").textContent = t; $("status3").className = "status" + (err ? " err" : ""); }
async function startRegister() {
  try { db = await window.claude?.use("db"); } catch (e) { db = null; }
  try { lessonsLoad(); } catch (e) {}
  try { user = await window.claude?.use("user"); uid = user ? await user.id() : null; } catch (e) { uid = null; }
  try { const me = user && user.me && await user.me(); window.HGmeName = (me && me.name) || ""; } catch (e) {}
  renderProjects();
  if (!db) return;
  const timer = setTimeout(() => setStatus3("The project register can't be reached yet."), 10000);
  db.collection("projects").orderBy("no", "desc").limit(1000).onSnapshot(snap => {
    if (!snap.metadata.fromCache) { clearTimeout(timer); setStatus3(""); }
    projects = snap.docs.map(d => d.data()); renderProjects();
    if (!snap.metadata.fromCache) setTimeout(healNumbers, 1500);
  }, () => { clearTimeout(timer); setStatus3("The project register is not available right now.", true); });
  db.doc("meta/backup").onSnapshot(s => { backupMeta = s.exists ? s.data() : null; renderProjects(); }, () => {});
  db.collection("decisions").limit(1000).onSnapshot(snap => { history = snap.docs.map(d => d.data()); renderDsLib(); }, () => {});
  db.collection("datasheets").limit(500).onSnapshot(snap => { datasheets = snap.docs.map(d => ({ id: d.id, ...d.data() })); renderDsLib(); if (result && !isExample) { validateAll(); render(); renderDash(); } }, () => {});
}

/* ---------------- validation ---------------- */
function validateAll() {
  if (!result || !DATA) return;
  for (const it of result.items) {
    if (it.acc) continue;     // profile / driver row: not matched against the catalogue
    if (it.status === "To confirm") it.status = "To Confirm";
    if (it.req && it.cands) evalItem(it);
    else { const v = E.validateItem(it, DATA.catalogue); it._checks = v.checks; it._lum = v.lumens; }
  }
}
function needsCheck(it) { return it.rows ? it.status === "Deviation" : (it._checks || []).some(c => c.level === "warn"); }
// a product typed or chosen by the engineer: build a verified candidate from the catalogue code
/* Same BOQ line again → same product as before (Manu, 25 Nov 2026: "if you have done one thing, don't change it again and again").
   The earlier projects in the register are searched for the identical client line; its product is used again. */
/* Lessons from comments (Manu, 26 Nov 2026): every line corrected by a comment is saved for the whole team;
   the next time the same client line comes in, the corrected product (and efficacy) is used straight away. */
const lessonKey = it => String((it.req && it.req.raw) || [String(it.type_area || "").split("\n")[0], it.requirement].join(" ")).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 400);
let LESSONS = null;
function lessonsLoad() { if (LESSONS || typeof db === "undefined" || !db) return; LESSONS = {};
  try { db.collection("lessons").limit(3000).onSnapshot(s => { LESSONS = {}; s.docs.forEach(d => { const x = d.data(); if (x && x.k) LESSONS[x.k] = x; }); }, () => {}); } catch (e) {} }
window.HGsaveLesson = async (it, note) => {
  const c = (it.cands || []).find(x => x.id === it.sel); if (!c || typeof db === "undefined" || !db) return;
  const k = lessonKey(it); let h = 0; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const rec = { k, cand: JSON.parse(JSON.stringify(c)), model: c.model, code: c.code, effUser: it.effUser || null, note: String(note || "").slice(0, 300), at: new Date().toISOString(), by: (typeof uid !== "undefined" && uid) || "" };
  try { await db.doc("lessons/L" + (h >>> 0).toString(36) + k.length).set(rec); (LESSONS = LESSONS || {})[k] = rec; } catch (e) { console.warn("lesson", e); }
};
function reusePrev() {
  const N = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 400);
  const key = it => N((it.req && it.req.raw) || [String(it.type_area || "").split("\n")[0], it.requirement].join(" "));
  lessonsLoad();
  const P = (typeof projects !== "undefined" ? projects : []).filter(p => p && p.result && p.result.items && p.type !== "plan").sort((x, y) => String(x.updated || x.created || "").localeCompare(String(y.updated || y.created || "")));
  const map = new Map(); P.forEach(p => p.result.items.forEach(x => { if (x.model && x.model_no && x.sel) map.set(key(x), { p, x }); }));
  let n = 0;
  (result.items || []).forEach(it => { if (!it.req) return; const L = (LESSONS || {})[lessonKey(it)];
    if (L && L.cand) { const c = L.cand; it.cands = (it.cands || []).filter(z => z.id !== c.id).concat([c]); if (L.effUser) it.effUser = L.effUser; applyCandidate(it, c); it.userPick = c.code;
      it.reused = "comment"; it.rationale = `Corrected earlier by a comment: “${L.note}”.`; n++; it._lesson = 1; } });
  (result.items || []).forEach(it => { if (it._lesson) { delete it._lesson; return; } const h = map.get(key(it)); if (!h || !it.req) return; const prev = h.x;
    if (it.model === prev.model && String(it.model_no) === String(prev.model_no)) return;
    if (((it.cands || [])[0] || {}).why && it.cands[0].why.includes("client named this Hansagreen product") && prev.model !== it.cands[0].model) return;     // the client named our product – keep it
    let c = (prev.cands || []).find(z => z.id === prev.sel) || null;
    if (c) it.cands = (it.cands || []).filter(z => z.id !== c.id).concat([c]); else c = candFromCode(it, String(prev.model_no).replace(/\s*\(.*$/, ""));
    if (!c) return;
    applyCandidate(it, c); it.userPick = c.code; it.reused = h.p.no; it.rationale = `Same product as project #${h.p.no} for this BOQ line.`; n++; });
  return n;
}
// beam angle: the nearest beam our product page lists for this product (Manu, 26 Nov 2026); otherwise the client's beam
window.HG_WEB = window.HG_WEB || {};
try { fetch("webspec.json?v=20261126").then(r => r.ok ? r.json() : {}).then(j => { window.HG_WEB = j || {}; }).catch(() => {}); } catch (e) {}
function beamFor(c, want) {
  const W = (window.HG_WEB || {})[String(c.model || "").toUpperCase()], L = W && W.beams || [];
  if (!L.length) return `${want}°`;
  const near = L.reduce((b, x) => Math.abs(x - want) < Math.abs(b - want) ? x : b, L[0]);
  return near === want ? `${near}°` : `${near}° (nearest to ${want}°)`;
}
function candFromCode(it, code) {
  const hit = M.findByCode(code, { model: it.model, types: (M.TYPES[it.req?.fixture_type] || {}).primary }); if (!hit) return null;
  const pick = M.chooseWatt(hit.fam, it.req || M.normReq({}));
  const c = { id: norm(pick.mem.c) + (pick.custom ? "-" + pick.w : ""), type: hit.fam.type, model: hit.fam.model, code: pick.mem.c, w: pick.w, custom: pick.custom, wOk: pick.ok, wMax: hit.fam.wMax,
    eff: pick.mem.e, ip: pick.mem.ip, size: pick.mem.sz, img: pick.mem.i, lumens: pick.mem.eff ? [pick.w * pick.mem.eff[0], pick.w * pick.mem.eff[1]] : null, tier: 0, score: 0, why: ["chosen by engineer"], dev: [] };
  it.cands = (it.cands || []).filter(x => x.id !== c.id).concat([c]);
  return c;
}

/* ---------------- draft auto-save ---------------- */
const DRAFT = "hg-boq-draft-v1";
function saveDraft() {
  if (isExample || !result) return;
  try { localStorage.setItem(DRAFT, JSON.stringify({ t: Date.now(), projectNo, fixtures: fixtures.map(({ img, ...f }) => f), clientRows: clientRows.map(({ img, ...r }) => r), exitInfo, result, rooms: rooms.map(({ _calc, ...r }) => r), boqLines, digest, customer: $("customer").value, project: $("project").value })); } catch (e) {}
}
function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { return null; } }
function dropDraft() { try { localStorage.removeItem(DRAFT); } catch (e) {} }

/* ---------------- quantities ---------------- */
function estTotals() { return rooms.length ? E.totals(rooms, result?.items || []) : {}; }
function qtyOf(it) {
  const t = estTotals(); const blank = (!it.qty || /TBC/i.test(it.qty)) && !it._manualQty;
  const tk = String(it.parentSn && !it.sub ? it.parentSn : it.sn);
  if (blank && useEst && t[tk] !== undefined) return { q: String(t[tk]), est: true };
  return { q: it.qty || "TBC", est: false };
}
function renderRooms() {
  $("qcard").hidden = !rooms.length;
  if (!rooms.length) return;
  const items = (result?.items || []).filter(isProduct);
  const opt = (sel) => `<option value=""></option>` + items.map(it => `<option value="${esc(it.sn)}" ${String(sel) === String(it.sn) ? "selected" : ""}>${esc(it.sn)} – ${esc(it.model)}</option>`).join("");
  E.totals(rooms, result?.items || []);
  $("rbody").innerHTML = rooms.map((r, i) => {
    const c = r._calc;
    const inp = (f, w) => `<input data-i="${i}" data-f="${f}" value="${esc(r[f])}" style="width:${w}px" aria-label="${f} for ${esc(r.no)}">`;
    return `<tr><td>${esc(r.no)}</td><td>${esc(r.name)}</td><td>${esc(r.level)}</td><td>${inp("area", 58)}</td><td>${inp("L", 46)}</td><td>${inp("W", 46)}</td><td>${inp("hm", 40)}</td><td>${inp("lux", 46)}</td>
      <td><select data-i="${i}" data-f="fitting_sn">${opt(r.fitting_sn)}</select></td>
      <td><select data-i="${i}" data-f="em">${["pack", "central", "none"].map(v => `<option ${r.em === v ? "selected" : ""}>${v}</option>`).join("")}</select></td>
      <td class="c">${c ? c.K : "–"}</td><td class="c">${c ? c.UF : "–"}</td><td class="c">${c ? `${c.nx}×${c.ny}` : "–"}</td><td class="c"><b>${c ? c.qty : "–"}</b></td><td class="c">${c ? c.em : "–"}</td>
      <td class="${/check|estimated|Enter/i.test(r.src) ? "warn" : ""}">${esc(r.src)}</td></tr>`;
  }).join("");
  $("rbody").querySelectorAll("input,select").forEach(el => el.onchange = () => {
    const r = rooms[+el.dataset.i]; r[el.dataset.f] = el.value;
    if (["L", "W"].includes(el.dataset.f) && +r.L && +r.W) r.area = +(r.L * r.W).toFixed(1);
    if (/Enter/.test(r.src) && r.area) r.src = "Entered";
    renderRooms(); render(); saveDraft(); saveSoon();
  });
  const chk = rooms.filter(r => /check|estimated|Enter/i.test(r.src)).sort((a, b) => (+b.area || 999) - (+a.area || 999)).slice(0, 6);
  $("qcheck").innerHTML = chk.length ? `<b>Check these first:</b> ` + chk.map(r => `${esc(r.no)} ${esc(r.name)} (${+r.area ? r.area + " m²" : "no area"}${r._calc ? `, ${r._calc.qty} fittings` : ""})`).join(" · ") : "";
  $("qcheck").hidden = !chk.length;
  const t = estTotals();
  $("qsum").innerHTML = Object.entries(t).map(([sn, q]) => { const it = items.find(x => String(x.sn) === sn); return `<span class="pill" style="background:var(--soft)">${esc(sn)} ${esc(it?.model || "")}: <b>${q}</b></span>`; }).join("");
}
$("addroom").onclick = () => { rooms.push({ no: "R" + (rooms.length + 1), name: "New room", level: "", area: "", L: "", W: "", hm: 3, lux: 300, fitting_sn: "", em_sn: "", em: "pack", src: "Entered" }); renderRooms(); };
$("useEst").onchange = e => { useEst = e.target.checked; render(); };

/* ---------------- render proposal ---------------- */
let editMode = false;
function render() {
  const r = result || window.HG_EXAMPLE;
  if (!result && DATA && !r._v) { r.items.forEach(it => { const v = E.validateItem(it, DATA.catalogue); it._checks = v.checks; it._lum = v.lumens; }); r._v = 1; }
  $("editBtn").hidden = isExample;
  $("editBtn").textContent = editMode ? "Done editing" : "Edit table";
  const c = {}; (r.items || []).forEach(it => c[it.status] = (c[it.status] || 0) + 1);
  const nCheck = (r.items || []).filter(needsCheck).length, nOk = (r.items || []).filter(it => (it._checks || []).some(x => x.level === "ok")).length;
  $("summary").innerHTML = `<span class="pill" style="background:var(--soft)">${(r.items || []).length} line items</span>` +
    ["Complied", "Deviation", "To Confirm", "Excluded"].filter(s => c[s]).map(s => `<span class="pill s-${s.replace(" ", "")}">${c[s]} ${s}</span>`).join("") +
    ((r.items || []).some(it => it.rows) ? "" : (nOk ? `<span class="pill chk-ok">✓ ${nOk} verified against catalogue</span>` : "") + (nCheck ? `<span class="pill chk-warn">⚠ ${nCheck} need checking</span>` : ""));
  $("tbody").innerHTML = (r.items || []).map((it, idx) => {
    const th = isProduct(it) ? thumbFor(it) : null, q = qtyOf(it);
    const prod = isProduct(it)
      ? `<div class="ptype">${esc(it.product_type)}</div><div class="pmodel">${esc(it.model)}</div><div class="spec">${esc(specLines(it).join("\n"))}</div>${it.extra ? `<div class="extra">${esc(it.extra)}</div>` : ""}${it._lum ? `<div class="lum">≈ ${it._lum[0].toLocaleString()}–${it._lum[1].toLocaleString()} lm</div>` : ""}`
      : `<div class="ptype">${esc(it.product_type)}</div><div class="extra" style="color:var(--dev-fg)">${esc(it.model || "Not in our product range")}</div>`;
    const warns = (it._checks || []).filter(x => x.level === "warn"), fixes = (it._checks || []).filter(x => x.level === "fix");
    const vr = it.rows ? it.rows.filter(r => r.result !== "Not Applicable") : null;
    const badge = vr ? `<div class="cbadge ${it.status === "Complied" ? "ok" : "warn"}">${vr.filter(r => r.result === "Complied").length}/${vr.length} verified</div>` : warns.length ? `<div class="cbadge warn" title="${esc(warns.map(w => w.text).join("\n"))}">⚠ Check</div>` : (it._checks || []).length ? `<div class="cbadge ok" title="${esc(fixes.map(f => f.text).join("\n") || "Verified")}">✓ Verified</div>` : "";
    const qtyCell = editMode ? `<input class="ed" data-i="${idx}" data-f="qty" value="${esc(q.est ? q.q : it.qty)}" aria-label="Quantity ${esc(it.sn)}">`
      : `<b>${esc(q.q)}</b> ${/^\d/.test(q.q) ? esc(it.unit || "") : ""}${q.est ? '<div class="est">estimate</div>' : ""}`;
    const stCell = editMode ? `<select class="ed" data-i="${idx}" data-f="status">${["Complied", "Deviation", "To Confirm", "Excluded"].map(s => `<option ${s === it.status ? "selected" : ""}>${s}</option>`).join("")}</select>`
      : `<span class="pill s-${esc(String(it.status).replace(" ", ""))}">${esc(it.status)}</span>${badge}`;
    const mnCell = editMode && isProduct(it) ? `<input class="ed" list="codes" data-i="${idx}" data-f="model_no" value="${esc(it.model_no)}" aria-label="Model number ${esc(it.sn)}" style="width:150px">` : esc(it.model_no || "—");
    const remCell = editMode ? `<textarea class="ed" data-i="${idx}" data-f="remarks" aria-label="Remarks ${esc(it.sn)}">${esc(it.remarks)}</textarea>`
      : `${esc(it.remarks).replace(/\n/g, "<br>")}${!it.rows && warns.length ? `<div class="wbox">${warns.map(w => `<div>⚠ ${esc(w.text)}</div>`).join("")}</div>` : ""}`;
    const det = !isExample && it.req ? `<button class="btn ghost small detbtn" data-det="${idx}" aria-expanded="${!!it._open}">${it._open ? "Hide" : "Details"}</button>` : "";
    return `<tr${needsCheck(it) ? ' class="rowwarn"' : ""}><td class="c">${esc(it.sn)}${det}</td><td><b style="color:var(--navy);white-space:pre-line">${esc(it.type_area)}</b></td>
      <td style="white-space:pre-line">${esc(it.requirement)}</td><td class="c">${th ? `<img alt="" src="data:image/jpeg;base64,${th}">` : ""}</td>
      <td>${prod}</td><td class="c mono">${mnCell}</td><td class="c">${qtyCell}</td>
      <td class="c">${stCell}</td><td style="white-space:pre-line">${remCell}</td></tr>` + (it._open && !isExample ? `<tr class="detrow"><td colspan="9">${detailHTML(it, idx)}</td></tr>` : "");
  }).join("");
  wireDetail();
  $("tbody").querySelectorAll(".ed").forEach(el => el.onchange = () => {
    const it = result.items[+el.dataset.i], f = el.dataset.f;
    if (f === "model_no") {
      if (it.req) { const c = candFromCode(it, el.value); if (c) { applyCandidate(it, c); recordDecision(it, "select", c, "Changed manually in the table"); } else setStatus2(`Code ${el.value} not found in the DATABOOK.`, true); }
      else { const hit = E.findIn(DATA.catalogue, { model_no: el.value }); if (hit) { it.model_no = hit.c; it.model = hit.m; it.product_type = hit.t.toUpperCase(); it.power = hit.p; it.efficacy = ""; it.ip = ""; it.size = ""; } else it.model_no = el.value; }
    } else if (f === "status") { it[f] = el.value; it.manualStatus = el.value; } else it[f] = el.value;
    if (f === "qty") it._manualQty = true;
    validateAll(); saveDraft(); saveSoon(); render();
  });
  $("qs").innerHTML = (r.questions || []).map(q => `<li>${esc(q)}</li>`).join("") || "<li>No assumptions needed.</li>";
  $("notes").innerHTML = (r.notes || []).map(q => `<li>${esc(q)}</li>`).join("");
  if (!isExample) { if (r.customer && !$("customer").value) $("customer").value = r.customer; if (r.project && !$("project").value) $("project").value = r.project; }
}
$("editBtn").onclick = () => { editMode = !editMode; render(); if (!editMode && pageView) showPageView(true); };

/* ---------------- ask Claude ---------------- */
let askLog = [];
async function askClaude() {
  const q = $("askBox").value.trim(); if (!q || !result || !sample) return;
  $("askBox").value = ""; askLog.push({ q, a: "Thinking…" }); renderAsk();
  ctl = new AbortController(); $("askBtn").disabled = true;
  const compact = result.items.map(it => ({ sn: it.sn, description: it.requirement, status: it.status, product: `${it.model} ${it.model_no}`, requirement: it.req ? Object.fromEntries(Object.entries(it.req).filter(([k, v]) => v && (typeof v !== "object" || Object.keys(v).length) && k !== "raw")) : undefined,
    compliance: (it.rows || []).filter(r => r.result !== "Not Applicable").map(r => `${r.param}: ${r.req} → ${r.off} = ${r.result}`), alternatives: (it.cands || []).slice(0, 4).map(c => `${c.model} ${c.code} ${c.w}W ${c.ip}`) }));
  try {
    const out = await askJSON(`You are the lighting technical engineer behind this proposal. Answer the user's question about it.
CONSOLIDATED FIXTURES: ${JSON.stringify(fixtures.map(f => ({ sn: f.sn, type_ref: f.type_ref, description: f.description, qty: f.qty, category: f.category, refs: f.refs, flags: f.flags }))).slice(0, 30000)}
PROPOSAL (with compliance results computed from the DATABOOK and datasheets): ${JSON.stringify(compact).slice(0, 120000)}
${catBlock()}
EARLIER Q&A: ${JSON.stringify(askLog.slice(-5, -1).map(x => ({ q: x.q, a: x.a })))}
THE USER ASKS: ${q}

Answer in 1-5 clear sentences using the compliance results (never claim a value that is not verified). If the user asks for a change, return it as changes: req_updates = requirement fields to change (same field names as "requirement"), select_code = a DATABOOK code to use instead (only if the user asks for a different product, or a clearly better catalogue product exists).
Reply with only JSON: {"answer":"","changes":[{"sn":"","req_updates":{},"select_code":""}]}`, { tier: "complex" });
    askLog[askLog.length - 1].a = out?.answer || "Done.";
    const changed = [];
    for (const ch of out?.changes || []) {
      const it = result.items.find(x => norm(x.sn) === norm(ch.sn)); if (!it || !it.req) continue;
      if (ch.req_updates && Object.keys(ch.req_updates).length) {
        const raw = { ...reqToRaw(it.req), ...ch.req_updates };
        it.req = M.normReq(raw); it.cands = M.rank(it.req, history, 6);
      }
      let c = ch.select_code ? candFromCode(it, ch.select_code) : null;
      if (!c) c = (it.cands || []).find(x => x.id === it.sel) || (it.cands || [])[0];
      if (c) applyCandidate(it, c); else evalItem(it);
      changed.push(it.sn);
    }
    if (changed.length) { askLog[askLog.length - 1].changed = changed; render(); renderDash(); if (pageView) showPageView(true); saveDraft(); saveSoon(); }
  } catch (e) { askLog[askLog.length - 1].a = errText(e); }
  finally { $("askBtn").disabled = false; renderAsk(); }
}
function reqToRaw(r) {
  // projects saved before 22 Nov stored lumens as a ±10 % band – go back to the stated figure
  const lg = r.lumen && r.lumen.v && Math.abs((r.lumen.min || 0) - r.lumen.v * 0.9) < 1 && Math.abs((r.lumen.max || 0) - r.lumen.v * 1.1) < 1;
  return { raw: r.raw, fixture_type: r.fixture_type, mounting: r.mounting, watt: r.watt?.v, watt_op: r.watt?.op, lumen: r.lumen?.v, lumen_min: lg ? null : r.lumen?.min, lumen_max: lg ? null : r.lumen?.max, efficacy_min: r.efficacy_min, ip: r.ipAsked || r.ip, ik: r.ik, cct: r.cct,
    cri_min: r.cri_min, ugr_max: r.ugr_max, dim_L: r.dims?.L, dim_W: r.dims?.W, dim_H: r.dims?.H, dim_D: r.dims?.D, cutout_min: r.cutout?.min, cutout_max: r.cutout?.max, beam: r.beam, control: r.control, finish: r.finish,
    emergency: r.emergency, missing: r.missing, conflicts: r.conflicts, per_metre: !!(r.perM || r.lumenPerM), not_in_range: r.not_in_range || "" };
}


/* ---------- pictures inside a client's Excel BOQ: which row each one sits on (shown beside the client line) ---------- */
async function xlsxRowImages(buf, wb) {
  const out = [];
  try {
    const zip = await JSZip.loadAsync(buf), P = new DOMParser();
    const rd = async p => { const f = zip.file(p); return f ? P.parseFromString(await f.async("text"), "application/xml") : null; };
    const rels = async p => { const x = await rd(p); const m = {}; if (x) for (const r of x.getElementsByTagName("Relationship")) m[r.getAttribute("Id")] = r.getAttribute("Target"); return m; };
    const res = (base, t) => { if (t.startsWith("/")) return t.slice(1); const parts = base.split("/"); parts.pop(); for (const s of t.split("/")) { if (s === "..") parts.pop(); else if (s !== ".") parts.push(s); } return parts.join("/"); };
    const wbx = await rd("xl/workbook.xml"), wbr = await rels("xl/_rels/workbook.xml.rels"); if (!wbx) return out;
    for (const s of wbx.getElementsByTagName("sheet")) {
      const name = s.getAttribute("name"), sp = res("xl/workbook.xml", wbr[s.getAttribute("r:id")] || ""); if (!sp) continue;
      const sr = await rels(sp.replace(/([^/]+)$/, "_rels/$1.rels"));
      const ws = wb.Sheets[name];
      for (const t of Object.values(sr).filter(t => /drawing\d*\.xml$/.test(t))) {
        const dp = res(sp, t), dx = await rd(dp), dr = await rels(dp.replace(/([^/]+)$/, "_rels/$1.rels")); if (!dx) continue;
        for (const an of [...dx.getElementsByTagName("xdr:twoCellAnchor"), ...dx.getElementsByTagName("xdr:oneCellAnchor")]) {
          const fr = an.getElementsByTagName("xdr:from")[0], bl = an.getElementsByTagName("a:blip")[0]; if (!fr || !bl) continue;
          const row = +fr.getElementsByTagName("xdr:row")[0].textContent, mp = res(dp, dr[bl.getAttribute("r:embed")] || ""), mf = zip.file(mp); if (!mf || !/\.(png|jpe?g|gif|bmp)$/i.test(mp)) continue;
          let text = ""; if (ws) { const rg = XLSX.utils.decode_range(ws["!ref"] || "A1"); for (let c = rg.s.c; c <= rg.e.c; c++) { const v = ws[XLSX.utils.encode_cell({ r: row, c })]; if (v && v.v != null) text += " " + v.v; } }
          out.push({ sheet: name, row, text: text.trim(), b64: await thumbB64(await mf.async("base64"), mp) });
          if (out.length >= 600) return out;
        }
      }
    }
  } catch (e) { console.warn("BOQ pictures not read", e); }
  return out;
}
function thumbB64(b64, path) {
  return new Promise(ok => { const im = new Image(); im.onload = () => { const s = Math.min(1, 160 / Math.max(im.width, im.height)); const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", 0.8).split(",")[1]); }; im.onerror = () => ok(""); im.src = `data:image/${/png$/i.test(path) ? "png" : "jpeg"};base64,${b64}`; });
}
// give each client line the picture that sits on its row (matched by item number and description words)
function attachRowImages(rows, imgs) {
  const W = s => new Set(norm(s).split(/\s+/).filter(w => w.length > 2));
  for (const im of imgs) { if (!im.b64) continue; const iw = W(im.text); let best = null, bs = 0;
    for (const r of rows) { if (r.img) continue; const dw = [...W(r.description)].slice(0, 25); let sc = dw.length ? dw.filter(w => iw.has(w)).length / dw.length : 0;
      if (r.sn && new RegExp(`(^|\\s)${String(r.sn).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(im.text)) sc += 0.5; if (sc > bs) { bs = sc; best = r; } }
    if (best && bs >= 0.5) best.img = im.b64; }
}

/* ---------------- re-run a line / re-check the whole sheet (colleague feedback, 22 Nov 2026) ---------------- */
// the line as it came from the BOQ (description with type ref, qty, unit, area, category)
function lineOf(it) {
  const ta = String(it.type_area || "").split("\n");
  const desc = (it.req && it.req.raw) || [ta[0], it.requirement].filter(Boolean).join(" – ");
  return { sn: it.sn, description: desc, qty: it.qty, unit: it.unit, area: ta.slice(1).join(" "), category: it.category };
}
const auditOf = it => { const c = (it.cands || []).find(x => x.id === it.sel); return it.req ? M.audit(it.req, c || null, it.req.raw) : []; };
// rebuild one line in place with the current rules; note = colleague's issue text (sent to Claude when available)
async function rerunLine(idx, note, opts = {}) {
  const it = result.items[idx]; if (!it) return null;
  const label = () => String(it.model_no || "").includes(it.model || "§") ? String(it.model_no) : `${it.model || ""} ${it.model_no || ""}`.trim();
  const before = label();
  const keep = { qty: it.qty, _manualQty: it._manualQty, issues: it.issues, decision: it.decision, manualStatus: it.manualStatus };
  let raw = it.req ? { ...reqToRaw(it.req), raw: it.req.raw } : { raw: lineOf(it).description };
  let selectCode = "", aiNote = "";
  if (note && sample && !opts.offline) {
    const cur = (it.cands || []).find(x => x.id === it.sel);
    const out = await askJSON(`You are a senior lighting design engineer at Hansagreen LED. A colleague wrote a comment on one line of a proposal. A comment always means something on this line is wrong: read it as a professional correction, work out exactly what is wrong (product family, type, wattage, lumens, size / cut-out, IP, CCT, control, finish, mounting) and correct it so the product matcher proposes the right Hansagreen product. Follow the colleague's words exactly – a named product, wattage or value is used as stated; never ignore the comment and never answer that nothing needs to change.
BOQ LINE: ${lineOf(it).description}
CURRENT REQUIREMENT: ${JSON.stringify(raw)}
CURRENTLY PROPOSED: ${cur ? `${cur.model} ${cur.code} ${cur.w}${cur.perM ? "W/m" : "W"} ${cur.ip} ${cur.size} (${cur.type})` : before}
COLLEAGUE'S NOTE: ${note}
RULES: fixture_type must follow the description (strip ≠ neon, downlight ≠ spotlight unless stated). A bare "Ø89" / "Ø89mm" is the fitting's outer diameter (dim_D) – use cutout_min/max only when cut-out / cutout / hole size is written. Per-metre values (W/m, lm/m) go in watt/lumen with per_metre true. Raise wattage to reach the client's lumens; for downlights keep the nearest diameter / cut-out. Cameo linear: 15–40 W/m at up to 100 lm/W. Items Hansagreen does not make (fibre optic, chandelier, exit sign, dedicated emergency fitting) → not_in_range.
${catBlock()}
Reply with only JSON: {"req_updates":{only the requirement fields to change, same names as CURRENT REQUIREMENT, plus "not_in_range":"" if needed},"select_code":"a DATABOOK code only if the colleague names a product or one is clearly right, else empty","answer":"one sentence: what you changed"}`, { tier: "complex" });
    if (out?.req_updates && typeof out.req_updates === "object") raw = { ...raw, ...out.req_updates };
    selectCode = out?.select_code || ""; aiNote = out?.answer || "";
  }
  // the colleague's own words win over the AI: a wattage named in the comment is used as is, and the lumens are dropped
  // so the matcher does not push to a bigger body ("go with 72W, hide the lumens" – Lighting Design, 24 Nov 2026)
  let noteModel = "", forced = [], bodyW = null, askW = null, bodyModel = "";
  const prevModel = it.model;
  if (note) {
    // "11W in 30W body" / "body 30W": the body (housing) wattage is separate from the wattage asked (Manu, 26 Nov 2026)
    // also "30w rookie aqua II body" (words between the wattage and "body") and a code with the wattage in brackets: "CQ-II-RD-30 (11W)"
    const cm = String(note).match(/\b([A-Z]{1,6}[A-Z0-9]*(?:[-\/][A-Z0-9]+)+)\s*\(\s*(\d+(?:\.\d+)?)\s*w\s*\)/i);
    const cmem = cm ? (DATA.catalogue || []).find(x => String(x.c).replace(/\s*\(code TBC\)/i, "").toUpperCase() === cm[1].toUpperCase()) : null;
    if (cmem) { bodyModel = cmem.m; }
    const bm = (cmem ? [null, parseFloat(cmem.p)] : null) || String(note).match(/(\d+(?:\.\d+)?)\s*w(?:atts?)?\b(?:\s+[A-Za-z][A-Za-z0-9]*){0,4}?\s*(?:body|housing)/i) || String(note).match(/(\d+(?:\.\d+)?)\s*w(?:atts?)?\s*(?:size|model|code)/i) || String(note).match(/(?:body|housing)\s*(?:of|is|=|:)?\s*(\d+(?:\.\d+)?)\s*w/i);
    const bm2 = !bm && String(note).match(/(\d+(?:\.\d+)?)\s*w\s+in(?:to|side)?\s+(?:the\s+|a\s+)?(?:[A-Za-z][A-Za-z0-9]*\s+){0,4}?(\d+(?:\.\d+)?)\s*w\b/i);     // "11W in ROOKIE AQUA II 30W"
    bodyW = bm ? +bm[1] : bm2 && +bm2[2] !== +bm2[1] ? +bm2[2] : null;
    const allW = [...String(note).matchAll(/(\d+(?:\.\d+)?)\s*(?:w|watts?)\b(?!\s*\/\s*m)/gi)].filter(x => !bodyW || +x[1] !== bodyW);
    const wm = cm ? [null, cm[2]] : allW[0] || null; askW = wm ? +wm[1] : null;
    if (wm) { raw.watt = +wm[1]; delete raw.watt_min; delete raw.watt_max; forced.push(`${wm[1]}W as you asked`); }
    if (wm || /(hide|remove|ignore|no|without)\s+(the\s+)?lumens?/i.test(note)) { for (const k of ["lumen", "lumen_min", "lumen_max", "efficacy_min", "lm_per_w"]) delete raw[k]; forced.push("lumens not shown"); }
    const em = String(note).match(/(?:effic\w*|lm\s*\/\s*w)\D{0,12}?(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?/i) || String(note).match(/(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?\s*(?:lm\s*\/\s*w|lpw|lumens?\s*per\s*watt)/i);
    if (em) { const e1 = +em[1], e2 = +(em[2] || em[1]); if (e1 >= 40 && e2 <= 250) { it.effUser = [Math.min(e1, e2), Math.max(e1, e2)]; forced.push(`efficacy ${it.effUser.join("–")} lm/W as you asked`); } }
    // emergency kit from a comment: "add emergency kit" / "with EM" → 5W Tridonic kit, 3 h; "remove emergency" → off (Manu, 10 Dec 2026)
    if (/(emergency|\bem\b|em\s*kit|battery\s*back\s*up)/i.test(note)) {
      const off = /(remove|without|no|delete|cancel)\s+(the\s+)?(emergency|em\b|em\s*kit)/i.test(note);
      raw.emergency = { ...(raw.emergency || {}), required: !off, duration_h: off ? null : (raw.emergency && raw.emergency.duration_h) || 3 };
      forced.push(off ? "emergency kit removed" : "5W Tridonic emergency kit, 3 h added");
    }
    const NN = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const fams = [...new Set((DATA.catalogue || []).map(c => c.m))].sort((x, y) => NN(y).length - NN(x).length);
    noteModel = fams.find(m => NN(m).length > 3 && NN(note).includes(NN(m))) || "";
  }
  const req = M.normReq(raw);
  const cands = M.rank(req, history, 6);
  if (noteModel && !cands.some(x => x.model === noteModel)) {     // the named product is not among the candidates: rank it on its own type
    let t = null; try { const fam = (DATA.catalogue || []).find(c => c.m === noteModel); const nm = noteModel + (askW ? " " + askW + "W" : "");     // the wattage from the comment sits next to the name, so the line's own "25-35W" text is not read as the named wattage
      const r2 = M.normReq({ ...raw, fixture_type: "", description: nm + " " + (fam ? fam.t : ""), raw: nm + " " + (fam ? fam.t : "") + " " + (req.raw || "") }); t = (M.rank(r2, history, 12) || []).find(x => x.model === noteModel) || null; } catch (e) {}
    if (t) cands.unshift(t);
  }
  if (forced.length || bodyW) aiNote = `Done – ${forced.join(", ")}.` + (noteModel ? ` Product: ${noteModel}.` : "");
  const prevSel = (it.cands || []).find(x => x.id === it.sel);
  let fresh = buildItem(lineOf(it), req, cands, {});
  Object.assign(it, { req, cands, status: fresh.status, rec: fresh.rec, rationale: aiNote || it.rationale || "" });
  if (!cands.length) { Object.assign(it, { sel: undefined, rows: [], product_type: fresh.product_type, model: fresh.model, model_no: fresh.model_no, remarks: fresh.remarks, power: "", efficacy: "", ip: "", size: "", extra: "" }); }
  else {
    let c = noteModel ? cands.find(x => x.model === noteModel) || null : null;
    if (!c) c = selectCode ? candFromCode(it, selectCode) : null;
    if (!c && !note && it.userPick) c = cands.find(x => x.code === it.userPick) || candFromCode(it, it.userPick);     // a product chosen by a comment stays on later re-runs
    // without a note keep the earlier choice when it is still a candidate and passes the audit
    const refTop = ((M.getRef && M.getRef()) || (M.getAdq && M.getAdq())) && (cands[0].why || []).some(w => /^used in |^ADQCC approved$/.test(w)) && !(prevSel && (cands.find(x => x.model === prevSel.model)?.why || []).some(w => /^used in |^ADQCC approved$/.test(w)));     // reference quotation wins over the earlier choice
    if (!c && !note && prevSel && !refTop && !window.HG_FORCE_TOP) { const same = cands.find(x => x.model === prevSel.model && x.type === prevSel.type); if (same && !M.audit(req, same, req.raw).length) c = same; }
    if (!c) c = cands[0];
    applyCandidate(it, c);
    // body asked in the comment (or kept from an earlier comment): same product, that body's code, the wattage asked in brackets
    const bw = bodyW || (!note ? it.forceBody : null);
    // the body belongs to the product named in the comment, otherwise to the product the line already had – never to what the AI swapped in
    const bmodel = bodyModel || noteModel || (bodyW ? prevModel : "") || it.model;
    if (bw && bmodel) { const mem = (DATA.catalogue || []).find(x => x.m === bmodel && parseFloat(x.p) === bw);
      if (mem) { let sel = (it.cands || []).find(x => x.id === it.sel) || c; const code = String(mem.c).replace(/\s*\(code TBC\)/i, "");
        if (sel.model !== bmodel) sel = candFromCode(it, code) || sel;
        const w = askW || (!note ? sel.w : null) || parseFloat(raw.watt) || sel.w || bw;
        const c2 = { ...sel, code, id: norm(code) + "-" + w, w, custom: w !== bw, lumens: sel.lumens && sel.w ? sel.lumens.map(x => x / sel.w * w) : sel.lumens, wOk: true, size: mem.sz || sel.size, ip: mem.ip || sel.ip, why: [...(sel.why || []), `${w}W in the ${bw}W body as you asked`] };
        it.cands = (it.cands || []).filter(x => x.id !== c2.id).concat([c2]); applyCandidate(it, c2); it.forceBody = bw; it.userPick = code;
        if (bodyW) aiNote = `Done – ${w}W in the ${bw}W body: ${code} (${w}W).`; }
      else if (bodyW) aiNote = `No ${bw}W body for ${bmodel} in the DATABOOK – product kept.`; }
  }
  Object.assign(it, keep); if (keep.manualStatus) it.status = keep.manualStatus;
  if (note && !opts.offline) it.aiNote = aiNote || "Checked against your comment.";
  const after = label();
  return { before, after, changed: before !== after, flags: auditOf(it), aiNote };
}
window.rerunLine = rerunLine; window.auditOf = auditOf; window.lineOf = lineOf;

/* ---------------- engineering feedback (stored for retrieval & ranking) ---------------- */
async function recordDecision(it, decision, cand, reason) {
  it.decision = { decision, code: cand?.code || "", model: cand?.model || "", reason: reason || "", at: new Date().toISOString() };
  const rec = { key: M.histKey(it.req || {}), type: it.req?.fixture_type || "", ip: it.req?.ip || "", lumen: it.req?.lumen?.v || null, code: cand?.code || "", model: cand?.model || "", decision, reason: reason || "",
    requirement: String(it.requirement || "").slice(0, 300), project: $("project").value || "", by: uid || "", at: it.decision.at };
  history.push(rec);
  if (db) { try { await db.collection("decisions").add(rec); } catch (e) {} }
  saveDraft(); saveSoon();
}

function renderAsk() {
  $("askLog").innerHTML = askLog.map(x => `<div class="qa"><div class="qq">${esc(x.q)}</div><div class="aa">${esc(x.a)}${x.changed ? `<div class="chg">Updated line(s): ${x.changed.map(esc).join(", ")}</div>` : ""}</div></div>`).join("");
  $("askLog").scrollTop = $("askLog").scrollHeight;
}
$("askBtn").onclick = askClaude;
$("askBox").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); askClaude(); } });
// quote mode must be chosen before consolidating (Manu, 25 Nov 2026)
window.HGmode = () => ({ std: !!($("mStd") && $("mStd").checked), adq: !!($("mAdq") && $("mAdq").checked) });
function hgIntro() {     // short welcome shown when consolidation starts (about 3 s)
  const t = document.createElement("div"); t.className = "hgtoast"; t.setAttribute("role", "status");
  t.innerHTML = `<h3>Claude is reading this BOQ</h3><p>Claude cleans the client's BOQ, merges the light fixtures and proposes the matching Hansagreen products from our DATABOOK – with datasheet links and a status on every line.</p><p>Please check each line, its status and the questions before sending. Claude is here to turn hours of BOQ checking into minutes.</p><div class="sig">Hansagreen LED · Lighting Design × Claude</div>`;
  document.body.appendChild(t); setTimeout(() => { t.style.opacity = "0"; }, 2800); setTimeout(() => t.remove(), 3300);
}
$("analyze").onclick = () => {
  if (!sample) return;
  const m = HGmode();
  if (!m.std && !m.adq) { $("qModeUp").classList.add("need"); setStatus("Tick Standard products and/or ADQCC products first – then press Consolidate.", true); $("qModeUp").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
  $("qModeUp").classList.remove("need");
  try { window.HGadqPrime && HGadqPrime(m.adq); } catch (e) {}
  // big files: if the run would take more than about 5 minutes, say so and suggest adding the files step by step (Manu, 27 Nov 2026)
  const est = estimateRunMin(), mb = docs.reduce((s, d) => s + (d.bytes || 0), 0) / 1048576;
  if (est > 5 && !window.HG_BIG_OK) return bigFileAsk(est, mb);
  window.HG_BIG_OK = false;
  (window.hgIntroCard || hgIntro)(); runPipeline();
};
function estimateRunMin() {
  let calls = 2;
  for (const d of docs) { if (d.kind === "skip") continue; const pg = d.pages || 1;
    if (d.kind === "boq") calls += d.text ? Math.ceil(d.text.length / 25000) : Math.max(1, d.images.length);
    else if (d.text) calls += Math.ceil(d.text.length / 90000);
    if (d.kind === "drawing" || (d.kind === "spec" && !d.text)) calls += Math.ceil(Math.min(d.images.length || pg, 30) / 2);
    if (d.pdfBuf && d.text && (d.kind === "boq" || d.kind === "spec")) calls += Math.ceil(Math.min(pg, 24) / 4); }
  return Math.round(calls * 35 / 60);
}
function bigFileAsk(est, mb) {
  const old = document.getElementById("bigAsk"); if (old) old.remove();
  const big = docs.filter(d => d.kind !== "skip").sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, 3).map(d => `${esc(d.name)} – ${((d.bytes || 0) / 1048576).toFixed(1)} MB${d.pages ? `, ${d.pages} pages` : ""}`).join("<br>");
  const m = document.createElement("div"); m.id = "bigAsk"; m.className = "hgmodal";
  m.innerHTML = `<div class="hgmodal-card" role="dialog" aria-modal="true" aria-labelledby="bigT"><h3 id="bigT">These files are very large</h3>
    <p>${mb.toFixed(1)} MB in total – reading them would take about <b>${est} minutes</b>.</p><p class="sub">${big}</p>
    <p>For a faster run, add them step by step: first the BOQ / schedule, consolidate, then add the specifications and drawings. You can also remove pages you don't need from the PDF.</p>
    <div class="hgmodal-btns"><button class="btn ghost" id="bigStep">Add step by step</button><button class="btn" id="bigGo">Continue anyway</button></div></div>`;
  document.body.appendChild(m);
  m.querySelector("#bigStep").onclick = () => { m.remove(); setStatus(`Large files (about ${est} min). Keep the BOQ / schedule, remove the others with ×, consolidate, then add the rest.`); };
  m.querySelector("#bigGo").onclick = () => { m.remove(); window.HG_BIG_OK = true; $("analyze").click(); };
  m.querySelector("#bigGo").focus();
}
["mStd", "mAdq"].forEach(id => { const el = $(id); if (el) el.addEventListener("change", () => { $("qModeUp").classList.remove("need");
  if (typeof result !== "undefined" && result) { const m = HGmode(); result.certReq = { ...(result.certReq || {}), ADQCC: m.adq, STD: m.std, auto: false }; try { saveDraft(); saveSoon(); } catch (e) {} try { HGadqPrime(m.adq); } catch (e) {} if (typeof recheckAll === "function") recheckAll(); render(); } }); });
$("stop").onclick = () => ctl?.abort();
$("proceed").onclick = runPropose;
$("stop2").onclick = () => ctl?.abort();
$("fixXlsx").onclick = async () => {
  if (!downloads) { setStatus("Download is not available in this view.", true); return; }
  try { await downloads.save({ filename: (($("project").value || "BOQ") + "_Consolidated_Fixtures").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") + ".xlsx", data: new Blob([await fixtureExcel()]) }); }
  catch (e) { if (e?.code !== "declined") setStatus("Could not create the Excel file.", true); }
};


/* ---------------- technical dashboard ---------------- */
function renderDash() {
  if (!result || isExample) { $("secDash").hidden = true; return; }
  $("secDash").hidden = false;
  const items = result.items, c = counts();
  const qn = it => parseFloat(String(qtyOf(it).q).replace(/,/g, "")) || 0;
  const tot = items.reduce((s, it) => s + qn(it), 0);
  $("dashKpi").innerHTML = [["Lines", items.length, tot ? `${tot.toLocaleString()} fixtures` : ""], ["Complied", c["Complied"] || 0, "fully verified"], ["To Confirm", c["To Confirm"] || 0, "evidence missing"],
    ["Deviation", c["Deviation"] || 0, "differs from spec"], ["Excluded", c["Excluded"] || 0, "not in range"]]
    .map(([k, v, sub], i) => `<div class="kpi k${i}"><b>${v}</b><span>${k}${sub ? " · " + sub : ""}</span></div>`).join("");
  // emergency summary
  const em = {}; items.forEach(it => { if (!it.req) return; const ec = M.emergencyClass(it.req); if (ec.cls === "normal") return; em[ec.label] = em[ec.label] || { lines: 0, qty: 0 }; em[ec.label].lines++; em[ec.label].qty += qn(it); });
  const exitTxt = exitInfo ? `<li><b>Exit lights</b>: ${esc(exitInfo.qty || exitInfo.lines + " line(s)")} – counted, not quoted</li>` : "";
  $("dashEm").innerHTML = Object.keys(em).length || exitTxt ? `<ul>${Object.entries(em).map(([k, v]) => `<li><b>${esc(k)}</b>: ${v.lines} line(s)${v.qty ? ` · ${v.qty.toLocaleString()} Nos.` : ""}</li>`).join("")}${exitTxt}</ul><p class="sub">Emergency kit compatibility, mode, battery and emergency lumen output are only marked Complied when a datasheet confirms them.</p>` : `<p class="sub">No emergency fittings in this tender.</p>`;
  // missing information & conflicts
  const miss = {}; items.forEach(it => (it.rows || []).filter(r => r.result === "To Confirm").forEach(r => { (miss[r.param] = miss[r.param] || []).push(it.sn); }));
  const lineMiss = items.filter(it => it.req && (it.req.missing.length || it.req.conflicts.length));
  const flags = fixtures.filter(f => (f.flags || []).length);
  $("dashMiss").innerHTML = (Object.keys(miss).length ? `<ul>${Object.entries(miss).sort((a, b) => b[1].length - a[1].length).map(([p, sns]) => `<li><b>${esc(p)}</b> not verified – ${sns.length} line(s): ${sns.slice(0, 12).map(esc).join(", ")}${sns.length > 12 ? "…" : ""}</li>`).join("")}</ul>` : "") +
    (lineMiss.length ? `<ul>${lineMiss.map(it => `<li><b>${esc(it.sn)}</b>: ${[...it.req.missing.map(m => "missing " + m), ...it.req.conflicts.map(c => "conflict – " + c)].map(esc).join("; ")}</li>`).join("")}</ul>` : "") +
    (flags.length ? `<ul>${flags.map(f => `<li><b>${esc(f.sn || f.type_ref)}</b>: ${f.flags.map(esc).join(", ")}</li>`).join("")}</ul>` : "") || `<p class="sub">No missing information detected.</p>`;
  // deviation report
  const devs = items.filter(it => it.status === "Deviation");
  $("dashDev").innerHTML = devs.length ? `<ul>${devs.map(it => `<li><b>${esc(it.sn)} ${esc(it.model)}</b>: ${(it.rows || []).filter(r => r.result === "Deviation").map(r => `${esc(r.param)} ${esc(r.off)} vs ${esc(r.req)}`).join("; ") || esc(it.remarks)}</li>`).join("")}</ul>` : `<p class="sub">No technical deviations.</p>`;
}

/* ---------------- line detail: compliance matrix, recommendations, feedback ---------------- */
const RES_CLS = { "Complied": "s-Complied", "Deviation": "s-Deviation", "To Confirm": "s-Toconfirm", "Not Applicable": "s-na", "Excluded": "s-Excluded" };
function detailHTML(it, idx) {
  if (!it.req) return `<p class="sub">This line was created by an older version – re-run Proceed to get the compliance matrix.</p>`;
  const recRow = (label, id, cls) => {
    const c = (it.cands || []).find(x => x.id === id); if (!c) return "";
    const rows = M.compliance(it.req, c, { datasheets }), st = M.overall(rows), on = it.sel === c.id;
    return `<div class="rec ${on ? "on" : ""}"><div class="rl">${label}</div><div class="rb"><b>${esc(c.model)}</b> <span class="mono">${esc(c.code.replace(/XXXXK$/, ""))}</span> · ${c.w}W${c.custom ? " (customised)" : ""} · ${esc(c.ip)}${c.lumens ? " · " + M.fmtLm(c.lumens) : ""}
      <div class="sub">${esc([c.type, c.size].filter(Boolean).join(" · "))}${c.dev.length ? ` · <span class="dv">${esc(c.dev.join(", "))}</span>` : ""}</div></div>
      <span class="pill ${RES_CLS[st]}">${st}</span>${on ? `<span class="sub">selected</span>` : `<button class="btn ghost small" data-use="${idx}|${esc(c.id)}">Use this</button>`}</div>`;
  };
  const others = (it.cands || []).filter(c => ![it.rec?.best, it.rec?.alternative, it.rec?.closest].includes(c.id));
  const traces = (it.rows || []).filter(r => /Datasheet/.test(r.evidence));
  const fx = fixtures.find(f => norm(f.sn || f.type_ref) === norm(it.parentSn || it.sn));
  return `<div class="det">
    <div class="expl"><b>Engineering explanation.</b> ${esc(it.explanation || "")}</div>
    <div class="detgrid">
      <div><h4>Technical compliance matrix</h4><table class="mx"><thead><tr><th>Parameter</th><th>Client requirement</th><th>Proposed</th><th>Result</th><th>Evidence</th></tr></thead><tbody>
        ${(it.rows || []).map(r => `<tr class="${r.result === "Not Applicable" ? "na" : ""}"><td>${esc(r.param)}</td><td>${esc(r.req)}</td><td>${esc(r.off)}</td><td><span class="pill ${RES_CLS[r.result]}">${esc(r.result)}</span></td><td class="sub">${esc(r.evidence)}</td></tr>`).join("")}
      </tbody></table>${traces.length ? `<p class="sub">Datasheet traceability: ${traces.map(r => `${esc(r.param)} → ${esc(r.evidence)}`).join(" · ")}</p>` : ""}</div>
      <div><h4>Recommendations</h4>
        ${recRow("A · Best match", it.rec?.best)}${recRow("B · Alternative", it.rec?.alternative)}${recRow("C · Closest available", it.rec?.closest)}
        ${others.length ? `<details><summary class="sub">${others.length} more ranked candidate(s)</summary>${others.map(c => recRow("Candidate", c.id)).join("")}</details>` : ""}
        <h4 style="margin-top:12px">Engineer decision</h4>
        <div class="fb">${it.decision ? `<span class="pill ${it.decision.decision === "reject" ? "s-Deviation" : "s-Complied"}">${it.decision.decision === "reject" ? "Rejected" : it.decision.decision === "accept" ? "Accepted" : "Changed"}: ${esc(it.decision.model)}</span>${it.decision.reason ? ` <span class="sub">“${esc(it.decision.reason)}”</span>` : ""}` : ""}
          <button class="btn small" data-acc="${idx}">Accept</button>
          <input id="rj${idx}" placeholder="Reason for rejection" aria-label="Reason for rejection of ${esc(it.sn)}"><button class="btn ghost small" data-rej="${idx}">Reject</button></div>
        <p class="sub">Accepted and rejected products are stored and used to rank future recommendations for similar requirements.</p>
        ${fx && fx.refs ? `<h4 style="margin-top:12px">Original BOQ references</h4><p class="sub">${fx.refs.map(r => `${esc(r.sn)}${r.qty ? ` (${esc(r.qty)})` : ""}${r.area ? " – " + esc(r.area) : ""}${r.source ? " · " + esc(r.source) : ""}`).join("; ")}</p>` : ""}
      </div>
    </div></div>`;
}
function wireDetail() {
  $("tbody").querySelectorAll("[data-det]").forEach(b => b.onclick = () => { const it = result.items[+b.dataset.det]; it._open = !it._open; render(); });
  $("tbody").querySelectorAll("[data-use]").forEach(b => b.onclick = () => { const [i, id] = b.dataset.use.split("|"); const it = result.items[+i]; const c = it.cands.find(x => x.id === id); if (!c) return;
    applyCandidate(it, c); recordDecision(it, "select", c, "Chose a different recommendation"); render(); renderDash(); if (pageView) showPageView(true); });
  $("tbody").querySelectorAll("[data-acc]").forEach(b => b.onclick = () => { const it = result.items[+b.dataset.acc]; const c = (it.cands || []).find(x => x.id === it.sel); recordDecision(it, "accept", c, ""); render(); });
  $("tbody").querySelectorAll("[data-rej]").forEach(b => b.onclick = () => { const i = +b.dataset.rej, it = result.items[i]; const reason = ($("rj" + i).value || "").trim();
    if (!reason) { $("rj" + i).focus(); $("rj" + i).placeholder = "Enter a reason first"; return; }
    const c = (it.cands || []).find(x => x.id === it.sel); recordDecision(it, "reject", c, reason);
    const next = [it.rec?.alternative, it.rec?.closest, ...(it.cands || []).map(x => x.id)].map(id => (it.cands || []).find(x => x.id === id)).find(x => x && x.id !== c?.id);
    if (next) applyCandidate(it, next); render(); renderDash(); if (pageView) showPageView(true); });
}

/* ---------------- datasheet library ---------------- */
async function addDatasheets(list) {
  if (!sample) { setDs("Claude is not available in this view.", true); return; }
  for (const f of list) {
    setDs(`Reading ${f.name}…`);
    try {
      let text = "", images = [];
      if (/\.pdf$/i.test(f.name)) {
        const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
        for (let p = 1; p <= Math.min(pdf.numPages, 40); p++) { const tc = await (await pdf.getPage(p)).getTextContent(); text += `\n=== Page ${p} ===\n` + tc.items.map(i => i.str).join(" "); }
        if (text.replace(/=== Page \d+ ===/g, "").trim().length < 100) { const d = { images: [], pdfBuf: await f.arrayBuffer() }; await pdfImages(d, 4); images = d.images; text = ""; }
      } else if (/^image\//.test(f.type)) images = [f];
      else if (/\.(xlsx|xls|csv)$/i.test(f.name)) { const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }); text = wb.SheetNames.map(n => XLSX.utils.sheet_to_csv(wb.Sheets[n])).join("\n"); }
      setDs(`Extracting technical data from ${f.name}…`);
      const out = await askJSON(`Extract verified technical data from this Hansagreen product datasheet ("${f.name}"). Copy values exactly as printed and give the page number. Leave a parameter out when the datasheet does not state it – never infer.
Reply with only JSON: {"models":["model names and/or product codes covered, e.g. CIELO, CIO-6060-40"],"params":{"cri":{"value":"","page":n},"ugr":{"value":"","page":n},"ik":{"value":"","page":n},"beam":{"value":"","page":n},"lumen":{"value":"","page":n},"power":{"value":"","page":n},"efficacy":{"value":"","page":n},"ip":{"value":"","page":n},"cct_options":{"value":"","page":n},"driver":{"value":"","page":n},"dimming":{"value":"","page":n},"em_compatible":{"value":"yes/no","page":n},"em_duration":{"value":"hours","page":n},"em_mode":{"value":"maintained/non-maintained","page":n},"em_battery":{"value":"","page":n},"em_lumen":{"value":"","page":n},"lifetime":{"value":"","page":n},"warranty":{"value":"","page":n}}}
${text ? "DATASHEET TEXT:\n" + text.slice(0, 120000) : "The datasheet is in the attached image(s)."}`, { images });
      const params = {}; for (const [k, v] of Object.entries(out?.params || {})) if (v && v.value !== undefined && v.value !== null && String(v.value).trim() !== "") params[k] = { value: String(v.value).trim(), page: v.page || null };
      const rec = { file: f.name, models: (out?.models || []).filter(Boolean).slice(0, 40), params, added: new Date().toISOString(), by: uid || "" };
      if (!rec.models.length) { setDs(`${f.name}: no Hansagreen model found – not added.`, true); continue; }
      if (db) await db.collection("datasheets").add(rec); else { datasheets.push(rec); renderDsLib(); }
      setDs(`${f.name}: ${Object.keys(params).length} parameter(s) for ${rec.models.join(", ")}.`);
    } catch (e) { setDs(`${f.name}: ${errText(e)}`, true); }
  }
  if (result && !isExample) { validateAll(); render(); renderDash(); if (pageView) showPageView(true); }
}
function setDs(t, err) { $("dsStatus").textContent = t; $("dsStatus").className = "status" + (err ? " err" : ""); }
function renderDsLib() {
  $("dsCount").textContent = datasheets.length ? `${datasheets.length} datasheet(s)` : "";
  $("dsHist").textContent = history.length ? `${history.filter(h => h.decision === "accept").length} approved · ${history.filter(h => h.decision === "reject").length} rejected decisions stored` : "No engineer decisions stored yet";
  $("dsBody").innerHTML = datasheets.map(d => `<tr><td><b>${esc(d.file)}</b></td><td>${(d.models || []).map(esc).join(", ")}</td><td class="sub">${Object.entries(d.params || {}).map(([k, v]) => `${esc(k)}: ${esc(v.value)}${v.page ? ` (p.${esc(v.page)})` : ""}`).join(" · ")}</td><td class="c">${d.id && db ? `<button class="btn ghost small" data-dsdel="${esc(d.id)}">Remove</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="sub">No datasheets yet. Add Hansagreen datasheets to verify CRI, UGR, IK, beam angle and emergency data.</td></tr>`;
  $("dsBody").querySelectorAll("[data-dsdel]").forEach(b => b.onclick = async () => { try { await db.doc("datasheets/" + b.dataset.dsdel).delete(); } catch (e) { setDs("Could not remove it.", true); } });
}
$("dsAdd").onclick = () => $("dsFile").click();
$("dsFile").onchange = e => { const l = [...e.target.files]; e.target.value = ""; if (l.length) addDatasheets(l); };


/* ---------------- technical report (HTML, printable to PDF) ---------------- */
function technicalReportHTML() {
  const r = result; const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const cust = $("customer").value || r.customer || "—", proj = $("project").value || r.project || "—", c = counts();
  const RC = { "Complied": "#c6efce;color:#006100", "Deviation": "#fce4d6;color:#9c3d0f", "To Confirm": "#fff2cc;color:#7f6000", "Excluded": "#e7e6e6;color:#404040", "Not Applicable": "#f2f2f2;color:#777" };
  const pill = t => `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-weight:700;font-size:10px;background:${RC[t] || "#eee"}">${esc(t)}</span>`;
  const lines = r.items.map(it => {
    const rows = (it.rows || []).filter(x => x.result !== "Not Applicable");
    const recs = [["Best match", it.rec?.best], ["Alternative", it.rec?.alternative], ["Closest available", it.rec?.closest]].map(([l, id]) => { const cd = (it.cands || []).find(x => x.id === id); return cd ? `<li><b>${l}:</b> ${esc(cd.model)} ${esc(cd.code.replace(/XXXXK$/, ""))} · ${cd.w}W · ${esc(cd.ip)}${cd.lumens ? " · " + HGMatch.fmtLm(cd.lumens) : ""} – ${pill(HGMatch.overall(HGMatch.compliance(it.req, cd, { datasheets })))}${it.sel === cd.id ? " <i>(selected)</i>" : ""}</li>` : ""; }).join("");
    return `<section><h3>${esc(it.sn)} · ${esc(it.type_area.split("\n")[0])} ${pill(it.status)}</h3><p class="m">${esc(it.requirement)} · Qty: ${esc(qtyOf(it).q)} ${esc(it.unit || "")}</p>
      <p><b>Proposed:</b> ${esc(it.product_type)} – ${esc(it.model)} (${esc(it.model_no)})</p>${it.explanation ? `<p class="ex">${esc(it.explanation)}</p>` : ""}
      ${rows.length ? `<table><thead><tr><th>Parameter</th><th>Client requirement</th><th>Proposed</th><th>Result</th><th>Evidence</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.param)}</td><td>${esc(x.req)}</td><td>${esc(x.off)}</td><td>${pill(x.result)}</td><td class="m">${esc(x.evidence)}</td></tr>`).join("")}</tbody></table>` : ""}
      ${recs ? `<ul>${recs}</ul>` : ""}${it.decision ? `<p class="m">Engineer decision: ${esc(it.decision.decision)} – ${esc(it.decision.model)}${it.decision.reason ? " (" + esc(it.decision.reason) + ")" : ""}</p>` : ""}</section>`;
  }).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Technical Report – ${esc(proj)}</title><style>
@page{size:A4;margin:12mm}body{font:11.5px/1.45 Arial,sans-serif;color:#1f2140;margin:0;padding:22px;max-width:1000px;margin:auto}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:4px solid #93bc42;padding-bottom:8px}header img{height:42px}h1{margin:0;font-size:18px;color:#272554}
h2{color:#272554;font-size:14px;border-bottom:2px solid #93bc42;padding-bottom:3px;margin-top:22px}h3{color:#272554;font-size:12.5px;margin:0 0 4px}
.m{color:#6a6e8a}.ex{background:#f3f4f8;border-left:3px solid #93bc42;padding:6px 8px}table{width:100%;border-collapse:collapse;margin:6px 0}th{background:#272554;color:#fff;font-size:10px;padding:5px;text-align:left}td{border:1px solid #c9cbd9;padding:4px 5px;vertical-align:top;font-size:10.5px}
section{border:1px solid #e3e5ee;border-radius:8px;padding:10px 12px;margin:10px 0;page-break-inside:avoid}.k{display:flex;gap:10px;flex-wrap:wrap}.k div{background:#f3f4f8;border-radius:8px;padding:8px 12px;border-left:4px solid #93bc42}.k b{display:block;font-size:18px;color:#272554}
</style></head><body><header><img src="data:image/png;base64,${DATA.logo}" alt="Hansagreen"><div style="text-align:right"><h1>TECHNICAL COMPLIANCE REPORT</h1><div class="m">${projectNo ? "Project No. " + projectNo + " · " : ""}${esc(cust)} · ${esc(proj)} · ${today}</div></div></header>
<h2>Summary</h2><div class="k">${["Complied", "To Confirm", "Deviation", "Excluded"].map(k => `<div><b>${c[k] || 0}</b>${k}</div>`).join("")}<div><b>${r.items.length}</b>Lines</div></div>
<p class="m">Compliance is computed from the Hansagreen DATABOOK and uploaded datasheets. Complied = evidence exists for every stated requirement. To Confirm = the requirement could not be verified (e.g. CRI, UGR, IK, emergency data not in the catalogue). Lumen values are calculated as power × catalogue efficacy and are not photometric results. Quantity estimates, where shown, are preliminary lumen-method calculations and do not replace a DIALux simulation.</p>
<h2>Emergency lighting</h2>${$("dashEm").innerHTML}<h2>Missing information &amp; alerts</h2>${$("dashMiss").innerHTML}<h2>Technical deviations</h2>${$("dashDev").innerHTML}
<h2>Line-by-line compliance</h2>${lines}
${(r.questions || []).length ? `<h2>Assumptions</h2><ol>${r.questions.map(q => `<li>${esc(q)}</li>`).join("")}</ol>` : ""}</body></html>`;
}
$("repBtn").onclick = async () => {
  if (!downloads || !result) return;
  try { await downloads.save({ filename: (($("project").value || "BOQ") + "_Technical_Report").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") + ".html", data: technicalReportHTML() }); $("dashStatus").textContent = "Technical report saved – open it in a browser and use Print → Save as PDF."; }
  catch (e) { if (e?.code !== "declined") $("dashStatus").textContent = "Could not save the report."; }
};

/* ---------------- proposal as a web page ---------------- */
function proposalHTML() {
  const r = result || window.HG_EXAMPLE;
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const cust = $("customer").value || r.customer || "—", proj = $("project").value || r.project || "—";
  const rowsH = (r.items || []).filter(HGlive).map(it => {
    const prod = isProduct(it), th = prod ? thumbFor(it) : null, q = qtyOf(it);
    const ta = String(it.type_area || "").split("\n");
    const qty = /^\d/.test(q.q) ? `${esc(q.q)} ${esc(it.unit || "")}${q.est ? '<div class="est">estimate</div>' : ""}` : esc(q.q);
    const desc = prod
      ? `<div class="pt">${esc(it.product_type)}</div><div class="pm">${esc(it.model)}</div><div class="sp">${specLines(it).map(esc).join("<br>")}</div>${it.extra ? `<div class="ex">${esc(it.extra)}</div>` : ""}`
      : `<div class="pt">${esc(it.product_type)}</div><div class="nr">${esc(it.model || "Not in our product range")}</div>`;
    return `<tr><td class="c">${esc(it.sn)}</td><td><b>${esc(ta[0] || "")}</b>${ta.length > 1 ? "<br>" + esc(ta.slice(1).join(" ")) : ""}</td>
      <td>${esc(it.requirement).replace(/\n/g, "<br>")}</td><td class="c">${th ? `<img src="data:image/jpeg;base64,${th}" alt="">` : ""}</td>
      <td>${desc}</td><td class="c mn">${esc(it.model_no || "—")}</td><td class="c q">${qty}</td>
      <td class="c"><span class="st st-${esc(String(it.status).replace(" ", ""))}">${esc(it.status)}</span></td><td>${esc(it.remarks).replace(/\n/g, "<br>")}</td></tr>`;
  }).join("");
  const anyEst = (r.items || []).some(it => qtyOf(it).est);
  const notes = (r.notes || []).concat(anyEst ? ["Quantities marked “estimate” come from a lumen-method estimate per room; final quantities after lighting design."] : []);
  const list = a => (a && a.length ? a : ["None"]).map(x => `<li>${esc(x)}</li>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Technical Proposal – ${esc(proj)}</title>
<style>
@page{size:A4 landscape;margin:12mm}
*{box-sizing:border-box}body{margin:0;background:#fff;color:#1f2140;font:12px/1.45 Arial,Helvetica,sans-serif}
.doc{max-width:1180px;margin:0 auto;padding:24px}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:4px solid #93bc42;padding-bottom:10px}
header img{height:46px}
header h1{margin:0;font-size:20px;color:#272554;text-align:right;letter-spacing:.01em}
.meta{display:flex;flex-wrap:wrap;gap:6px 22px;margin:12px 0 16px;font-size:11.5px;color:#4a4e68}
.meta b{color:#272554}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
th{background:#272554;color:#fff;font-size:11px;padding:7px 6px;text-align:center;border:1px solid #272554}
td{border:1px solid #c9cbd9;padding:7px;vertical-align:top}
tr{page-break-inside:avoid}
td.c{text-align:center;vertical-align:middle}
td img{width:104px;height:104px;object-fit:contain}
.pt{font-weight:700;color:#272554;font-size:10.5px}.pm{font-weight:700;font-size:12px;margin:1px 0 2px}
.sp{font-size:11px;color:#1f2140}.ex{color:#1f4e9e;font-style:italic;margin-top:2px}.nr{color:#9c3d0f;font-style:italic}
.mn{font-weight:700;color:#272554;font-size:11px}.q{font-weight:700;white-space:nowrap}.est{font-size:9.5px;color:#7f6000;font-weight:600}
td:first-child+td b{color:#272554}
.st{display:inline-block;padding:4px 9px;border-radius:12px;font-weight:700;font-size:10.5px;white-space:nowrap}
.st-Complied{background:#c6efce;color:#006100}.st-Deviation{background:#fce4d6;color:#9c3d0f}.st-Toconfirm,.st-ToConfirm{background:#fff2cc;color:#7f6000}.st-Excluded{background:#e7e6e6;color:#404040}
h2{font-size:12.5px;color:#272554;margin:20px 0 6px;padding-bottom:4px;border-bottom:2px solid #93bc42}
ol{margin:0;padding-left:20px;font-size:11.5px}li{margin:3px 0}
footer{margin-top:22px;display:flex;justify-content:space-between;font-size:10px;color:#6a6e8a;border-top:1px solid #c9cbd9;padding-top:6px}
.sig{display:flex;gap:40px;margin-top:34px}.sig div{flex:1;border-top:1px solid #6a6e8a;padding-top:4px;text-align:center;font-size:10.5px;color:#6a6e8a}
@media print{.doc{padding:0}}
</style></head><body><div class="doc">
<header><img src="data:image/png;base64,${DATA.logo}" alt="Hansagreen LED"><h1>TECHNICAL PROPOSAL – LIGHTING FIXTURES</h1></header>
<div class="meta">${projectNo && !isExample ? `<span><b>Project No.:</b> ${projectNo}</span>` : ""}<span><b>Customer:</b> ${esc(cust)}</span><span><b>Project:</b> ${esc(proj)}</span><span><b>Date:</b> ${today}</span><span><b>Revision:</b> R0</span><span><b>Line items:</b> ${(r.items || []).length}</span></div>
<table><thead><tr><th style="width:5%">S.No</th><th style="width:11%">Type / Area</th><th style="width:16%">Client Requirement</th><th style="width:8%">Image</th><th style="width:21%">Proposed Product (Hansagreen)</th><th style="width:11%">Model No.</th><th style="width:6%">Qty</th><th style="width:8%">Status</th><th style="width:14%">Remarks</th></tr></thead>
<tbody>${rowsH}</tbody></table>
<div class="sig"><div>Prepared by</div><div>Checked by</div><div>Approved by</div></div>
<footer><span>Hansagreen LED | Technical Proposal</span><span>${esc(proj)} · ${today}</span></footer>
</div></body></html>`;
}
let pageView = false, pvTimer = 0;
function refreshPreviewSoon() { if (!pageView) return; clearTimeout(pvTimer); pvTimer = setTimeout(() => { try { showPageView(true); } catch (e) {} }, 400); }
function showPageView(on) {
  pageView = on; if (!on) return;
  const f = $("pageFrame"); f.srcdoc = proposalHTML(); f.onload = () => { try { f.style.height = (f.contentDocument.documentElement.scrollHeight + 20) + "px"; } catch (e) {} };
}
$("downloadPage").onclick = async () => {
  if (!downloads) { setStatus("Download is not available in this view.", true); return; }
  try {
    const nm = (($("project").value || result?.project || "BOQ") + "_Hansagreen_Proposal").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") + ".html";
    await downloads.save({ filename: nm, data: proposalHTML() });
    setStatus("Proposal page saved. Open it in a browser to view, print or save as PDF.");
  } catch (e) { setStatus(e?.code === "declined" ? "Download cancelled." : "Could not save the page.", e?.code !== "declined"); }
};

/* ---------------- Excel ---------------- */
async function buildExcel() {
  const r = result || window.HG_EXAMPLE;
  const NAVY = "FF272554", LIME = "FF93BC42", INK = "FF1F2140", MUTE = "FF6A6E8A";
  const ST = { "Complied": ["FFC6EFCE", "FF006100"], "Deviation": ["FFFCE4D6", "FF9C3D0F"], "To Confirm": ["FFFFF2CC", "FF7F6000"], "Excluded": ["FFE7E6E6", "FF404040"] };
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Proposal", { views: [{ showGridLines: false, state: "frozen", ySplit: 5 }] });
  // layout (Lighting Design, 23 Nov 2026): S.No | Type / Area | Client Image | Client Requirement | Model No. | TYPE | Image | Proposed Product | Qty | Status | Remarks
  ws.columns = [7, 14, 20, 30, 20, 18, 20, 40, 12, 13, 36].map(w => ({ width: w }));
  const NC = 11;
  const thin = { style: "thin", color: { argb: "FFC9CBD9" } }, B = { top: thin, left: thin, bottom: thin, right: thin };
  const F = (o = {}) => ({ name: "Arial", size: o.size || 10, bold: !!o.bold, italic: !!o.italic, color: { argb: o.color || INK } });
  const fill = c => ({ type: "pattern", pattern: "solid", fgColor: { argb: c } });
  ws.getRow(1).height = 24; ws.getRow(2).height = 22;
  ws.addImage(wb.addImage({ base64: "data:image/png;base64," + DATA.logo, extension: "png" }), { tl: { col: 0.1, row: 0.15 }, ext: { width: 120, height: 46 } });
  ws.mergeCells("E1:K1"); ws.mergeCells("C2:K2");
  ws.getCell("E1").value = "TECHNICAL PROPOSAL – LIGHTING FIXTURES"; ws.getCell("E1").font = F({ size: 15, bold: true, color: NAVY }); ws.getCell("E1").alignment = { horizontal: "right", vertical: "bottom" };
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).replace(/ /g, "-");
  ws.getCell("C2").value = `${projectNo && !isExample ? `Project No.: ${projectNo}   ·   ` : ""}Customer: ${$("customer").value || r.customer || "________"}   ·   Project: ${$("project").value || r.project || "________"}   ·   Date: ${today}   ·   Rev: R0`;
  ws.getCell("C2").font = F({ size: 9, color: MUTE }); ws.getCell("C2").alignment = { horizontal: "right", vertical: "middle" };
  ws.getRow(3).height = 4; for (let c = 1; c <= NC; c++) ws.getRow(3).getCell(c).fill = fill(LIME);
  const hr = ws.getRow(5); hr.height = 26;
  ["S.No", "Type / Area", "Client Image", "Client Requirement", "Model No.", "TYPE", "Image", "Proposed Product (Hansagreen)", "Qty", "Status", "Remarks"].forEach((h, i) => {
    const c = hr.getCell(i + 1); c.value = h; c.font = F({ bold: true, color: "FFFFFFFF" }); c.fill = fill(NAVY); c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = B; });
  let rn = 6; const imgCache = {}; let anyEst = false;
  for (const it of (r.items || []).filter(HGlive)) {
    const prod = isProduct(it), th = prod ? thumbFor(it) : null, q = qtyOf(it); if (q.est) anyEst = true;
    const row = ws.getRow(rn); row.height = prod ? 165 : 40;
    const qty = /^\d/.test(q.q) ? `${q.q} ${it.unit || ""}`.trim() + (q.est ? "\n(estimate)" : "") : q.q;
    const fx = (typeof fixtures !== "undefined" ? fixtures : []).find(f => norm(f.sn || f.type_ref) === norm(it.parentSn || it.sn)), cimg = fx && fx.img;
    [it.sn, null, "", it.requirement, prod ? (it.model_no || "—") : "—", prod ? (it.product_type || "") : (it.product_type || ""), "", null, qty, it.status, it.remarks].forEach((v, i) => {
      const c = row.getCell(i + 1); if (v !== null) c.value = v; c.border = B; c.font = F({ size: 9.5 });
      const ctr = [0, 2, 4, 5, 6, 8, 9].includes(i); c.alignment = { wrapText: true, vertical: "middle", horizontal: ctr ? "center" : "left", indent: ctr ? 0 : 1 }; });
    const ta = String(it.type_area || "").split("\n");
    row.getCell(2).value = { richText: [{ text: (ta[0] || "") + (ta.length > 1 ? "\n" : ""), font: F({ size: 9.5, bold: true, color: NAVY }) }, { text: ta.slice(1).join("\n"), font: F({ size: 9.5 }) }] };
    row.getCell(8).value = prod
      ? { richText: [{ text: modelLabel(it) + "\n", font: F({ size: 10, bold: true, color: it.adq ? "FF0070C0" : undefined }) }, { text: specLines(it).join("\n"), font: F({ size: 9.5 }) }].concat(window.HGpageOf && HGpageOf(it) ? [{ text: "\nProduct page: " + HGpageOf(it), font: F({ size: 8.5, color: "FF0563C1" }) }] : [])
          .concat(it.extra ? [{ text: "\n" + it.extra, font: F({ size: 9.5, italic: true, color: "FF1F4E9E" }) }] : []).concat((it.subs || []).length ? [{ text: "\nSub-items: " + it.subs.join("; "), font: F({ size: 9, italic: true }) }] : []) }
      : { richText: [{ text: it.model || "Not in our product range", font: F({ size: 9.5, italic: true, color: "FF9C3D0F" }) }] };
    row.getCell(8).alignment = { wrapText: true, vertical: prod ? "top" : "middle", horizontal: "left", indent: 1 };
    row.getCell(5).font = F({ size: 9.5, bold: true }); row.getCell(6).font = F({ size: 9.5, bold: true }); row.getCell(9).font = F({ size: 10, bold: true });
    const st = ST[it.status] || ST["To Confirm"]; row.getCell(10).fill = fill(st[0]); row.getCell(10).font = F({ size: 9.5, bold: true, color: st[1] });
    if (cimg) { try { ws.addImage(wb.addImage({ base64: "data:image/jpeg;base64," + cimg, extension: "jpeg" }), { tl: { col: 2.08, row: rn - 1 + 0.18 }, ext: { width: 124, height: 124 } }); } catch (e) {} }
    if (th) { imgCache[th] ??= wb.addImage({ base64: "data:image/jpeg;base64," + th, extension: "jpeg" }); ws.addImage(imgCache[th], { tl: { col: 6.08, row: rn - 1 + 0.18 }, ext: { width: 124, height: 124 } }); }
    rn++;
  }
  rn++;
  const section = (title, lines) => {
    ws.mergeCells(rn, 1, rn, NC); const h = ws.getCell(rn, 1); h.value = title; h.font = F({ bold: true, color: NAVY });
    for (let c = 1; c <= NC; c++) ws.getRow(rn).getCell(c).border = { bottom: { style: "medium", color: { argb: LIME } } };
    rn++;
    (lines.length ? lines : ["None"]).forEach((t, i) => { ws.mergeCells(rn, 1, rn, NC); const c = ws.getCell(rn, 1); c.value = `${i + 1}.  ${t}`; c.font = F({ size: 9 });
      c.alignment = { wrapText: true, vertical: "middle", indent: 1 }; ws.getRow(rn).height = t.length > 170 ? 28 : 15; rn++; });
    rn++;
  };
  if (false) section("NOTES", (r.notes || []).concat(anyEst ? ["Quantities marked (estimate) come from a lumen-method estimate per room – see the Luminaire Schedule sheet. Final quantities after lighting design."] : []));
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.2 }, printTitlesRow: "5:5" };
  ws.headerFooter.oddFooter = "&L&8Hansagreen LED | Technical Proposal&R&8Page &P of &N";

  if (fixtures.length && !isExample) {
    const fx = wb.addWorksheet("Fixture List", { views: [{ showGridLines: false, state: "frozen", ySplit: 4 }] });
    fx.columns = [10, 16, 56, 22, 10, 8, 24, 14, 30].map(w => ({ width: w }));
    fx.mergeCells("A1:I1"); fx.getCell("A1").value = "CONSOLIDATED LIGHT FIXTURE LIST"; fx.getCell("A1").font = F({ size: 14, bold: true, color: NAVY });
    fx.mergeCells("A2:I2"); fx.getCell("A2").value = `All light fixtures found in the tender files (BOQ, schedules, legends).${exitInfo ? ` Exit lights: ${exitInfo.qty || exitInfo.lines + " line(s)"} – not quoted.` : ""}`; fx.getCell("A2").font = F({ size: 9, color: MUTE });
    const fh = fx.getRow(4); fh.height = 24;
    ["S.No", "Type ref", "Description", "Area", "Qty", "Unit", "Category", "Source", "Original BOQ refs / flags"].forEach((t, i) => { const c = fh.getCell(i + 1); c.value = t; c.font = F({ bold: true, size: 9.5, color: "FFFFFFFF" }); c.fill = fill(NAVY); c.border = B; c.alignment = { horizontal: "center", vertical: "middle" }; });
    fixtures.forEach((f, i) => { const row = fx.getRow(5 + i);
      [f.sn, f.type_ref, f.description, f.area, f.qty || "TBC", f.unit, CAT[f.category] || f.category, f.source, [(f.refs || []).map(x => `${x.sn}${x.qty ? " (" + x.qty + ")" : ""}`).join(", "), (f.flags || []).join(", ")].filter(Boolean).join(" · ")].forEach((v, j) => { const c = row.getCell(j + 1); c.value = v || ""; c.border = B; c.font = F({ size: 9.5, bold: j === 1, color: f.category === "exit" || f.category === "other" ? "FF8C8C8C" : INK }); c.alignment = { wrapText: true, vertical: "top", horizontal: [0, 4, 5].includes(j) ? "center" : "left" }; });
    });
    fx.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
  }

  // ---------- engineering sheets ----------
  const tableSheet = (name, title, sub, headers, widths, data, statusCols = []) => {
    const sh = wb.addWorksheet(name, { views: [{ showGridLines: false, state: "frozen", ySplit: 4 }] });
    sh.columns = widths.map(w => ({ width: w }));
    sh.mergeCells(1, 1, 1, headers.length); sh.getCell(1, 1).value = title; sh.getCell(1, 1).font = F({ size: 14, bold: true, color: NAVY });
    sh.mergeCells(2, 1, 2, headers.length); sh.getCell(2, 1).value = sub; sh.getCell(2, 1).font = F({ size: 9, color: MUTE }); sh.getCell(2, 1).alignment = { wrapText: true }; sh.getRow(2).height = 26;
    const hr = sh.getRow(4); hr.height = 26;
    headers.forEach((t, i) => { const c = hr.getCell(i + 1); c.value = t; c.font = F({ bold: true, size: 9.5, color: "FFFFFFFF" }); c.fill = fill(NAVY); c.border = B; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; });
    data.forEach((rowVals, k) => { const row = sh.getRow(5 + k);
      rowVals.forEach((v, j) => { const c = row.getCell(j + 1); c.value = v ?? ""; c.border = B; c.font = F({ size: 9 }); c.alignment = { wrapText: true, vertical: "top" };
        if (statusCols.includes(j)) { const st = { "Complied": ST["Complied"], "Deviation": ST["Deviation"], "To Confirm": ST["To Confirm"], "To Confirm": ST["To Confirm"], "Excluded": ST["Excluded"] }[v]; if (st) { c.fill = fill(st[0]); c.font = F({ size: 9, bold: true, color: st[1] }); } c.alignment = { horizontal: "center", vertical: "top" }; } }); });
    if (!data.length) { sh.mergeCells(5, 1, 5, headers.length); sh.getCell(5, 1).value = "None"; sh.getCell(5, 1).font = F({ size: 9, italic: true }); }
    sh.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
    return sh;
  };
  const its = (r.items || []).filter(it => it.req);
  if (its.length && !isExample) {
    
    const alt = [];
    for (const it of its) for (const [lab, id] of [["A · Best match", it.rec?.best], ["B · Alternative", it.rec?.alternative], ["C · Closest available", it.rec?.closest]]) {
      const c = (it.cands || []).find(x => x.id === id); if (!c) continue;
      const rows = HGMatch.compliance(it.req, c, { datasheets }); const dev = rows.filter(x => x.result === "Deviation").map(x => `${x.param}: ${x.off} vs ${x.req}`).join("; ");
      alt.push([it.sn, lab + (it.sel === c.id ? " (selected)" : ""), c.model, c.code.replace(/XXXXK$/, ""), `${c.w}W${c.custom ? " (customised)" : ""}`, c.lumens ? HGMatch.fmtLm(c.lumens) : "", c.ip, c.size, HGMatch.overall(rows), dev]);
    }
    tableSheet("Alternative Products", "ALTERNATIVE PRODUCT SCHEDULE", "Best match, alternative and closest available Hansagreen product per line, each verified against the client requirement.",
      ["S.No", "Recommendation", "Model", "Code", "Power", "Lumens (calc.)", "IP", "Size", "Result", "Differences"], [8, 22, 18, 20, 14, 16, 8, 24, 12, 44], alt, [8]);
    const emr = its.filter(it => it.req.emergency.required).map(it => { const ec = HGMatch.emergencyClass(it.req); const g = p => (it.rows || []).find(x => x.param === p);
      return [it.sn, it.requirement, ec.label, it.req.emergency.duration_h ? it.req.emergency.duration_h + " h" : "", `${it.model} ${it.model_no}`, it.extra || "", g("Emergency kit")?.result || g("Emergency")?.result || "", g("Maintained / non-maintained")?.result || "", qtyOf(it).q]; });
    tableSheet("Emergency Schedule", "EMERGENCY FIXTURE SCHEDULE", `Emergency luminaires in the tender.${exitInfo ? ` Exit lights: ${exitInfo.qty || exitInfo.lines + " line(s)"} – counted, not quoted.` : ""} Kit compatibility, mode, battery and emergency lumen output require datasheet confirmation.`,
      ["S.No", "Client description", "Emergency type", "Duration", "Proposed", "Emergency provision", "Kit compatibility", "Maintained / NM", "Qty"], [8, 40, 26, 10, 28, 30, 14, 14, 10], emr, [6, 7]);
    const exl = fixtures.filter(f => f.category === "exit" || f.category === "other").map(f => [f.sn, f.type_ref, f.description, f.qty, f.unit, f.category === "exit" ? "Exit light – counted, not quoted" : "Not a light fitting / outside scope"])
      .concat(its.filter(it => it.status === "Excluded").map(it => [it.sn, "", it.requirement, it.qty, it.unit, it.remarks || "Not in our product range"]));
    tableSheet("Excluded Items", "EXCLUDED ITEMS", "Items found in the tender that are not quoted.", ["S.No", "Type ref", "Description", "Qty", "Unit", "Reason"], [8, 16, 60, 10, 8, 36], exl);
    const mi = [];
    for (const it of its) {
      (it.rows || []).filter(x => x.result === "To Confirm").forEach(x => mi.push([it.sn, x.param, x.req, x.evidence || "Not in catalogue / datasheet", "Confirm with factory or manufacturer"]));
      it.req.missing.forEach(m => mi.push([it.sn, m, "Not stated in tender", "", "Ask client / consultant"]));
      it.req.conflicts.forEach(c => mi.push([it.sn, "Conflict", c, "", "Ask client / consultant"]));
    }
    fixtures.filter(f => (f.flags || []).length).forEach(f => mi.push([f.sn || f.type_ref, "BOQ line", f.description, f.flags.join(", "), "Review classification"]));
    tableSheet("Missing Information", "MISSING INFORMATION REPORT", "Parameters that could not be verified, data missing from the tender, conflicts and uncertain BOQ lines.", ["S.No", "Item", "Requirement / detail", "Why", "Action"], [10, 26, 44, 34, 30], mi);
  }
  if (rooms.length) {
    E.totals(rooms, r.items || []);
    const sh = wb.addWorksheet("Luminaire Schedule", { views: [{ showGridLines: false, state: "frozen", ySplit: 4 }] });
    sh.columns = [10, 30, 7, 8, 7, 7, 7, 7, 14, 9, 6, 6, 8, 7, 7, 8, 16].map(w => ({ width: w }));
    sh.mergeCells("A1:Q1"); sh.getCell("A1").value = "ESTIMATED LUMINAIRE SCHEDULE"; sh.getCell("A1").font = F({ size: 14, bold: true, color: NAVY });
    sh.mergeCells("A2:Q2"); sh.getCell("A2").value = "Room index K = L·W/(Hm·(L+W)); UF from table; N = Lux·Area/(Lumens·UF·MF 0.8); fittings laid out in a grid (spacing ≤ 1.5 Hm). Emergency fittings 1 per 26 m² where packs are used.";
    sh.getCell("A2").font = F({ size: 9, color: MUTE });
    const h = ["Room No.", "Room", "Level", "Area m²", "L (m)", "W (m)", "Hm (m)", "Lux", "Item", "Lumens", "K", "UF", "N lumen", "Grid", "Qty", "of which EM", "Area source"];
    const hr2 = sh.getRow(4); hr2.height = 28;
    h.forEach((t, i) => { const c = hr2.getCell(i + 1); c.value = t; c.font = F({ bold: true, size: 9, color: "FFFFFFFF" }); c.fill = fill(NAVY); c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = B; });
    let k = 5;
    for (const rm of rooms) {
      const c = rm._calc; const it = (r.items || []).find(x => String(x.sn) === String(rm.fitting_sn));
      const vals = [rm.no, rm.name, rm.level, +rm.area || "", c ? c.L : "", c ? c.W : "", +rm.hm || "", +rm.lux || "", it ? `${it.sn} ${it.model}` : "–", c ? c.flux : "", c ? c.K : "", c ? c.UF : "", c ? c.n : "", c ? `${c.nx} x ${c.ny}` : "", c ? c.qty : "", c ? c.em : "", rm.src];
      vals.forEach((v, i) => { const cell = sh.getRow(k).getCell(i + 1); cell.value = v; cell.border = B; cell.font = F({ size: 9, bold: i === 14 }); cell.alignment = { horizontal: [1, 8, 16].includes(i) ? "left" : "center", vertical: "middle", wrapText: true }; });
      if (/check|estimated|Enter/i.test(rm.src)) sh.getRow(k).getCell(17).fill = fill("FFFFF2CC");
      k++;
    }
    k++;
    sh.getCell(k, 1).value = "TOTALS BY ITEM"; sh.getCell(k, 1).font = F({ bold: true, color: NAVY }); k++;
    for (const [sn, q] of Object.entries(E.totals(rooms, r.items || []))) {
      const it = (r.items || []).find(x => String(x.sn) === sn);
      sh.mergeCells(k, 1, k, 14); sh.getCell(k, 1).value = `${sn} – ${it ? it.model + " " + (it.extra || "") : ""}`; sh.getCell(k, 1).font = F({ size: 9.5, bold: true });
      sh.getCell(k, 15).value = q; sh.getCell(k, 15).font = F({ size: 10, bold: true }); sh.getCell(k, 15).alignment = { horizontal: "center" }; k++;
    }
    sh.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
  }
  try { if (window.HGexpandSheet && !isExample) { const bd = { style: "thin", color: { argb: "FFC9CBD9" } }; window.HGexpandSheet(wb, o => ({ name: "Arial", size: 9.5, ...o }), { top: bd, left: bd, bottom: bd, right: bd }, { green: "FFC6EFCE", amber: "FFFFF2CC", red: "FFFCE4D6" }, { green: "FF006100", amber: "FF7F6000", red: "FF9C3D0F" }); } } catch (e) { console.warn(e); }
  return wb.xlsx.writeBuffer();
}
$("download").onclick = async () => {
  if (!downloads) { setStatus("Download is not available in this view.", true); return; }
  $("download").disabled = true;
  try {
    const buf = await buildExcel();
    const nm = (($("project").value || result?.project || "BOQ") + "_Hansagreen_Proposal").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") + ".xlsx";
    await downloads.save({ filename: nm, data: new Blob([buf]) });
    setStatus("Excel saved.");
  } catch (e) { setStatus(e?.code === "declined" ? "Download cancelled." : e?.code === "rate_limited" ? "A download prompt is already open." : "Could not create the Excel file.", e?.code !== "declined"); }
  finally { $("download").disabled = false; }
};

/* ---------------- file picking & start ---------------- */
$("drop").onclick = () => $("file").click();
$("drop").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } };
$("file").onchange = e => { if (e.target.files.length) addFiles([...e.target.files]); e.target.value = ""; };
["dragenter", "dragover"].forEach(t => $("drop").addEventListener(t, e => { e.preventDefault(); $("drop").classList.add("over"); }));
["dragleave", "drop"].forEach(t => $("drop").addEventListener(t, e => { e.preventDefault(); $("drop").classList.remove("over"); }));
$("drop").addEventListener("drop", e => { if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
// Ctrl+V anywhere in the workspace (not while typing in a field): screenshots / snips become images, text becomes a text document
document.addEventListener("paste", e => {
  const t = e.target; if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
  const ws = $("v-proposal"); if (ws && ws.hidden) return;
  const items = [...(e.clipboardData?.items || [])];
  const imgs = items.filter(i => i.kind === "file" && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
  const files = items.filter(i => i.kind === "file" && !/^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
  const text = e.clipboardData?.getData("text/plain") || "";
  if (!imgs.length && !files.length && !text.trim()) return;
  e.preventDefault();
  $("drop").classList.add("pasted"); setTimeout(() => $("drop").classList.remove("pasted"), 900);
  if (imgs.length) addImageFiles(imgs);
  if (files.length) addFiles(files);
  if (!imgs.length && !files.length && text.trim()) addTextDoc(text);
  setStatus(imgs.length ? `Screenshot added (${imgs.length}).` : files.length ? "File(s) added." : "Text added.");
});
$("pasteSnip").onclick = async () => {
  try {
    const items = await navigator.clipboard.read(); const imgs = [];
    for (const it of items) { const tp = it.types.find(x => /^image\//.test(x)); if (tp) imgs.push(await it.getType(tp)); }
    if (imgs.length) { await addImageFiles(imgs); setStatus(`Screenshot added (${imgs.length}).`); return; }
    const txt = await navigator.clipboard.readText().catch(() => ""); if (txt.trim()) { addTextDoc(txt); setStatus("Text added from the clipboard."); return; }
    setStatus("The clipboard has no screenshot. Take a snip (Win+Shift+S or Cmd+Shift+4), then press Ctrl+V on this page.");
  } catch (err) { setStatus("Press Ctrl+V (Cmd+V on Mac) on this page to paste your screenshot or snip."); }
};
$("pasteTextBtn").onclick = () => { $("textIn").hidden = false; $("textBox").focus(); };
$("textCancel").onclick = () => { $("textIn").hidden = true; $("textBox").value = ""; $("textStatus").textContent = ""; };
$("textAdd").onclick = () => { const d = addTextDoc($("textBox").value, $("textKind").value); if (!d) { $("textStatus").textContent = "Nothing to add yet."; return; } $("textBox").value = ""; $("textIn").hidden = true; setStatus(`${d.name} added – ${d.info}.`); };
$("takePhoto").onclick = () => $("photoIn").click();
$("photoIn").onchange = async e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) { await addImageFiles(f, "Photo"); setStatus("Photo added."); } };
$("clear").onclick = () => { docs = []; renderDocs(); };
// Save & lock (Manu, 26 Nov 2026): saves the project now and locks every line, so the last update cannot be changed by re-runs
$("pvSave").onclick = async () => {
  if (!result || isExample) return;
  let n = 0; (result.items || []).forEach(it => { if (!it.locked) { it.locked = true; n++; } });
  result.savedAt = new Date().toISOString(); result.savedBy = (typeof uid !== "undefined" && uid) || "";
  try { saveDraft(); } catch (e) {}
  try { await saveProject(false); } catch (e) { setStatus("Could not save: " + (e.message || e), true); return; }
  const t = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  $("pvSave").textContent = `✓ Saved ${t}`; setTimeout(() => { const b = $("pvSave"); if (b) b.textContent = "💾 Save & lock"; }, 8000);
  setStatus(`Saved at ${t} – ${result.items.length} lines locked${n ? ` (${n} newly)` : ""}. Untick a line's Lock to change it again.`);
  render();
};
$("pvRefresh").onclick = () => { try { validateAll(); } catch (e) {} pageView = true; showPageView(true); setStatus("Preview refreshed from the product sheet."); };
$("newBtn").onclick = () => { if (!confirmNew()) return; dropDraft(); location.reload(); };
$("projNew").onclick = () => { dropDraft(); location.reload(); };
function confirmNew() { const b = $("newBtn"); if (b.dataset.armed) return true; b.dataset.armed = 1; b.textContent = "Tap again to clear this proposal"; setTimeout(() => { delete b.dataset.armed; b.textContent = "Start new tender"; }, 4000); return false; }

(async () => {
  try {
    DATA = await (await fetch("data.json?v=20261126")).json();
    $("logo").src = "data:image/png;base64," + DATA.logo;
    M.init(DATA.catalogue);     // applies the house efficacy rules to DATA.catalogue first
    CAT_TEXT = DATA.catalogue.map(c => [c.t, c.m, c.p, c.e, c.ip, c.sz, c.c].join(" | ")).join("\n");
    try { const q = await (await fetch("quotes.json?v=20261126")).json(); M.initQuotes(q); window.HG_QUOTES = q; } catch (e) { console.warn("quote history not loaded", e); }
  } catch (e) { setStatus("Could not load the catalogue. Reload the page.", true); }
  $("codes").innerHTML = DATA ? DATA.catalogue.map(c => `<option value="${esc(c.c)}">${esc(c.m)} ${esc(c.p)} – ${esc(c.t)}</option>`).join("") : "";
  stepUI("", "", []); renderDsLib();
  const dr = loadDraft();
  if (dr && dr.result) {
    $("resume").hidden = false;
    $("resumeText").textContent = `Unfinished proposal: ${dr.project || dr.result.project || "untitled"} – ${dr.result.items.length} lines, saved ${new Date(dr.t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.`;
    $("resumeBtn").onclick = () => {
      result = dr.result; rooms = dr.rooms || []; projectNo = dr.projectNo || null; fixtures = dr.fixtures || []; clientRows = dr.clientRows || []; exitInfo = dr.exitInfo || null; renderFixtures();
      if (projectNo) { $("projNo").textContent = `Project #${projectNo}`; $("projNo").hidden = false; } boqLines = dr.boqLines || []; digest = dr.digest || digest;
      $("customer").value = dr.customer || ""; $("project").value = dr.project || ""; isExample = false; validateAll();
      $("resume").hidden = true; reveal(["secFix", "secProp", "secPrev", "secQt"]); if (window.qtPrefill) qtPrefill(); render(); renderRooms(); renderDash(); showPageView(true);
    };
    $("discardBtn").onclick = () => { dropDraft(); $("resume").hidden = true; };
  }
  try { sample = await window.claude?.use("sample"); } catch (e) { sample = null; }
  try { downloads = await window.claude?.use("downloads"); } catch (e) { downloads = null; }
  if (!downloads) downloads = { save: async ({ filename, data }) => {   // fallback for colleagues/editors: plain browser download
    const blob = data instanceof Blob ? data : new Blob([data], { type: /\.html?$/i.test(filename) ? "text/html" : "application/octet-stream" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = filename; a.rel = "noopener"; a.style.display = "none"; document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }, fallback: true };
  startRegister();
  if (!sample) setStatus("Claude cannot run in this view. If the link is shared as Public, Claude is switched off for everyone – the owner should open Share and change it to the organisation or named people, then reload.");
  $("download").hidden = !downloads; $("downloadPage").hidden = !downloads; $("fixXlsx").hidden = !downloads; $("repBtn").hidden = !downloads;
  checkReady();
})();

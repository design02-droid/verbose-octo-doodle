/* Plan analyzer (Lighting Design, 24 Nov 2026): count the light fixtures on a lighting / landscape / indoor / outdoor plan
   (PDF or snip) and give a consolidated fixture list with quantities, like a BOQ.
   How it counts:
   1. Claude reads the legend (symbol + type ref + description) from the plan, or from notes you type.
   2. Tags printed next to symbols (L1, D2, WL-03 …) are counted exactly from the PDF text layer when the PDF has one.
   3. Every page is cut into tiles and Claude counts each legend symbol per tile (whole symbols whose centre is in the tile).
   The quantity uses the exact tag count when there is one, otherwise the symbol count – each line says how it was counted,
   and lines where the two disagree are marked "check". Counting symbols from a picture is never 100 %: always check the
   amber lines, add a comment and re-count. */
(function () {
  const $ = id => document.getElementById(id);
  const E = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let files = [], plan = null, busy = false, t0 = 0;
  const KEY = "hg_plan_draft_v1";
  // every plan count is a project in the register, numbered in save order like BOQ projects (Lighting Design, 24 Nov 2026)
  async function saveToRegister() {
    if (!plan || typeof db === "undefined" || !db) return;
    try {
      if (!plan.no && window.HGnextNo) plan.no = await HGnextNo();
      if (!plan.no) return;
      const now = new Date().toISOString(), tot = plan.rows.reduce((a, r) => a + (r.qty || 0), 0);
      const doc = { no: plan.no, type: "plan", name: plan.project || "Plan count", customer: plan.customer || "", files: plan.files, lines: plan.rows.length, counts: {}, fittings: tot,
        timeMin: Math.max(1, Math.round((plan.ms || 0) / 60000)), firstMin: Math.max(1, Math.round((plan.ms || 0) / 60000)), created: plan.created || now, updated: now, by: (typeof uid !== "undefined" && uid) || "",
        plan: JSON.parse(JSON.stringify({ ...plan, pages: undefined })) };
      plan.created = doc.created;
      await db.doc("projects/p" + (window.HGpad ? HGpad(plan.no) : String(plan.no).padStart(4, "0"))).set(doc);
      const el = $("plNo"); if (el) { el.textContent = "Project #" + plan.no; el.hidden = false; }
    } catch (e) { st("Counted, but could not save to the project register: " + (e.message || e), true); }
  }
  window.HGopenPlan = p => {
    const d = p.plan || {}; plan = { ...d, no: p.no, created: p.created }; files = [];
    const a = document.querySelector('.nav a[data-view="plans"]'); if (a) a.click();
    $("plProject").value = plan.project || p.name || ""; $("plCustomer").value = plan.customer || p.customer || "";
    window.__plPages = null; renderFiles(); renderResult(); const el = $("plNo"); if (el) { el.textContent = "Project #" + p.no; el.hidden = false; }
    st("Opened from the project register. Attach the plan again only if you want to re-count.");
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(plan)); } catch (e) {} try { if (plan && typeof db !== "undefined" && db) db.doc("plans/" + plan.id).set(JSON.parse(JSON.stringify({ ...plan, pages: undefined }))); } catch (e) {} };

  /* ---------- progress ring (same look as the proposal page) ---------- */
  function prog(done, total, label) {
    if (window.HGrun) return HGrun.step(done, total, label);
    const el = $("plProg"); if (!el) return; const p = total ? Math.min(1, done / total) : 0, C = 2 * Math.PI * 18;
    el.hidden = false; el.className = "qprog run";
    el.innerHTML = `<svg viewBox="0 0 44 44" width="44" height="44"><circle cx="22" cy="22" r="18" class="trk"/><circle cx="22" cy="22" r="18" class="bar" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - p)}"/></svg><div><b>${E(label)}</b><span>${done} of ${total} · ${Math.round(p * 100)}%</span></div>`;
  }
  function progDone(msg) {
    if (window.HGrun) return HGrun.done(msg, true);
    const el = $("plProg"); if (!el) return; el.hidden = false; el.className = "qprog fin";
    el.innerHTML = `<svg viewBox="0 0 44 44" width="44" height="44"><circle cx="22" cy="22" r="18" class="bar" style="stroke-dasharray:113.1;stroke-dashoffset:0"/><path d="M14 22.5l5.5 5.5L30.5 17" class="tick"/></svg><div><b>Finished</b><span>${E(msg)}</span></div>`;
  }
  const st = (t, err) => { const el = $("plStatus"); if (el) { el.textContent = t; el.className = "status" + (err ? " err" : ""); } };
  const fmtT = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? Math.max(1, Math.round(ms / 1000)) + " s" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min"; };

  /* ---------- files ---------- */
  function renderFiles() {
    $("plFiles").innerHTML = files.map((f, i) => `<div class="filechip"><b>${E(f.name)}</b><small>${E(f.info || "")}</small><button class="x" data-plx="${i}" aria-label="Remove">×</button></div>`).join("");
    $("plFiles").querySelectorAll("[data-plx]").forEach(b => b.onclick = () => { files.splice(+b.dataset.plx, 1); renderFiles(); });
    $("plRun").disabled = !files.length;
  }
  async function addFiles(list) {
    for (const f of list) {
      if (!/pdf|image/.test(f.type) && !/\.(pdf|png|jpe?g|webp)$/i.test(f.name)) continue;
      files.push({ name: f.name || "Snip", file: f, info: /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? "PDF plan" : "Image / snip" });
    }
    renderFiles();
  }
  const canvasBlob = cv => new Promise(r => cv.toBlob(r, "image/jpeg", 0.88));
  // pages: full image (for the legend), tiles (for counting) and the text layer (for exact tag counts)
  async function loadPages() {
    const pages = [];
    for (const f of files) {
      if (/\.pdf$/i.test(f.name) || /pdf/.test(f.file.type)) {
        const pdf = await pdfjsLib.getDocument({ data: await f.file.arrayBuffer() }).promise;
        for (let p = 1; p <= Math.min(pdf.numPages, 12); p++) {
          const page = await pdf.getPage(p), vp1 = page.getViewport({ scale: 1 });
          const scale = Math.min(4, 4200 / Math.max(vp1.width, vp1.height)), vp = page.getViewport({ scale });
          const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
          await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
          const tc = await page.getTextContent(); const words = [];
          for (const it of tc.items) { const s = String(it.str || "").trim(); if (!s) continue; words.push({ s, x: it.transform[4], y: Math.round(it.transform[5]) }); }
          pages.push({ label: `${f.name} – page ${p}`, cv, words });
        }
      } else {
        const bmp = await createImageBitmap(f.file); const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height; cv.getContext("2d").drawImage(bmp, 0, 0);
        pages.push({ label: f.name, cv, words: [] });
      }
    }
    return pages;
  }
  async function shrink(cv, max) { const k = Math.min(1, max / Math.max(cv.width, cv.height)); const c = document.createElement("canvas"); c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k); c.getContext("2d").drawImage(cv, 0, 0, c.width, c.height); return canvasBlob(c); }
  async function tiles(cv) {
    const big = Math.max(cv.width, cv.height), n = big > 3200 ? 3 : big > 1800 ? 2 : 1, out = [];
    const tw = Math.ceil(cv.width / n), th = Math.ceil(cv.height / n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const t = document.createElement("canvas"); const w = Math.min(tw, cv.width - c * tw), h = Math.min(th, cv.height - r * th);
      const k = Math.min(1, 1600 / Math.max(w, h)); t.width = Math.round(w * k); t.height = Math.round(h * k);
      t.getContext("2d").drawImage(cv, c * tw, r * th, w, h, 0, 0, t.width, t.height);
      out.push({ blob: await canvasBlob(t), name: `row ${r + 1}, col ${c + 1}` });
    }
    return out;
  }

  /* ---------- counting ---------- */
  const legendTxt = L => L.map(x => `- ${x.tag}: ${x.symbol}${x.linear ? " (linear – count each separate piece)" : ""}${x.description && !/^(Light fixture symbol|Linear fitting)$/.test(x.description) ? " – " + x.description : ""}`).join("\n");
  // the client does not name the fittings: find every distinct light symbol on the plan (shape, size, colour) and keep one example crop of each
  async function readLegend(pages, notes) {
    const imgs = []; for (const p of pages.slice(0, 4)) imgs.push(await shrink(p.cv, 1800));
    const txt = pages.map(p => p.words.map(w => w.s).join(" ")).join("\n").slice(0, 20000);
    const out = await askJSON(`You are a lighting estimator looking at a lighting / landscape / indoor / outdoor plan (${imgs.length} image(s), in order).
List every DISTINCT light-fixture symbol drawn on the plan. Group symbols that look the same; make a separate group whenever shape, size, fill or colour differ (e.g. small filled circle, large open circle, circle with cross, small square, rectangle, triangle, short thick line, long dashed line). Linear fittings drawn as lines are their own groups – if a length is printed or the line length can be judged from a scale, give the typical piece length in metres (e.g. 1.2).
If a legend names a symbol, give its tag and description; otherwise leave tag empty and describe only the look.
Ignore furniture, sockets, switches, CCTV, sprinklers, trees/plants, north arrows, title blocks and dimension marks.
For each group give one clear example's position: image number (1-based) and its box as fractions of that image (x, y = top-left, w, h).
${notes ? "THE ESTIMATOR'S NOTES (follow them):\n" + notes + "\n" : ""}TEXT ON THE PLAN (may be empty): ${txt || "(none)"}
Also give the box of the legend / symbol key table if there is one (so its symbols are not counted as fittings).
Reply with only JSON: {"legend":{"img":1,"x":0,"y":0,"w":0,"h":0} or null,"symbols":[{"tag":"","look":"","shape":"circle|square|rectangle|triangle|line|other","colour":"","size":"small|medium|large","linear":false,"piece_m":null,"description":"","example":{"img":1,"x":0,"y":0,"w":0,"h":0}}]}`, { images: imgs, tier: "complex" });
    LEG = out && out.legend && +out.legend.w > 0 ? out.legend : null;
    const S = (out && out.symbols || []).filter(x => x && (x.look || x.shape));
    return S.map((x, k) => {
      const id = "S" + (k + 1);
      let thumb = "";
      try { const e = x.example || {}, pg = pages[Math.max(0, Math.min(pages.length - 1, (+e.img || 1) - 1))], cv = pg.cv;
        const pad = 0.6, w = Math.max(0.004, +e.w || 0.02), h = Math.max(0.004, +e.h || 0.02);
        const sx = Math.max(0, ((+e.x || 0) - w * pad) * cv.width), sy = Math.max(0, ((+e.y || 0) - h * pad) * cv.height), sw = Math.min(cv.width - sx, w * (1 + 2 * pad) * cv.width), sh = Math.min(cv.height - sy, h * (1 + 2 * pad) * cv.height);
        if (sw > 2 && sh > 2) { const t = document.createElement("canvas"), k2 = 72 / Math.max(sw, sh); t.width = Math.round(sw * k2); t.height = Math.round(sh * k2); const g = t.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, t.width, t.height); g.drawImage(cv, sx, sy, sw, sh, 0, 0, t.width, t.height); thumb = t.toDataURL("image/png"); } } catch (e) {}
      const base = String(x.look || x.shape || "").trim(), low = base.toLowerCase();
      const look = [x.size && !low.includes(String(x.size).toLowerCase()) ? x.size : "", x.colour && !/black/i.test(x.colour) && !low.includes(String(x.colour).toLowerCase()) ? x.colour : "", base].filter(Boolean).join(" ");
      let sizePx = 0; try { const e = x.example || {}, pg = pages[Math.max(0, Math.min(pages.length - 1, (+e.img || 1) - 1))]; sizePx = Math.max((+e.w || 0) * pg.cv.width, (+e.h || 0) * pg.cv.height); } catch (e) {}
      return { tag: (x.tag || "").trim() || id, id, sizePx, symbol: look, shape: x.shape || "", description: x.description || (x.linear || x.shape === "line" ? "Linear fitting" : `Light fitting – ${look} symbol`), linear: !!x.linear || x.shape === "line", piece_m: x.piece_m || null, thumb };
    });
  }
  function tagCounts(pages, L) {
    const res = {}; L.forEach(x => res[x.tag] = pages.map(() => 0));
    pages.forEach((p, pi) => {
      const byLine = {}; p.words.forEach(w => { (byLine[w.y] = byLine[w.y] || []).push(w); });
      for (const w of p.words) {
        const line = byLine[w.y] || [], longLine = line.reduce((n, x) => n + x.s.split(/\s+/).length, 0) >= 5;     // legend / notes lines are skipped
        if (longLine) continue;
        for (const tok of w.s.split(/[\s,;()]+/)) { const k = L.find(x => x.tag.toUpperCase() === tok.toUpperCase()); if (k) res[k.tag][pi]++; }
      }
    });
    return res;
  }
  /* ---------- counting: 3 passes with positions, cross-checked (Manu, 26 Nov 2026: "run at least 3 times … give me 100% count") ----------
     Every pass cuts the plan into overlapping tiles on a different grid and asks Claude for the centre of every symbol, with a
     picture key of all symbols beside each tile. Positions are merged across tiles (no double counting at tile edges) and across
     passes: a fitting found in 2 or 3 passes is sure; one found in only 1 pass is "to confirm" and asked in the question pop-up.
     Each type gets a marked plan so the count can be checked by eye. */
  let LEG = null;
  function gridTiles(cv, n, shift) {
    const out = [], ov = 0.08, tw = cv.width / n, th = cv.height / n, off = shift ? 0.5 : 0, cells = [];
    for (let r = -off; r < n; r++) for (let c = -off; c < n; c++) cells.push([r, c]);
    return cells.map(([r, c]) => { const x0 = Math.max(0, (c - ov) * tw), y0 = Math.max(0, (r - ov) * th), x1 = Math.min(cv.width, (c + 1 + ov) * tw), y1 = Math.min(cv.height, (r + 1 + ov) * th);
      return { x0, y0, w: x1 - x0, h: y1 - y0 }; }).filter(t => t.w > 40 && t.h > 40);
  }
  async function tileBlob(cv, t) { const k = Math.min(1.6, 1600 / Math.max(t.w, t.h)), c = document.createElement("canvas"); c.width = Math.round(t.w * k); c.height = Math.round(t.h * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(cv, t.x0, t.y0, t.w, t.h, 0, 0, c.width, c.height); return canvasBlob(c); }
  async function keySheet(L) {     // one picture with every symbol crop and its tag – shown to Claude beside each tile
    const cols = Math.min(4, L.length), rows = Math.ceil(L.length / cols), W = 150, H = 120, c = document.createElement("canvas"); c.width = cols * W; c.height = rows * H;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.font = "bold 18px Arial"; g.fillStyle = "#000";
    for (let i = 0; i < L.length; i++) { const x = (i % cols) * W, y = Math.floor(i / cols) * H; g.fillText(L[i].tag, x + 6, y + 20);
      if (L[i].thumb) { await new Promise(res => { const im = new Image(); im.onload = () => { g.drawImage(im, x + 35, y + 25, 85, 85); res(); }; im.onerror = res; im.src = L[i].thumb; }); }
      g.strokeStyle = "#999"; g.strokeRect(x + 1, y + 1, W - 2, H - 2); }
    return canvasBlob(c);
  }
  const inLegend = (pi, x, y, cv) => LEG && (+LEG.img || 1) - 1 === pi && x >= LEG.x * cv.width && x <= (LEG.x + LEG.w) * cv.width && y >= LEG.y * cv.height && y <= (LEG.y + LEG.h) * cv.height;
  function tolOf(r, cv) { return Math.max(r.sizePx ? r.sizePx * 1.2 : 0, Math.max(cv.width, cv.height) * 0.012, 8); }
  function mergePts(pts, tol) { const out = []; for (const p of pts) { const q = out.find(o => Math.hypot(o.x - p.x, o.y - p.y) < tol); if (q) { q.n++; q.x = (q.x * (q.n - 1) + p.x) / q.n; q.y = (q.y * (q.n - 1) + p.y) / q.n; } else out.push({ ...p, n: 1 }); } return out; }
  async function onePass(pages, L, want, key, passNo, hint, tick) {
    const res = {}; want.forEach(x => res[x.tag] = pages.map(() => []));
    for (let pi = 0; pi < pages.length; pi++) { const cv = pages[pi].cv, big = Math.max(cv.width, cv.height), n0 = big > 3200 ? 3 : big > 1800 ? 2 : 1;
      const T = passNo === 1 ? gridTiles(cv, n0, false) : passNo === 2 ? gridTiles(cv, n0, true) : gridTiles(cv, n0 + 1, false);
      for (const t of T) { tick();
        try {
          const out = await askJSON(`You are counting light fixtures on a lighting plan, symbol by symbol, for a quotation – every fitting matters.
Image 1 is the SYMBOL KEY: each box shows one symbol with its tag. Image 2 is one part of the plan.
Find EVERY occurrence in image 2 of these symbols (a symbol that differs in shape, size, fill or colour is a different tag):
${legendTxt(want)}
Look carefully at the whole image, including symbols drawn over furniture, tables, beds and walls, symbols that touch each other, and symbols near the edges. Do not count the legend / key table, title block or notes. For linear fittings give one point per separate piece.${hint ? "\nThe estimator's note (follow it): " + hint : ""}
For each occurrence give its centre as fractions of image 2 (x from left, y from top, 0–1).
Reply with only JSON: {"marks":[{"tag":"S1","pts":[[0.12,0.40]]}]}`, { images: [key, await tileBlob(cv, t)] });
          for (const m of (out && out.marks) || []) { const k = want.find(x => x.tag.toUpperCase() === String(m.tag || "").toUpperCase()); if (!k) continue;
            for (const pt of m.pts || []) { const fx = +pt[0], fy = +pt[1]; if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) continue; const x = t.x0 + fx * t.w, y = t.y0 + fy * t.h; if (!inLegend(pi, x, y, cv)) res[k.tag][pi].push({ x, y }); } }
        } catch (e) { if (e && e.name === "AbortError") throw e; }
      }
      want.forEach(x => { res[x.tag][pi] = mergePts(res[x.tag][pi], tolOf(x, cv)).map(({ x, y }) => ({ x, y })); });
    }
    return res;
  }
  async function countPasses(pages, L, only, hint, label) {
    const want = only ? L.filter(x => x.tag === only) : L, key = await keySheet(L), P = 3;
    let nT = 0; pages.forEach(pg => { const big = Math.max(pg.cv.width, pg.cv.height), n0 = big > 3200 ? 3 : big > 1800 ? 2 : 1; nT += gridTiles(pg.cv, n0, false).length + gridTiles(pg.cv, n0, true).length + gridTiles(pg.cv, n0 + 1, false).length; });
    let d = 0; const passes = [];
    for (let k = 1; k <= P; k++) { passes.push(await onePass(pages, L, want, key, k, hint, () => { d++; prog(d, nT, `${label} – pass ${k} of ${P}`); st(`${label}: pass ${k} of 3 – part ${d} of ${nT}…`); })); }
    const out = {};
    want.forEach(x => { out[x.tag] = pages.map((pg, pi) => { const all = []; passes.forEach((ps, k) => ps[x.tag][pi].forEach(p => all.push({ ...p, k })));
      const tol = tolOf(x, pg.cv), cl = []; for (const p of all) { const q = cl.find(o => Math.hypot(o.x - p.x, o.y - p.y) < tol); if (q) { q.ks.add(p.k); q.x = (q.x + p.x) / 2; q.y = (q.y + p.y) / 2; } else cl.push({ x: p.x, y: p.y, ks: new Set([p.k]) }); }
      return { sure: cl.filter(c => c.ks.size >= 2).map(({ x, y }) => ({ x, y })), maybe: cl.filter(c => c.ks.size === 1).map(({ x, y }) => ({ x, y })), perPass: passes.map(ps => ps[x.tag][pi].length) }; }); });
    return out;
  }
  function rowFrom(x, tagQ, C) {
    const sure = C.reduce((a, c) => a + c.sure.length, 0), maybe = C.reduce((a, c) => a + c.maybe.length, 0), passes = [0, 1, 2].map(k => C.reduce((a, c) => a + (c.perPass[k] || 0), 0));
    const tSum = (tagQ || []).reduce((a, b) => a + b, 0), useTag = tSum > 0, med = [...passes].sort((a, b) => a - b)[1];     // the middle of the 3 passes
    return { ...x, qty: useTag ? tSum : med, perPage: useTag ? tagQ : C.map(c => [...c.perPass].sort((a, b) => a - b)[1] || 0), tagQty: tSum, visQty: med, maybe, sure, passes, pts: C.map(c => ({ sure: c.sure, maybe: c.maybe })),
      how: useTag ? "tags on the drawing (exact)" : `symbols – 3 passes (${passes.join(" / ")})`, check: new Set(passes).size > 1 || (useTag && Math.abs(tSum - med) > 0), comment: x.comment || "" };
  }

  async function run() {
    if (busy) return; if (typeof sample === "undefined" || !sample) { st("Sign in with your Microsoft account to count plans.", true); return; }
    busy = true; $("plRun").disabled = true; t0 = Date.now(); window.HGrun && HGrun.start("Counting the plan");
    window.__plPrevNo = plan && plan.no && plan.files && plan.files.join("|") === files.map(f => f.name).join("|") ? plan.no : null;     // same plan re-counted keeps its number
    try {
      st("Reading the plan pages…"); prog(0, 1, "Reading pages");
      const pages = await loadPages(); if (!pages.length) throw new Error("No PDF pages or images found");
      st("Finding the light symbols…"); prog(0, 1, "Finding symbols");
      const L = await readLegend(pages, $("plNotes").value.trim());
      if (!L.length) throw new Error("No light symbols found – check the file is a lighting plan, or describe the symbols in the notes box and run again");
      const tagC = tagCounts(pages, L);
      const C = await countPasses(pages, L, null, $("plNotes").value.trim(), "Counting symbols");
      plan = { id: plan && plan.id || "pl-" + Date.now().toString(36), project: $("plProject").value.trim(), customer: $("plCustomer").value.trim(), files: files.map(f => f.name),
        pageLabels: pages.map(p => p.label), rows: L.map(x => rowFrom(x, tagC[x.tag], C[x.tag])), started: t0, finished: Date.now(), ms: Date.now() - t0, at: new Date().toISOString() };
      if (plan && window.__plPrevNo) plan.no = window.__plPrevNo;
      window.__plPages = pages; save(); renderResult(); await saveToRegister();
      const tot = plan.rows.reduce((a, r) => a + r.qty, 0);
      progDone(`${plan.rows.length} fixture types · ${tot} fittings`); st(`Done in ${fmtT(plan.ms)} – counted 3 times and cross-checked. Where the 3 counts differ, answer the question (open the marks to check by eye).`);
      askPlanQs();
    } catch (e) { st("Could not count the plan: " + (e.message || e), true); window.HGrun && HGrun.fail("plan count stopped"); }
    busy = false; $("plRun").disabled = !files.length;
  }
  async function recount(i) {
    const r = plan && plan.rows[i]; if (!r || busy) return;
    const hint = ($("plc" + i) || {}).value || "";
    const m = hint.match(/(?:qty|quantity|count|total|is|=)\s*(\d+)/i);
    if (m) { r.qty = +m[1]; r.how = "set by estimator"; r.check = false; r.comment = hint; save(); renderResult(); saveToRegister(); st(`${r.tag} set to ${r.qty}.`); return; }
    const pages = window.__plPages; if (!pages) { st("Attach the plan again to re-count (pages are not kept after a reload).", true); return; }
    busy = true; const t1 = Date.now(); window.HGrun && HGrun.start(`Re-counting ${r.tag}`);
    try {
      const L = plan.rows.map(x => ({ tag: x.tag, symbol: x.symbol, description: x.description, linear: x.linear, thumb: x.thumb, sizePx: x.sizePx }));
      const C = await countPasses(pages, L, r.tag, hint || "Re-check this symbol very carefully – the estimator thinks the count is wrong.", `Re-counting ${r.tag}`);
      const before = r.qty, nr = rowFrom({ ...r, comment: hint }, r.tagQty ? r.perPage : null, C[r.tag]); Object.assign(r, nr);
      plan.ms += Date.now() - t1; save(); renderResult(); saveToRegister(); progDone(`${r.tag}: ${before} → ${r.qty}`);
      st(`${r.tag} re-counted 3 times: ${r.passes.join(" / ")} → ${r.qty}${new Set(r.passes).size > 1 ? " – the counts differ, please confirm in the question" : " – all 3 agree"}.`); askPlanQs([i]);
    } catch (e) { st("Re-count failed: " + (e.message || e), true); window.HGrun && HGrun.fail("re-count stopped"); }
    busy = false;
  }
  // marked plan for one type: green = found in 2–3 passes, orange = found once (to confirm)
  function showMarks(i) {
    const r = plan && plan.rows[i], pages = window.__plPages; if (!r) return;
    if (!pages || !r.pts) { st("Attach the plan and count again to see the marks.", true); return; }
    const imgs = pages.map((pg, pi) => { const s = Math.min(1, 1400 / Math.max(pg.cv.width, pg.cv.height)), c = document.createElement("canvas"); c.width = Math.round(pg.cv.width * s); c.height = Math.round(pg.cv.height * s);
      const g = c.getContext("2d"); g.drawImage(pg.cv, 0, 0, c.width, c.height); const P = r.pts[pi] || { sure: [], maybe: [] }; let n = 0;
      const mark = (p, col) => { n++; g.lineWidth = 3; g.strokeStyle = col; g.beginPath(); g.arc(p.x * s, p.y * s, Math.max(10, (r.sizePx || 20) * s * 0.9), 0, 7); g.stroke(); g.fillStyle = col; g.font = "bold 14px Arial"; g.fillText(String(n), p.x * s + 12, p.y * s - 10); };
      P.sure.forEach(p => mark(p, "#1e9e46")); P.maybe.forEach(p => mark(p, "#e07b00")); return c.toDataURL("image/jpeg", 0.85); });
    const w = document.createElement("div"); w.className = "qqpop";
    w.innerHTML = `<div class="box" style="max-width:1100px"><div class="hd"><b>${E(r.tag)} – ${r.qty} counted (3 counts: ${E((r.passes || []).join(" / "))})</b><button class="btn small" data-x>Close</button></div><p class="sub" style="margin:0 0 8px">Green = found in 2–3 passes · orange = found once. Numbers are the order found.</p>${imgs.map(u => `<img src="${u}" style="width:100%;border:1px solid var(--line);border-radius:8px;margin-bottom:8px" alt="Marked plan">`).join("")}</div>`;
    document.body.appendChild(w); w.querySelector("[data-x]").onclick = () => w.remove();
  }
  // questions: fittings not found in every pass, or passes that disagree – the estimator decides
  function askPlanQs(only) {
    if (!plan) return; const Q = plan.rows.map((r, i) => ({ r, i })).filter(({ r, i }) => (!only || only.includes(i)) && !r.tagQty && new Set(r.passes || []).size > 1 && r.how !== "set by estimator");
    if (!Q.length) return; document.querySelectorAll(".qqpop").forEach(x => x.remove());
    const w = document.createElement("div"); w.className = "qqpop";
    const draw = () => { const left = Q.filter(q => q.r.how !== "set by estimator");
      w.innerHTML = `<div class="box"><div class="hd"><b>Claude has ${left.length || "no more"} question${left.length === 1 ? "" : "s"} about this count</b>${left.length ? "" : `<button class="btn small" data-x>Close</button>`}</div><p class="sub" style="margin:0 0 10px">Each type was counted 3 times. Where the passes did not agree, choose the right number – open the marks to check by eye.</p>` +
        Q.map(({ r, i }) => `<div class="qq ${r.how === "set by estimator" ? "done" : ""}"><div class="qqt">${r.thumb ? `<img src="${r.thumb}" style="width:34px;height:34px;vertical-align:middle;border:1px solid var(--line);border-radius:6px;margin-right:6px">` : ""}${E(r.tag)} – ${E(r.symbol)}</div>
          <div class="qql">The 3 counts were ${E((r.passes || []).join(" / "))} – which is right? (marks: green = found 2–3 times, orange = found once)</div>
          <div class="qqo">${[...new Set(r.passes || [])].sort((a, b) => a - b).map(v => `<button class="qopt" data-pq="${i}" data-v="${v}">${v}${v === r.visQty ? " (middle)" : ""}</button>`).join("")}<button class="qopt" data-mk="${i}">Show marks</button><input class="plq" data-pqn="${i}" placeholder="other" inputmode="numeric" style="width:70px"></div></div>`).join("") + `</div>`;
      w.querySelectorAll("[data-pq]").forEach(b => b.onclick = () => setQ(+b.dataset.pq, +b.dataset.v));
      w.querySelectorAll("[data-pqn]").forEach(inp => inp.onchange = () => setQ(+inp.dataset.pqn, parseInt(inp.value) || 0));
      w.querySelectorAll("[data-mk]").forEach(b => b.onclick = () => showMarks(+b.dataset.mk));
      const x = w.querySelector("[data-x]"); if (x) x.onclick = () => w.remove(); };
    const setQ = (i, v) => { const r = plan.rows[i]; r.qty = Math.max(0, v); r.how = "set by estimator"; r.check = false; save(); renderResult(); saveToRegister(); draw(); };
    draw(); document.body.appendChild(w);
  }

  /* ---------- result, preview, Excel, send to BOQ ---------- */
  function renderResult() {
    const box = $("plResult"); if (!plan) { box.hidden = true; return; } box.hidden = false;
    const tot = plan.rows.reduce((a, r) => a + r.qty, 0), nCheck = plan.rows.filter(r => r.check).length;
    $("plSum").innerHTML = `<div class="kpi"><b>${plan.rows.length}</b><span>fixture types</span></div><div class="kpi"><b>${tot}</b><span>fittings counted</span></div><div class="kpi"><b>${nCheck}</b><span>to check</span></div><div class="kpi"><b>${fmtT(plan.ms)}</b><span>time spent</span></div>`;
    $("plBody").innerHTML = plan.rows.map((r, i) => `<tr class="${r.check ? "ql-amber" : "ql-green"}"><td class="c"><b>${E(r.tag)}</b></td><td>${r.thumb ? `<img class="plthumb" src="${r.thumb}" alt="Symbol ${E(r.tag)}">` : ""}<div class="sub">${E(r.symbol)}</div></td><td>${E(r.description)}${r.linear ? ` <span class="sub">(linear – ${r.piece_m ? "pieces of about " + E(r.piece_m) + " m, ≈ " + Math.round(r.qty * r.piece_m * 10) / 10 + " m in total" : "pieces"})</span>` : ""}</td>
      <td class="c"><input class="plq" data-plq="${i}" value="${E(r.qty)}" inputmode="numeric" aria-label="Quantity ${E(r.tag)}"></td><td class="sub">${r.perPage.map((n, p) => `P${p + 1}: ${n}`).join(" · ")}</td>
      <td><span class="tl tl-${r.check ? "amber" : "green"}"><i></i>${r.check ? "Check" : "OK"}</span><div class="sub">${E(r.how)}${r.tagQty && r.visQty && r.tagQty !== r.visQty ? ` · tags ${r.tagQty} / symbols ${r.visQty}` : ""}${new Set(r.passes || []).size > 1 ? ` · <b>counts differ – confirm</b>` : r.passes ? " · all 3 counts agree" : ""}</div></td>
      <td><textarea rows="2" id="plc${i}" placeholder="Comment – e.g. also count the half circles, or quantity is 24">${E(r.comment || "")}</textarea><button class="btn small" data-plr="${i}">Re-count this type</button>${r.pts ? ` <button class="btn ghost small" data-plm="${i}">Show marks</button>` : ""}</td></tr>`).join("");
    $("plBody").querySelectorAll("[data-plr]").forEach(b => b.onclick = () => recount(+b.dataset.plr));
    $("plBody").querySelectorAll("[data-plm]").forEach(b => b.onclick = () => showMarks(+b.dataset.plm));
    $("plBody").querySelectorAll("[data-plq]").forEach(inp => inp.onchange = () => { const r = plan.rows[+inp.dataset.plq]; r.qty = Math.max(0, parseInt(inp.value) || 0); r.how = "set by estimator"; r.check = false; save(); renderResult(); saveToRegister(); });
  }
  function preview() {
    const p = $("plPreview"); if (!plan) return;
    p.hidden = false;
    p.innerHTML = `<div class="pvpage"><div class="pvlab">Preview – consolidated fixture list${plan.project ? " · " + E(plan.project) : ""}</div><table class="pvt" style="width:100%"><tr style="background:#002060;color:#fff;font-weight:700"><td>S.No</td><td>Type</td><td>Symbol</td><td>Description</td><td>Qty</td><td>Unit</td><td>How counted</td></tr>${plan.rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${E(r.tag)}</b></td><td>${E(r.symbol)}</td><td>${E(r.description)}</td><td><b>${r.qty}</b></td><td>${r.linear ? "Nos (pieces)" : "Nos"}</td><td>${E(r.how)}${r.check ? " – check" : ""}</td></tr>`).join("")}</table><div class="act" style="margin-top:12px"><button class="btn small" id="plXlsx2">Download Excel</button><button class="btn ghost small" id="plToBoq2">Send to BOQ analyzer →</button></div></div>`;
    $("plXlsx2").onclick = excel; $("plToBoq2").onclick = toBoq;
  }
  async function excel() {
    if (!plan) return;
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Fixture count", { views: [{ showGridLines: false, state: "frozen", ySplit: 4 }] });
    const F = o => ({ name: "Arial", size: 10, ...o }), thin = { style: "thin", color: { argb: "FF9AA3A0" } }, B = { top: thin, left: thin, bottom: thin, right: thin };
    ws.getCell("A1").value = "Plan fixture count" + (plan.project ? " – " + plan.project : ""); ws.getCell("A1").font = F({ bold: true, size: 14, color: { argb: "FF002060" } });
    ws.getCell("A2").value = `${plan.customer ? plan.customer + " · " : ""}${plan.files.join(", ")} · counted ${new Date(plan.at).toLocaleDateString("en-GB")} · time spent ${fmtT(plan.ms)}`; ws.getCell("A2").font = F({ italic: true, size: 9, color: { argb: "FF595959" } });
    const pl = plan.pageLabels.map((x, i) => "P" + (i + 1));
    const hdr = ["S.No", "Symbol", "Type", "Symbol look", "Description", "Qty", "Unit", "Linear length (m)", ...pl, "How counted", "Comment"];
    ws.addRow([]); const h = ws.addRow(hdr);
    h.eachCell(c => { c.font = F({ bold: true, color: { argb: "FFFFFFFF" } }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF002060" } }; c.border = B; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; });
    plan.rows.forEach((r, i) => { const row = ws.addRow([i + 1, "", r.tag, r.symbol, r.description, r.qty, r.linear ? "Nos (pieces)" : "Nos", r.linear && r.piece_m ? { formula: `F${ws.rowCount + 1}*${+r.piece_m}` } : "", ...r.perPage, r.how + (r.check ? " – check" : ""), r.comment || ""]);
      row.height = 48;
      row.eachCell({ includeEmpty: true }, (c, n) => { c.border = B; c.font = F({ bold: n === 6 }); c.alignment = { vertical: "middle", wrapText: true, horizontal: n === 4 || n === 5 || n >= hdr.length - 1 ? "left" : "center" }; if (r.check) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF4D6" } }; });
      if (r.thumb) { try { const id = wb.addImage({ base64: r.thumb, extension: "png" }); ws.addImage(id, { tl: { col: 1.15, row: row.number - 1 + 0.1 }, ext: { width: 56, height: 56 } }); } catch (e) {} } });
    const last = ws.rowCount; const tr = ws.addRow(["", "", "", "", "Total fittings", { formula: `SUM(F5:F${last})` }]); tr.getCell(5).font = F({ bold: true }); tr.getCell(6).font = F({ bold: true });
    [7, 11, 9, 26, 36, 9, 12, 12, ...pl.map(() => 8), 30, 30].forEach((w, i) => ws.getColumn(i + 1).width = w);
    ws.addRow([]); ws.addRow(["Plan sheets: " + plan.pageLabels.map((x, i) => `P${i + 1} = ${x}`).join(" · ")]).getCell(1).font = F({ size: 8, color: { argb: "FF7F7F7F" } });
    const nm = ((plan.project || "Plan") + "_Fixture_Count.xlsx").replace(/[^\w\-. ]+/g, "").replace(/\s+/g, "_");
    await downloads.save({ filename: nm, data: new Blob([await wb.xlsx.writeBuffer()]) });
  }
  function toBoq() {
    if (!plan || typeof addTextDoc !== "function") return;
    const txt = ["Item | Description | Qty | Unit", ...plan.rows.map(r => `${r.tag} | ${r.description}${r.symbol ? " (plan symbol: " + r.symbol + ")" : ""} | ${r.qty} | Nos`)].join("\n");
    addTextDoc(txt, "boq", `Plan count – ${plan.project || plan.files[0] || "plan"}`);
    if ($("project") && plan.project && !$("project").value) $("project").value = plan.project;
    if ($("customer") && plan.customer && !$("customer").value) $("customer").value = plan.customer;
    const a = document.querySelector('[data-view="proposal"]'); if (a) a.click();
    setTimeout(() => { const s = $("secUp"); if (s) s.scrollIntoView({ behavior: "smooth" }); }, 120);
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!$("v-plans")) return;
    const drop = $("plDrop"), inp = $("plInput");
    drop.onclick = () => inp.click(); inp.onchange = () => { addFiles([...inp.files]); inp.value = ""; };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); }; drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); };
    document.addEventListener("paste", e => { if ($("v-plans").hidden) return; const fs = [...(e.clipboardData || {}).items || []].filter(x => x.kind === "file").map(x => x.getAsFile()).filter(Boolean); if (fs.length) { e.preventDefault(); addFiles(fs.map((f, i) => new File([f], `Snip ${files.length + i + 1}.png`, { type: f.type || "image/png" }))); } });
    $("plRun").onclick = run;
    $("plXlsx").onclick = excel; if ($("plXlsx0")) $("plXlsx0").onclick = () => plan ? excel() : st("Count the fixtures first.", true);
    $("plToBoq").onclick = toBoq;
    try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); if (d && d.rows) { plan = d; $("plProject").value = d.project || ""; $("plCustomer").value = d.customer || ""; renderResult(); } } catch (e) {}
    renderFiles();
  });
})();

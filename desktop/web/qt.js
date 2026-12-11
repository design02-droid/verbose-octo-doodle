/* Step 5 – Quotation to client, in Hansagreen's own quotation formats (DATABOOK templates: Trading / Technology / KSA).
   Prices are never filled in by the platform: unit-price cells stay empty, totals are formulas. */
(function () {
  const $ = id => document.getElementById(id);
  const FMT = {
    trading: { file: "tpl/gen.xlsx", main: "Quotation", items: "Quote", brand: true, del: true, cur: "AED", vat: 0.05, label: "Hansa Green Trading LLC" },
    tech: { file: "tpl/tech.xlsx", main: "Sheet1", items: "Offer (2)", brand: false, del: false, cur: "AED", vat: 0.05, label: "Hansa Green Technology FZC" },
    ksa: { file: "tpl/ksa.xlsx", main: "Quotation", items: "Offer (2)", brand: true, del: false, cur: "SAR", vat: 0.15, label: "Hansa Green International (KSA)" } };
  // amount in words as an Excel formula, so it follows the prices once Sales fill them in ("AED Two Hundred … Only")
  function wordsFormula(ref, cur) {
    const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    const ch = (n, arr) => `CHOOSE(${n}+1,${arr.map(x => `"${x}"`).join(",")})`;
    const g = x => `TRIM(IF(INT((${x})/100)>0,${ch(`INT((${x})/100)`, ONES)}&" Hundred ","")&IF(MOD(${x},100)<20,${ch(`MOD(${x},100)`, ONES)},${ch(`INT(MOD(${x},100)/10)`, TENS)}&IF(MOD(${x},10)>0," "&${ch(`MOD(${x},10)`, ONES)},"")))`;
    const N = `ROUND(N(${ref}),0)`, M = `INT(${N}/1000000)`, K = `INT(MOD(${N},1000000)/1000)`, U = `MOD(${N},1000)`;
    return `IF(${N}<=0,"","${cur} "&TRIM(IF(${M}>0,${g(M)}&" Million ","")&IF(${K}>0,${g(K)}&" Thousand ","")&${g(U)})&" Only")`;
  }
  window.qtWords = wordsFormula;
  const val = id => ($(id) && $(id).value || "").trim();
  // copy client / project from the proposal; a field the user typed in himself is left alone
  function prefill() {
    [["qtClient", "customer"], ["qtProject", "project"]].forEach(([to, from]) => {
      const t = $(to), f = $(from); if (!t || !f) return;
      if (!t.value || t.dataset.auto === "1") { t.value = f.value || ""; t.dataset.auto = "1"; }
      if (!t.dataset.hook) { t.dataset.hook = 1; t.addEventListener("input", () => { t.dataset.auto = "0"; }); }
    });
  }
  window.qtPrefill = () => { prefill(); if (window.qtWarn) qtWarn(); };
  const R = () => (typeof result !== "undefined" ? result : null);
  // emergency kit lines of a line (from the house spec / a comment)
  const emLines = it => String(it.extra || "").split(" · ").map(x => x.trim()).filter(x => /emergency/i.test(x) && !/not available/i.test(x)).concat(it.emKit && !/emergency/i.test(it.extra || "") ? ["With 5W Tridonic Emergency Kit, 3 hrs Battery Backup"] : []);
  const items = () => (R() && R().items || []).filter(it => typeof isProduct === "function" ? isProduct(it) : it.model);
  async function build(opts = {}) {
    const f = FMT[(document.querySelector('input[name="qtFmt"]:checked') || {}).value || "trading"];
    const key = f.file.replace(/^tpl\/|\.xlsx$/g, ""); const buf = Uint8Array.from(atob(window.HGTPL[key]), c => c.charCodeAt(0)).buffer;
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const m = wb.getWorksheet(f.main), s = wb.getWorksheet(f.items);
    const client = val("qtClient"), proj = val("qtProject"), loc = val("qtLocation"), del = val("qtDelivery"), qno = val("qtNo"), by = val("qtBy"),
      cname = val("qtContact"), cmail = val("qtEmail"), cphone = val("qtPhone");
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const setDate = (ws, a) => { const c = ws.getCell(a); c.value = today; if (!c.numFmt || c.numFmt === "General") c.numFmt = "dd-mmm-yy"; };
    setDate(s, "C2");
    if (qno) s.getCell(f.main === "Sheet1" ? "H2" : "I2").value = qno;     // write the number itself (some viewers do not recalculate the link)
    if (f.main === "Sheet1") {         // Technology format
      setDate(m, "B4");
      m.getCell("B3").value = qno; if (by) m.getCell("B5").value = by;
      m.getCell("B7").value = "sales@hansagreen.com";
      m.getCell("I4").value = client + (loc ? ", " + loc : ""); m.getCell("I5").value = cname; m.getCell("I6").value = [cphone, cmail].filter(Boolean).join(" / ");
      m.getCell("A9").value = "Project Name : " + proj; m.getCell("A10").value = "Project Location: " + loc;
      if (del) m.getCell("A33").value = String(m.getCell("A33").value || "").replace(/as follows:.*$/i, "as follows: ") + del;
    } else {                            // Trading / KSA format
      setDate(m, "E1");
      m.getCell("E2").value = qno; m.getCell("E4").value = by || ""; m.getCell("E10").value = by || "";     // no default name (Manu, 26 Nov 2026)
      if (f.cur === "AED") m.getCell("E12").value = "sales@hansagreen.com";
      m.getCell("A7").value = client ? "M/S " + client.replace(/^M\/S\s*/i, "") : ""; m.getCell("A8").value = loc;
      m.getCell("B10").value = cname; m.getCell("B12").value = cmail; m.getCell("B13").value = cphone;
      m.getCell("A15").value = "Project :  " + proj;
      if (del) m.getCell("B39").value = ": " + del;
    }
    // item table, laid out like our own quotations (e.g. HGT-QOT-OCT-26-0078-R1): model in bold first line, product type + client ref,
    // picture centred in its cell, "AED 8,690" totals, and one Total row with the amount in words under the lines
    const nc = f.brand ? (f.del ? 10 : 9) : 8;
    for (const r of [...(s.model.merges || [])]) { try { s.unMergeCells(r); } catch (e) {} }
    ["A6:E7", "F6:H6", "F7:H7", "F8:H8", "A8:E8", "J6:J8", "E6:G6", "A6:D6"].forEach(r => { try { s.unMergeCells(r); } catch (e) {} });
    for (let r = 5; r <= 9; r++) for (let c = 1; c <= nc; c++) { const cell = s.getRow(r).getCell(c); cell.value = null; cell.style = {}; }
    const thin = { style: "thin", color: { argb: "FF000000" } }, B = { top: thin, left: thin, bottom: thin, right: thin };
    const BLUE = "FF0070C0", F = o => ({ name: "Calibri", size: 10, ...o });
    const col = f.brand ? { sn: 1, brand: 2, type: 3, desc: 4, img: 5, qty: 6, unit: 7, price: 8, total: 9, del: 10 } : { sn: 1, type: 2, desc: 3, img: 4, qty: 5, unit: 6, price: 7, total: 8 };
    if (((s.getColumn(col.img).width || 10) * 7 + 5) < 136) s.getColumn(col.img).width = 19;     // more room for the picture (26 Nov 2026)
    const L = n => String.fromCharCode(64 + n), cur = f.cur;
    const colPx = c => Math.round(((s.getColumn(c).width || 10) * 7) + 5);
    let rn = 5, sn = 0, main = 0; const cache = {}, rowImg = {}, sumRows = [];
    for (const it of (R().items || []).filter(HGlive)) {
      const prod = typeof isProduct === "function" ? isProduct(it) : !!it.model;
      const row = s.getRow(rn); sn++;
      // numbering follows the proposed product sheet: 1, 2, 3a, 3b (option / accessory rows) … – an option row is priced but not added to the total (Manu, 10 Dec 2026)
      if (!it.sub) main++;
      const letter = it.parentSn ? String(it.sn).slice(String(it.parentSn).length) : "";
      const label = main + letter, isOpt = it.sub === "option";
      if (!isOpt) sumRows.push(rn);
      const q = typeof qtyOf === "function" ? qtyOf(it).q : it.qty; const qn = parseFloat(String(q).replace(/,/g, ""));
      const nz = x => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const fx = (typeof fixtures !== "undefined" ? fixtures : []).find(x => nz(x.sn || x.type_ref) === nz(it.parentSn || it.sn));
      const ref = String((fx && fx.type_ref) || "").slice(0, 20);
      row.getCell(col.sn).value = label;
      if (f.brand) row.getCell(col.brand).value = prod ? "HANSA GREEN LED" : "";
      // not in our range: name what the client asked for (e.g. CEILING FAN, SWITCH, POOL LIGHT) – Manu, 26 Nov 2026
      const askedTxt = String((it.req && it.req.raw) || it.requirement || String(it.type_area || "").split("\n")[0] || "");
      const KN = [["ceiling fan", /ceiling\s*fan|\bfan\b/i], ["switch", /switch/i], ["socket", /socket|outlet/i], ["underwater light", /under\s*water|submersible/i], ["pool light", /pool/i], ["chandelier", /chandelier/i], ["exit sign", /exit\s*sign|exit light/i],
        ["fibre optic light", /fib(re|er)\s*optic/i], ["sensor", /sensor|detector/i], ["emergency light", /emergency/i], ["lighting control", /control\s*(panel|system)|dimmer|keypad|knx/i], ["pole", /\bpole\b/i], ["UV / special light", /\buv\b|germicid/i]];
      const asked = prod ? "" : ((KN.find(([, rx]) => rx.test(askedTxt)) || [])[0] || askedTxt.split(/[–\-,(:]/)[0].trim().split(/\s+/).slice(0, 5).join(" "));
      row.getCell(col.type).value = { richText: [{ text: (prod ? String(it.product_type || "") : (asked || "Not in range")).toUpperCase(), font: F({ bold: true }) }, { text: ref && !it.acc ? "\n\n" + ref : "", font: F({ bold: true }) }, ...(isOpt ? [{ text: "\n\nOPTION", font: F({ bold: true, color: { argb: "FFC00000" } }) }] : [])] };
      if (prod) {
        // quotation: no body finish and no CRI – the team adds them in Excel when needed (Manu, 27 Nov 2026)
        const spec = (typeof specLines === "function" ? specLines(it) : []).filter(ln => !/^(Body finish|CRI)\s*:/i.test(ln));
        const parts = [{ text: (typeof modelLabel === "function" ? modelLabel(it) : it.model) + "\n", font: F({ bold: true, color: it.adq ? { argb: BLUE } : undefined }) }];
        spec.forEach((ln, i) => { const w = /warranty/i.test(ln); parts.push({ text: ln + (i < spec.length - 1 ? "\n" : ""), font: F({ bold: w || /^IP Rating/i.test(ln), color: w && it.adq ? { argb: BLUE } : undefined }) }); });
        // emergency kit (e.g. "With 5W Tridonic Emergency Kit, 3 hrs Battery Backup") – as in our own quotations
        emLines(it).forEach(ln => parts.push({ text: "\n*" + ln, font: F({ bold: true, color: { argb: BLUE } }) }));
        if ((it.subs || []).length) parts.push({ text: "\n" + it.subs.join("\n"), font: F({ italic: true, color: { argb: BLUE } }) });
        if (it.model_no && $("qtModelNo") && $("qtModelNo").checked) parts.push({ text: `\nModel No: ${it.model_no}`, font: F({ size: 9, color: { argb: "FF595959" } }) });     // no model numbers in the client quotation unless asked (Lighting Design, 24 Nov 2026)
        row.getCell(col.desc).value = { richText: parts };
        row.getCell(col.qty).value = isNaN(qn) ? q : qn; row.getCell(col.unit).value = it.unit || "Nos.";
        row.getCell(col.total).value = { formula: `IF(${L(col.price)}${rn}="","",${L(col.qty)}${rn}*${L(col.price)}${rn})` };
        if (f.del) row.getCell(col.del).value = del;
      } else row.getCell(col.desc).value = { richText: [{ text: (asked ? asked.replace(/^\w/, s => s.toUpperCase()) + " – " : "") + "Not in our product range", font: F({ italic: true }) }] };
      for (let c = 1; c <= nc; c++) { const cell = row.getCell(c); cell.border = B; if (!cell.font || c !== col.desc) cell.font = cell.font || F(); cell.alignment = { vertical: "middle", horizontal: c === col.desc ? "left" : "center", wrapText: true }; }
      row.getCell(col.price).numFmt = "#,##0"; row.getCell(col.total).numFmt = `"${cur} "#,##0`;
      const lines = prod ? (typeof specLines === "function" ? specLines(it).filter(ln => !/^(Body finish|CRI)\s*:/i.test(ln)).length : 8) + 3 + (it.subs || []).length + emLines(it).length : 2;
      row.height = Math.max(prod ? 130 : 40, 13.5 * lines);
      const th = prod && typeof thumbFor === "function" ? thumbFor(it) : null;
      if (th) {
        const imgPx = 122, cw = colPx(col.img), rh = row.height * 96 / 72;
        rowImg[rn] = th; cache[th] ??= wb.addImage({ base64: "data:image/jpeg;base64," + th, extension: "jpeg" });
        s.addImage(cache[th], { tl: { col: col.img - 1 + Math.max(0, (cw - imgPx) / 2) / cw, row: rn - 1 + Math.max(0, (rh - imgPx) / 2) / rh }, ext: { width: imgPx, height: imgPx } });
      }
      rn++;
    }
    // Total block (two rows): note + amount in words on the left, "Total" and the value on the right
    const first = 5, last = rn - 1, T = L(col.total), left = col.img, a = rn, b = rn + 1;
    s.mergeCells(`A${a}:${L(left)}${a}`); s.mergeCells(`A${b}:${L(left)}${b}`); s.mergeCells(`${L(col.qty)}${a}:${L(col.price)}${b}`); s.mergeCells(`${T}${a}:${T}${b}`);
    const anyEm = (R().items || []).filter(HGlive).some(it => emLines(it).length);
    s.getCell(`A${a}`).value = anyEm ? "Note: Exit lights, dedicated emergency fittings and the lighting control system are excluded from our scope of supply." : "Note: Emergency lighting, exit lights, and the lighting control system are excluded from our scope of supply.";
    s.getCell(`A${a}`).font = F({ italic: true, color: { argb: BLUE } }); s.getCell(`A${a}`).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    s.getCell(`${L(col.qty)}${a}`).value = "Total"; s.getCell(`${L(col.qty)}${a}`).font = F({ bold: true, size: 12 }); s.getCell(`${L(col.qty)}${a}`).alignment = { horizontal: "center", vertical: "middle" };
    // option rows (1b …) are left out of the total
    const sumRef = (() => { const rs = []; let st = null, pv = null; for (const r of sumRows) { if (st === null) { st = r; pv = r; } else if (r === pv + 1) pv = r; else { rs.push(st === pv ? `${T}${st}` : `${T}${st}:${T}${pv}`); st = pv = r; } } if (st !== null) rs.push(st === pv ? `${T}${st}` : `${T}${st}:${T}${pv}`); return rs.join(",") || `${T}${first}:${T}${last}`; })();
    s.getCell(`${T}${a}`).value = { formula: `SUM(${sumRef})` }; s.getCell(`${T}${a}`).numFmt = `"${cur} "#,##0.00`;
    s.getCell(`${T}${a}`).font = F({ bold: true, size: 12 }); s.getCell(`${T}${a}`).alignment = { horizontal: "center", vertical: "middle" };
    s.getCell(`A${b}`).value = { formula: wordsFormula(`${T}${a}`, cur) }; s.getCell(`A${b}`).font = F({ bold: true, size: 12 }); s.getCell(`A${b}`).alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    s.getRow(a).height = 30; s.getRow(b).height = 30;
    for (const r of [a, b]) for (let c = 1; c <= (f.del ? nc - 1 : nc); c++) s.getRow(r).getCell(c).border = B;
    s.getRow(b + 2).getCell(1).value = "Unit prices to be filled in by Sales / Estimation before sending.";
    s.getRow(b + 2).getCell(1).font = F({ italic: true, size: 9, color: { argb: "FF7F7F7F" } });
    s.getRow(b + 2).getCell(1).alignment = { horizontal: "left", wrapText: false };
    wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
    const skipped = (R().items || []).length - sn;
    if (opts.preview) return { wb, m, s, f, rowImg, n: sn };
    return { buf: await wb.xlsx.writeBuffer(), f, n: sn, skipped };
  }
  window.qtBuild = build;
  // ---- preview: renders the two pages of the quotation (cover + items) from the very workbook that will be downloaded ----
  const escH = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function cellText(v, numFmt) {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }).replace(/ /g, "-");
    if (typeof v === "object") {
      if (v.richText) return v.richText.map(r => `<span style="${r.font && r.font.bold ? "font-weight:700;" : ""}${r.font && r.font.italic ? "font-style:italic;" : ""}${r.font && r.font.color && r.font.color.argb ? "color:#" + r.font.color.argb.slice(2) + ";" : ""}">${escH(r.text)}</span>`).join("");
      if (v.formula || v.sharedFormula) { const f = v.formula || ""; if (/CHOOSE/.test(f)) return '<span class="pvph">amount in words – fills in when prices are entered</span>'; if (/SUM\(/.test(f)) return '<span class="pvph">total – after pricing</span>'; if (/TODAY/.test(f)) return escH(cellText(new Date())); if (/Quotation!E2|Sheet1!B3/.test(f)) return ""; return v.result instanceof Date ? cellText(v.result) : v.result !== undefined ? escH(v.result) : ""; }
      if (v.text) return escH(v.text); if (v.hyperlink) return escH(v.text || v.hyperlink);
    }
    return escH(v);
  }
  function sheetHTML(ws, rowImg, maxRows, maxH = 260) {
    const lastR = Math.min(ws.actualRowCount ? ws.rowCount : 0, maxRows || 80); let lastC = 0;
    ws.eachRow({ includeEmpty: false }, (r, rn) => { if (rn <= lastR) r.eachCell({ includeEmpty: false }, (c, cn) => { if (cellText(c.value) !== "") lastC = Math.max(lastC, cn); }); });
    lastC = Math.max(lastC, 1);
    const pa = ws.pageSetup && ws.pageSetup.printArea; const pm = pa && String(pa).split(/[,;]/)[0].match(/:\$?([A-Z]+)\$?\d+$/);
    if (pm) { const L2 = pm[1].split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0); lastC = Math.min(lastC, L2); }     // only what prints (side notes are left out)
    for (let c = lastC; c > 1 && ws.getColumn(c).hidden; c--) lastC = c - 1;
    const merges = {}, hidden = new Set();
    for (const rg of Object.keys((ws._merges) || {})) { const m = ws._merges[rg].model || ws._merges[rg]; if (!m || !m.top) continue; merges[m.top + ":" + m.left] = m; for (let r = m.top; r <= m.bottom; r++) for (let c = m.left; c <= m.right; c++) if (r !== m.top || c !== m.left) hidden.add(r + ":" + c); }
    const widths = []; for (let c = 1; c <= lastC; c++) widths.push(Math.round(((ws.getColumn(c).width || 9) * 7) + 5));
    let h = `<table class="pvt" style="width:${widths.reduce((a, b) => a + b, 0)}px"><colgroup>${widths.map(w => `<col style="width:${w}px">`).join("")}</colgroup>`;
    for (let r = 1; r <= lastR; r++) {
      const row = ws.getRow(r); let tds = "", any = false;
      for (let c = 1; c <= lastC; c++) {
        if (hidden.has(r + ":" + c)) continue;
        const cell = row.getCell(c), m = merges[r + ":" + c], st = [];
        const fl = cell.fill && cell.fill.fgColor && cell.fill.fgColor.argb; if (cell.fill && cell.fill.type === "pattern" && fl && fl !== "FFFFFFFF") { const hx = fl.slice(2), lum = (parseInt(hx.slice(0, 2), 16) * 299 + parseInt(hx.slice(2, 4), 16) * 587 + parseInt(hx.slice(4, 6), 16) * 114) / 1000; st.push("background:#" + hx + (lum < 140 ? ";color:#fff" : ";color:#111")); }
        if (cell.font) { if (cell.font.bold) st.push("font-weight:700"); if (cell.font.italic) st.push("font-style:italic"); if (cell.font.color && cell.font.color.argb && !fl) st.push("color:#" + cell.font.color.argb.slice(2)); }
        const al = cell.alignment || {}; if (al.horizontal) st.push("text-align:" + (al.horizontal === "centerContinuous" ? "center" : al.horizontal)); st.push("vertical-align:" + (al.vertical === "top" ? "top" : al.vertical === "bottom" ? "bottom" : "middle"));
        if (cell.border && (cell.border.top || cell.border.left)) st.push("border:1px solid #9aa3a0");
        if (!al.wrapText && !m) st.push("white-space:nowrap;overflow:visible");     // like Excel: unwrapped text runs over empty cells
        let txt = cellText(cell.value); if (txt) any = true;
        if (rowImg && rowImg[r] && cell.value === null && c === (Object.values(rowImg).length ? null : null)) {}
        tds += `<td${m ? ` colspan="${m.right - m.left + 1}" rowspan="${m.bottom - m.top + 1}"` : ""} style="${st.join(";")}">${txt.replace(/\n/g, "<br>")}</td>`;
      }
      const ht = row.height ? Math.min(row.height * 1.33, any ? maxH : 18) : 0;     // empty template rows (logo space) kept short
      tds = tds; h += `<tr${ht ? ` style="height:${Math.round(ht)}px"` : ""} data-r="${r}">${tds}</tr>`;
      if (!any && r > 60) break;
    }
    return h + "</table>";
  }
  async function preview() {
    const st = $("qtStatus"), box = $("qtPreview");
    if (!R()) { st.textContent = "Run a BOQ first."; return; }
    st.className = "status"; st.textContent = "Building the preview…";
    try {
      const { m, s, f, rowImg, n } = await build({ preview: true });
      const imgCol = f.brand ? 5 : 4;
      let p2 = sheetHTML(s, null, 6 + n + 6);
      box.innerHTML = `<div class="pvhead"><b>Preview – ${escH(f.label)}</b><span>exactly what the Excel will contain · prices stay empty</span><button class="btn ghost small" id="qtPvClose">Close preview</button></div>
        <div class="pvpage"><div class="pvlab">Page 1 – Quotation (cover)</div><div class="pvscroll">${sheetHTML(m, null, 90, 46)}</div></div>
        <div class="pvpage"><div class="pvlab">Page 2 – Items (${n} line${n === 1 ? "" : "s"})</div><div class="pvscroll" id="qtPv2">${p2}</div></div>`;
      // pictures, centred in the Image column
      box.querySelectorAll("#qtPv2 tr[data-r]").forEach(tr => { const r = +tr.dataset.r, th = rowImg[r]; if (!th) return;
        let c = 0; for (const td of tr.children) { c += +(td.getAttribute("colspan") || 1); if (c === imgCol) { td.style.textAlign = "center"; td.innerHTML = `<img src="data:image/jpeg;base64,${th}" alt="" style="width:86px;height:86px;object-fit:contain">`; break; } } });
      $("qtPvClose").onclick = () => { box.hidden = true; };
      box.hidden = false; box.scrollIntoView({ behavior: "smooth", block: "start" });
      st.textContent = "Preview ready – check page 1 and page 2, then download.";
    } catch (e) { st.textContent = "Could not build the preview: " + (e.message || e); st.className = "status err"; }
  }
  window.qtPreviewFn = preview;
  // warnings before the quotation goes out (Lighting Design, 24 Nov 2026): lines still to confirm, and products never quoted before
  function warnings() {
    const its = items(), sel = it => (it.cands || []).find(c => c.id === it.sel) || null;
    const tc = its.filter(it => it.status && it.status !== "Complied").map(it => "line " + it.sn);
    const nq = its.filter(it => { const c = sel(it); return c && !c.qh; }).map(it => it.model);
    const w = [];
    if (tc.length) w.push(`${tc.length} line(s) are still To Confirm / Deviation: ${tc.slice(0, 8).join(", ")}${tc.length > 8 ? "…" : ""}.`);
    if (nq.length) w.push(`${nq.length} line(s) propose a product we have never quoted before: ${[...new Set(nq)].slice(0, 8).join(", ")}.`);
    return w;
  }
  function showWarn() { const el = $("qtWarn"); if (!el) return; const w = R() ? warnings() : []; el.hidden = !w.length; el.innerHTML = w.length ? "⚠ Check before sending:<br>" + w.map(x => x.replace(/[<>&]/g, "")).join("<br>") : ""; }
  window.qtWarn = showWarn;
  document.addEventListener("DOMContentLoaded", () => {
    // keep the warning box current whenever the sheet re-renders (re-run line, re-run all, edits)
    if (typeof window.render === "function" && !window.render.__qt) { const r0 = window.render; window.render = function () { const out = r0.apply(this, arguments); try { showWarn(); } catch (e) {} return out; }; window.render.__qt = 1; }
    const b = $("qtDownload"); if (!b) return;
    if ($("qtPreviewBtn")) $("qtPreviewBtn").onclick = preview;
    b.onclick = async () => {
      const st = $("qtStatus"); if (!R()) { st.textContent = "Run a BOQ first."; return; }
      if (!val("qtClient") || !val("qtProject")) { st.textContent = "Enter at least the client name and project name."; st.className = "status err"; return; }
      showWarn(); b.disabled = true; st.className = "status"; st.textContent = "Building the quotation…";
      try {
        const { buf, f, n, skipped } = await build();
        const nm = (`${val("qtProject")}_Hansagreen_Quotation_${(document.querySelector('input[name="qtFmt"]:checked') || {}).value || "trading"}`).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") + ".xlsx";
        await downloads.save({ filename: nm, data: new Blob([buf]) });
        st.textContent = `Quotation saved – ${n} line(s) in the ${f.label} format.` + (skipped > 0 ? ` ${skipped} line(s) with no Hansagreen product were left out.` : "") + " Fill in the unit prices before sending.";
      } catch (e) { st.textContent = "Could not build the quotation: " + (e.message || e); st.className = "status err"; }
      b.disabled = false;
    };
  });
})();

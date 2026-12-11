/* Colleague quote sheet: client BOQ order, specified vs proposed, traffic light, one action per line,
   spec sheet per product. Loaded after app.js (uses its globals: result, fixtures, exitInfo, removedItems,
   datasheets, DATA, isExample, projectNo, downloads, findCat, isProduct, qtyOf, render, esc, norm). */
(() => {
  const $ = id => document.getElementById(id);
  let filter = "all";

  /* Approved product lists published on hansagreen.com (product categories "ADQCC Approved Products"
     and "DarkSky Approved Products", checked 20 Nov 2026). Model names as in the DATABOOK. */
  const CERT_SRC = "hansagreen.com approved product lists (20 Nov 2026)";
  const CERTS = {
    // ADQCC certified list QAD-2026.0004 / .00038 / .00110 / .000340 / .000359 + ADQCC brochure 2026 UAE R4 (Lighting Design, 25 Nov 2026)
    ADQCC: ["PACIFIC LX", "PELICAN D", "FALCON G", "FALCON S", "FALCON DC", "SPLASH ROUND", "SPLASH RD", "SPLASH L 500", "SPLASH L 1000", "SOLACE SOLID", "CELESTIUM F", "CIVIC F",
      "BOLLAX ST", "BOLLAX CT", "BOLLAX MR", "BOLLAX L", "BOLLAX Z", "BOLLAX GB", "BOLLAX CB", "BOLLAX LB", "BOLLAX CON", "BOLLAX CON B", "CORVUS PRO", "PICASSO SLICK",
      "ARC 7", "ARC DOME", "ARC NEXA", "ARC 7 DC", "ARC DOME DC", "ARC NEXA DC", "TUNNEL PRO", "LUMIBROOK SLIM", "LUMIBROOK CON"],
    DarkSky: ["FALCON G", "FALCON DC", "BOLLAX L", "BOLLAX MR", "CORVUS PRO", "ARC NEXA", "ARC DOME", "ARC 7", "ARC NEXA DC", "ARC DOME DC", "ARC 7 DC",
      "PELICAN D", "BOLLAX CON", "BOLLAX ST", "BOLLAX CT", "BOLLAX Z", "BOLLAX CON B", "BOLLAX GB", "BOLLAX LB"]
  };
  const certsOf = model => Object.keys(CERTS).filter(k => CERTS[k].includes(String(model || "").toUpperCase().trim()) || (k === "ADQCC" && typeof adqMap === "function" && String(model || "").toUpperCase().trim() in adqMap()));
  const OUTDOOR = /street|flood|bollard|pole|post|solar|in-?ground|boundary|facade|tunnel|projector|column|garden|landscape|high ?mast|area/i;
  const isOutdoor = it => OUTDOOR.test((findCat(it)?.t || "") + " " + (it.product_type || ""));
  // outdoor line: outdoor product type, or the client's line / area says outside (LUMIBROOK, SOLACE SOLID … can be either)
  const OUT_RX = /(?:^|[^a-z])(?:ext|ex)\.\s|\b(outdoor|external|exterior|outside|fa[cç]ade|landscape|garden|street|road|parking|car ?park|boundary|perimeter|pool|podium|plaza|pathway|walkway|bollard|flood|pole|in-?ground|uplight|site lighting|roof ?top|terrace|balcony|canopy|gate)\b/i;
  const lineOutdoor = (it, sp) => { sp = sp || {}; return isOutdoor(it) || OUT_RX.test(`${sp.text || ""} ${sp.area || ""} ${it.requirement || ""} ${it.type_area || ""}`); };
  window.HGlineOutdoor = (it) => lineOutdoor(it, null);
  const RX = { ADQCC: /\bADQCC\b|\bQCC\b|abu dhabi quality/i, DarkSky: /dark[\s-]?sky|\bIDA\b/i };
  // project-level requirement: auto-detected from the tender text, can be changed by the user
  function certReq() {
    if (!result) return {};
    if (!result.certReq) {
      const txt = [(typeof docs !== "undefined" ? docs : []).map(d => d.text || "").join(" "), JSON.stringify((typeof digest !== "undefined" && digest.general) || [])].join(" ").slice(0, 2e6);
      const m = window.HGmode ? HGmode() : null;
      result.certReq = m && (m.std || m.adq) ? { ADQCC: m.adq, STD: m.std, DarkSky: RX.DarkSky.test(txt), auto: false } : { ADQCC: RX.ADQCC.test(txt), STD: !RX.ADQCC.test(txt), DarkSky: RX.DarkSky.test(txt), auto: true };
    }
    return result.certReq;
  }
  function certNeed(it, sp) {
    const pr = certReq(), need = [];
    Object.keys(CERTS).forEach(k => {
      const line = RX[k].test(`${sp.ref} ${sp.text}`);
      if (line || (pr[k] && lineOutdoor(it, sp))) need.push(k);     // ADQCC and DarkSky are for outdoor lights only (Lighting Design, 24 Nov 2026)
    });
    return need;
  }
  function certAlt(it, k) {
    const t = findCat(it)?.t; const fams = CERTS[k].filter(m => DATA.catalogue.some(c => c.m.toUpperCase() === m && (!t || c.t === t)));
    return fams.map(m => DATA.catalogue.find(c => c.m.toUpperCase() === m).m);
  }
  const webOf = it => { const c = findCat(it); return c && window.HG_WEB ? HG_WEB[c.c] || "" : ""; };
  /* ADQCC tender (Lighting Design, 24 Nov 2026): products on our ADQCC list – the hansagreen.com list plus the families
     we have quoted as ADQCC approved with 10 years – get "- ADQCC APPROVED", a 10-year warranty, Inventronics driver and
     the LED chip we used for that family in past ADQCC quotations. Unticking ADQCC puts the normal values back. */
  let ADQ0 = null; const adqMap = () => ADQ0 && ADQ0._q === !!window.HG_QUOTES ? ADQ0 : (ADQ0 = Object.assign((() => {
    const fam = {}, Q = window.HG_QUOTES; const key = s => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
    for (const l of (Q && Q.lines) || []) { if (!l.adq || !/10/.test(l.war || "")) continue; const k = key(l.cat || l.m); if (!k) continue;
      const f = fam[k] = fam[k] || { n: 0, chip: {} }; f.n++; if (l.src) { const k0 = l.src.trim().toLowerCase(), cc = { cree: "Cree", lumiled: "Lumileds", lumileds: "Lumileds", luxeon: "Lumileds Luxeon", citizen: "Citizen", bridgelux: "Bridgelux", osram: "Osram", nichia: "Nichia", samsung: "Samsung" }[k0] || l.src.trim(); f.chip[cc] = (f.chip[cc] || 0) + 1; } }
    // only products on the certified list / brochure; LED chip from the certified list, else from our past ADQCC quotations
    const CHIP = { "PACIFIC LX": "Lumileds Luxeon 5050", "PELICAN D": "Lumileds Luxeon 5050", "FALCON G": "Lumileds Luxeon 5050", "FALCON S": "Lumileds Luxeon 5050", "SPLASH ROUND": "Cree", "CIVIC F": "Cree",
      "CORVUS PRO": "Citizen", "PICASSO SLICK": "Cree", "ARC 7": "Cree", "ARC DOME": "Cree", "ARC NEXA": "Cree", "TUNNEL PRO": "Cree" };
    const out = {}; for (const m of CERTS.ADQCC) { const f = fam[m]; out[m] = CHIP[m] || (f ? Object.entries(f.chip).sort((a, b) => b[1] - a[1])[0]?.[0] || "" : ""); }
    return out;
  })(), { _q: !!window.HG_QUOTES }));
  // certified wattages per family – ADQCC approved product list (QAD certificates, Nov 2026); families only in the brochure have no wattage list
  const ADQ_W = {"PACIFIC LX": [50, 70, 100, 150, 200, 250, 500, 750, 1000, 1250, 1500], "PELICAN D": [40, 60, 80, 100, 120, 150], "FALCON G": [40, 60, 80, 100, 120, 150, 180, 200, 240], "FALCON S": [40, 60, 80, 100, 120, 150, 180, 200, 240], "SPLASH ROUND": [3, 9, 20, 40], "SOLACE SOLID": [15, 36, 100, 150], "CELESTIUM F": [15, 36, 100, 150], "CIVIC F": [50, 100, 150, 200, 250, 1250, 1500], "BOLLAX ST": [20], "BOLLAX CT": [20], "BOLLAX MR": [20], "BOLLAX L": [20], "BOLLAX Z": [20], "BOLLAX GB": [20, 75, 150], "BOLLAX CB": [20, 75, 150], "BOLLAX LB": [20, 75, 150], "CORVUS PRO": [15, 35, 45, 60], "PICASSO SLICK": [12, 18, 40, 72], "ARC DOME": [80], "ARC NEXA": [80], "ARC 7": [80], "TUNNEL PRO": [100, 200, 300], "ARC DOME DC": [20, 40, 80], "ARC NEXA DC": [20, 40, 80], "ARC 7 DC": [20, 40, 80]};
  const wOf = it => Math.round(parseFloat(String(it.power || it.w || "").replace(/[^\d.]/g, "")) || 0);
  // brochure 2026 UAE R4 gives each body as "Up to X W": any wattage up to the family's largest certified body is ADQCC (Manu, 25 Nov 2026)
  const ADQ_BRO = { "LUMIBROOK SLIM": 40, "LUMIBROOK CON": 40, "BOLLAX CON": 20, "BOLLAX CON B": 75, "SPLASH L 500": 10, "SPLASH L 1000": 40, "SPLASH RD": 40, "FALCON DC": 240, "CELESTIUM F": 150, "BOLLAX QB": 75 };
  const adqMax = m => { const k = String(m || "").toUpperCase(), L = ADQ_W[k]; return Math.max(L ? Math.max(...L) : 0, ADQ_BRO[k] || 0) || null; };
  function adqWattOk(it) { const mx = adqMax(it.model); return !mx || wOf(it) <= mx; }
  window.HGadqWatts = m => ADQ_W[String(m || "").toUpperCase()] || null;
  function adqSync(it) {
    if (it.acc) { it.adq = false; it.adqNot = false; return; }
    const mode = !!(result && result.certReq && result.certReq.ADQCC), ADQ = adqMap();
    const fam = !!it.model && (String(it.model).toUpperCase() in ADQ), out = lineOutdoor(it, null);
    const on = mode && fam && adqWattOk(it);     // a product on the ADQCC list (all outdoor fittings) within its certified "up to" wattage is ADQCC approved, whatever the line text says
    // ADQCC tender: every other product line says "ADQCC not approved" and keeps 5 years (Manu, 25 Nov 2026)
    const std = !!(result && result.certReq && (result.certReq.STD ?? !result.certReq.ADQCC));
    const not = mode && !std && !on && hasCode(it);     // ADQCC only: say "not approved"; Standard + ADQCC: other lines stay plain standard
    if (not) { if (!it.adqNot) it._preNot = { warranty: it.warranty }; it.adqNot = true; it.warranty = "5 Years Warranty";
      it.adqWhy = !fam ? (out ? "this product is not on the ADQCC list" : "indoor product – not on the ADQCC list") : `${it.model} is ADQCC certified up to ${adqMax(it.model)}W – ${wOf(it)}W is above that`; }
    else if (it.adqNot) { Object.assign(it, it._preNot || {}); delete it._preNot; delete it.adqWhy; it.adqNot = false; }
    if (on) {     // re-applied every time: a re-run rebuilds the line with the normal values
      if (!it.adq || it.warranty !== "10 Years Warranty") it._preAdq = { warranty: it.warranty, driver: it.driver, chip: it.chip };
      it.adq = true; it.warranty = "10 Years Warranty"; it.driver = "Inventronics"; if (ADQ[String(it.model).toUpperCase()]) it.chip = ADQ[String(it.model).toUpperCase()];
    }
    else if (!on && it.adq) { Object.assign(it, it._preAdq || {}); delete it._preAdq; it.adq = false; }
  }
  window.adqSyncAll = () => { if (result) (result.items || []).forEach(adqSync); };
  // product page link and what the DATABOOK / website does not give for this product (Lighting Design, 24 Nov 2026)
  const pageOf = it => (DATA.links || {})[it.model] || (DATA.links || {})[String(it.model || "").replace(/\s+\d.*$/, "")] || "";
  function gapsOf(it) {
    if (!hasCode(it) || it.acc) return [];     // accessory rows (track, joiner, profile, driver) are not DATABOOK luminaires
    const c = findCat(it), g = [];
    if (!c) return ["product not found in the DATABOOK"];
    if (!c.e) g.push("efficacy (lm/W)");
    if (!c.sz) g.push("size");
    if (/TBC/i.test(c.c || "") || /TBC/i.test(it.model_no || "")) g.push("model code");
    if (!pageOf(it)) g.push("product page on hansagreen.com");
    return g;
  }
  window.HGpageOf = pageOf;
  const certBadges = model => certsOf(model).map(k => `<span class="cert cert-${k}" title="${CERT_SRC}">${k === "DarkSky" ? "DarkSky" : "ADQCC"}</span>`).join("");

  /* ---------- classification ---------- */
  const hasCode = it => it.model_no && it.model_no !== "—" && isProduct(it) && !/not recognised/i.test(it.model || "");
  function certGap(it) { if (!hasCode(it)) return []; const have = certsOf(it.model); return certNeed(it, specified(it)).filter(k => !have.includes(k)); }
  function light(it) {
    if (it.sub && !it.model) return "amber";
    if (it.acc) return "green";
    if (!hasCode(it)) return "red";
    return it.status === "Complied" && !certGap(it).length && !(result && flagsOf(it).length) ? "green" : "amber";
  }
  const LBL = { green: "Complied", amber: "Check first", red: "Not in range" };
  const lc = s => String(s || "").replace(/^(.)/, c => c.toLowerCase()).replace(/^(cRI|uGR|iK|iP)/, m => m.toUpperCase());
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];

  const selOf = it => (it.cands || []).find(c => c.id === it.sel) || null;
  // another colleague chose a different product for the same kind of line → tell this person who proposed what (Lighting Design, 24 Nov 2026)
  const NAMES = {};
  async function loadNames(ids) { try { const u = await window.claude?.use("user"); if (!u || !u.profiles) return; const ps = await u.profiles(ids); let ch = 0; for (const id of ids) { const n = ps?.[id]?.name || ""; if (n && NAMES[id] !== n) { NAMES[id] = n; ch++; } } if (ch) render(); } catch (e) {} }
  function otherPick(it) {
    const c = selOf(it); if (!c || !it.req || typeof history === "undefined" || !Array.isArray(history)) return "";
    const k = HGMatch.histKey(it.req), me = typeof uid !== "undefined" ? uid : "";
    const hs = history.filter(h => h.key === k && h.by && h.by !== me && /select|corrected/.test(h.decision || "") && h.model && N0(h.model) !== N0(c.model)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (!hs.length) return "";
    const h = hs[0]; if (!(h.by in NAMES)) { NAMES[h.by] = ""; loadNames([h.by]); }
    return `<div class="qhist warn">${esc(NAMES[h.by] || "A colleague")} proposed ${esc(h.model)}${h.code ? " (" + esc(h.code) + ")" : ""} for this kind of line${h.project ? " in " + esc(h.project) : ""}${h.at ? " on " + esc(String(h.at).slice(0, 10)) : ""}. The platform kept the one that matches the specification better – check which is right.</div>`;
  }
  const N0 = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  function famQuoted(m) { const k = String(m || "").toUpperCase().replace(/\s+/g, " ").trim(), Q = window.HG_QUOTES; if (!k || !Q) return null; let n = 0; const qs = new Set();
    for (const l of Q.lines || []) { if (String(l.cat || l.m || "").toUpperCase().replace(/\s+/g, " ").trim() === k) { n++; qs.add(l.q || l.quote || n); } } return n ? { n, quotes: qs.size } : null; }
  function qhLine(it) { return ""; }     // past quotations are not shown when proposing (26 Nov 2026)
  function qhLine0(it) { return qhLine0(it) + otherPick(it); }
  function qhLine0(it) {
    const c = selOf(it); if (!c || !hasCode(it)) return "";
    const src = c.src === "quote" ? `<div class="qhist warn">Not in DATABOOK – specs from past quotations, model code TBC</div>` : c.src === "web" ? `<div class="qhist warn">Not in DATABOOK – website product, confirm model code / datasheet</div>` : "";
    const h = c.qh; if (!h) { const fq = famQuoted(it.model); return src + (fq ? `<div class="qhist" title="From Hansagreen's sent quotations">${esc(it.model)} quoted before ×${fq.n} in ${fq.quotes} quotation${fq.quotes > 1 ? "s" : ""} (other wattages)</div>` : it.adq ? "" : `<div class="qhist warn">${esc(it.model)} not found in past quotations – check before sending.</div>`); }
    const e = h.ex; return src + `<div class="qhist" title="From Hansagreen's sent quotations">Quoted before ×${h.n} in ${h.quotes} quotation${h.quotes > 1 ? "s" : ""} · e.g. ${esc(e.q)}${e.r ? " " + esc(e.r) : ""}${e.w ? " – " + esc(e.w) : ""}${e.ip ? " " + esc(e.ip) : ""}</div>`;
  }
  function accNote(it) { const c = selOf(it); return c && c.qh && c.qh.acc && c.qh.acc.length ? `Usually quoted with: ${c.qh.acc.join(", ").toLowerCase()} – add as sub-items.` : ""; }
  function action(it) {
    if (it.acc || (it.sub && !it.model)) return "";
    const req = it.req || { missing: [], conflicts: [] }, missing = req.missing || [], conflicts = req.conflicts || [];
    const L = light(it);
    if (L === "red") {
      if (/separate|dedicated emergency/i.test(it.remarks || "")) return "Dedicated emergency fitting – not in Hansagreen range; mark as by others.";
      const need = missing.length ? ` (needs ${list(missing)})` : "";
      if (/not recognised/i.test(it.model || "")) return `No matching Hansagreen product${need} – check the description, otherwise mark as by others.`;
      return `Not in Hansagreen range${need} – mark as by others or decline.`;
    }
    const sel = (it.cands || []).find(c => c.id === it.sel) || {};
    const U = sel.perM ? "W/m" : "W";
    let up = sel.raised && sel.w > sel.raised.from ? `Wattage raised from ${sel.raised.from}${U} to ${sel.w}${U} to achieve the specified ${Math.round(sel.raised.lm).toLocaleString("en-GB")} lm${sel.perM ? "/m" : ""}${sel.raised.bodyUp ? `, next body size (${sel.raised.bodyTo})` : ""} – inform the client.` : "";
    const cutNote = it.req && it.req.dims && it.req.dims.L && HGMatch.isCuttable(it.model) && hasCode(it) ? `Cut length L${HGMatch.cutLen(it.req.dims.L)} mm (specified ${it.req.dims.L} mm, Cameo cuts in 100 mm steps).` : "";
    if (cutNote) up = (up ? up + " " : "") + cutNote;
    const an = accNote(it); if (an) up = (up ? up + " " : "") + an;
    if (L === "green") return up;
    const parts = [];
    certGap(it).forEach(k => { const alt = certAlt(it, k); parts.push(`tender asks for ${k === "ADQCC" ? "ADQCC approval" : "DarkSky approval"} – ${it.model} is not on Hansagreen's ${k} list${alt.length ? `; approved options of this type: ${alt.slice(0, 3).join(", ")}` : ""}`); });
    const rows = it.rows || [];
    if (!rows.length) return parts.length ? cap(parts.join("; ")) + "." + (it.remarks ? " " + it.remarks : "") : (it.remarks || "Check the remarks before quoting.");
    const dev = rows.filter(r => r.result === "Deviation");
    if (dev.length) parts.push(`${list(dev.map(r => `${lc(r.param)}: offered ${r.off} vs ${r.req} specified`))} – offer as alternative or confirm with client`);
    const tbc = rows.filter(r => r.result === "To Confirm");
    const em = tbc.filter(r => /emergency|maintained|self-test|battery|EM /i.test(r.param));
    const ds = tbc.filter(r => /^(CRI|UGR|IK|Beam)/i.test(r.param));
    const oth = tbc.filter(r => !em.includes(r) && !ds.includes(r));
    const dsName = p => /^beam/i.test(p) ? "beam angle" : p.split(" ")[0];
    if (ds.length) parts.push(`confirm ${list(ds.map(r => dsName(r.param)))} with the factory`);
    const emType = String((it.req && it.req.emergency && it.req.emergency.type) || "").toLowerCase();
    const mode = /non-?maintained/.test(emType) ? "non-maintained" : /maintained/.test(emType) ? "maintained" : "";
    if (em.length) parts.push(`confirm emergency kit compatibility${mode && em.some(r => /maintained/i.test(r.param)) ? ` (${mode}, ${it.req.emergency.duration_h || 3} h)` : ""} with the factory`);
    if (oth.length) parts.push(`confirm ${list(oth.map(r => lc(r.param)))}`);
    if (missing.length) parts.push(`ask client for ${list(missing)}`);
    if (conflicts.length) parts.push(`tender conflict: ${conflicts.join("; ")}`);
    return (parts.length ? cap(parts.join("; ")) + "." : (it.remarks || "Check before quoting.")) + (up ? " " + up : "");
  }

  const fixOf = it => (typeof fixtures !== "undefined" ? fixtures : []).find(f => norm(f.sn || f.type_ref) === norm(it.parentSn || it.sn));
  function refOf(it) {
    const fx = fixOf(it);
    const refs = fx && fx.refs && fx.refs.length ? fx.refs.map(r => r.sn).filter(Boolean) : [];
    return it.parentSn ? String(it.sn) : refs.length > 1 ? refs.join(", ") : (refs[0] || it.sn);
  }
  function specified(it) {
    const fx = fixOf(it);
    if (fx) return { ref: fx.type_ref || "", text: fx.description || it.requirement || "", area: fx.area || "", img: fx.img || "", key: fx.key_spec || "" };
    const ta = String(it.type_area || "").split("\n");
    return { ref: ta[0] || "", text: it.requirement || "", area: ta.slice(1).join(" ") };
  }
  const lmTxt = it => it.req && it.req.lumen && it.req.lumen.v && !it.req.per_metre ? `${Math.round(it.req.lumen.v).toLocaleString("en-GB")} lm ±10%` : it._lum ? `${it._lum[0].toLocaleString("en-GB")}–${it._lum[1].toLocaleString("en-GB")} ${it._lumU || "lm"}` : "";
  const keySpec = it => [it.power, lmTxt(it), it.ip, it.cct && !/TBC/.test(it.cct) ? it.cct : "", it.cri || "", it.beam || "", it.finish && it.finish !== "TBC" ? it.finish + " body" : ""].filter(Boolean).join(" · ");
  const drvSpec = it => [it.driver ? "Driver: " + it.driver : "", it.warranty || "", (it.subs || []).length ? "Sub-items: " + it.subs.join("; ") : ""].filter(Boolean).join(" · ");
  const dsFor = it => (typeof datasheets !== "undefined" ? datasheets : []).find(d => (d.models || []).some(m => norm(m) === norm(it.model)));

  /* ---------- mismatch flags, colleague issues, re-run ---------- */
  function flagsOf(it) {
    if (it.sub) return [];     // option / accessory rows are the team's own choice – no audit warnings
    const fl = typeof auditOf === "function" ? auditOf(it).slice() : [];
    if (hasCode(it)) {
      const cat = findCat(it);
      if (cat && norm(cat.m) !== norm(it.model)) fl.push({ cat: "image", text: `Image and model code belong to ${cat.m}, not ${it.model}.` });
      else if (cat && it.product_type && norm(cat.t) !== norm(it.product_type)) fl.push({ cat: "image", text: `Image is a ${cat.t.toLowerCase()}, proposed product is a ${String(it.product_type).toLowerCase()}.` });
    }
    return fl;
  }
  const openIssues = it => (it.issues || []).filter(x => x.status !== "fixed");
  const newId = () => "m-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  async function logIssue(it, o) {
    const sp = specified(it);
    const rec = { project: $("project").value || result?.project || "", projectNo: projectNo || null, sn: String(it.sn), ref: sp.ref || "", line: String(sp.text || "").slice(0, 300),
      proposed: String(it.model_no || "").includes(it.model || "§") ? String(it.model_no) : `${it.model || ""} ${it.model_no || ""}`.trim(), cat: o.cat || HGMatch.issueCat(o.text), text: o.text, auto: !!o.auto, by: uid || "", at: new Date().toISOString(), status: o.status || "open", fix: o.fix || null };
    const id = o.id || (o.auto ? `a-${projectNo || "x"}-${norm(it.sn)}-${rec.cat}` : newId());
    if (db) { try { await db.doc("issues/" + id).set(rec); } catch (e) {} }
    return { id, ...rec };
  }
  let busy = false;
  /* progress ring: fills clockwise while lines re-run, turns into a green tick when finished (Lighting Design, 24 Nov 2026) */
  let progT = null;
  function prog(done, total, label) {
    if (window.HGrun) return HGrun.step(done, total, label);     // one run ring for every run (25 Nov)
    const el = $("qProg"); if (!el) return; clearTimeout(progT);
    const p = total ? Math.min(1, done / total) : 0, C = 2 * Math.PI * 18;
    el.hidden = false; el.className = "qprog run";
    el.innerHTML = `<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="trk"/><circle cx="22" cy="22" r="18" class="bar" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - p)}"/></svg>
      <div><b>${label}</b><span>${done} of ${total} · ${Math.round(p * 100)}%</span></div>`;
  }
  function progDone(msg) {
    if (window.HGrun) return HGrun.done(msg, true);
    const el = $("qProg"); if (!el) return; clearTimeout(progT);
    el.hidden = false; el.className = "qprog fin";
    el.innerHTML = `<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="bar" style="stroke-dasharray:113.1;stroke-dashoffset:0"/><path d="M14 22.5l5.5 5.5L30.5 17" class="tick"/></svg>
      <div><b>Finished</b><span>${msg} · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></div>`;
    progT = setTimeout(() => { el.hidden = true; }, 20000);
  }
  if (!window.HGrun) { window.HGprog = prog; window.HGprogDone = progDone; }
  async function fixLine(idx, note, manual) {
    const it = result.items[idx]; const before = flagsOf(it);
    const res = await rerunLine(idx, note);
    const after = flagsOf(it), left = new Set(after.map(f => f.cat));
    const fix = { to: res.after, from: res.before, at: new Date().toISOString(), note: res.aiNote || "" };
    // a correction made with a comment is saved for everyone straight away (Lighting Design, 24 Nov 2026 – no approval step)
    if (note && res.changed) { const c = selOf(it); if (c) it.userPick = c.code; }     // the line keeps this product on later re-runs
    if (note && !res.changed && manual) it.aiNote = res.aiNote && /^Done/.test(res.aiNote) ? res.aiNote.replace(/^Done/, "Already as you asked") : res.aiNote ? `Product unchanged – ${res.aiNote}` : "Product unchanged – no other DATABOOK product fits your comment better than this one. Name the product you want (e.g. \"propose LUMINX 20W\") and run the line again.";
    if (res.changed && note && typeof recordDecision === "function") { const c = selOf(it); if (c) try { await recordDecision(it, "corrected", c, String(note).slice(0, 300)); } catch (e) {} }
    for (const f of before) await logIssue(it, { ...f, auto: true, status: left.has(f.cat) ? "open" : "fixed", fix: left.has(f.cat) ? null : fix });
    if (manual) {
      const ok = res.changed || /^Done/.test(res.aiNote || "");     // the comment was applied (or the line already was as asked)
      manual.status = ok ? "fixed" : "open"; manual.fix = fix;
      await logIssue(it, { id: manual.id, text: manual.text, cat: manual.cat, status: manual.status, fix });
    }
    return { res, after };
  }
  async function reportIssue(idx, text, rerun) {
    const it = result.items[idx]; if (!text.trim()) return;
    const iss = await logIssue(it, { text: text.trim() });
    it.issues = (it.issues || []).concat([{ id: iss.id, text: iss.text, cat: iss.cat, at: iss.at, by: iss.by, status: "open" }]);
    if (rerun && !busy) {
      busy = true; qStatus(`Re-running line ${it.sn} with your note…`);
      try { const { res, after } = await fixLine(idx, text.trim(), it.issues[it.issues.length - 1]); qStatus(`Line ${it.sn}: ${res.changed ? `now ${res.after}` : "same product"}${after.length ? ` – still flagged: ${after.map(f => f.text).join(" ")}` : " – no mismatch left."}`, !!after.length); }
      catch (e) { qStatus("Re-run failed: " + (e.message || e), true); }
      busy = false;
    }
    try { if (!it.sub) window.HGsaveLesson && HGsaveLesson(it, text.trim()); } catch (e) {}     // an option row never teaches the main line
    try { saveDraft(); saveSoon(); } catch (e) {}
    render();
  }
  async function rerunOne(idx) {
    if (busy) return; busy = true; const it = result.items[idx];
    const fl = flagsOf(it), note = [...openIssues(it).map(x => x.text), ...fl.map(f => f.text)].join(" ");
    qStatus(`Re-running line ${it.sn}…`);
    try { const { res, after } = await fixLine(idx, note, openIssues(it).slice(-1)[0]); qStatus(`Line ${it.sn}: ${res.changed ? `now ${res.after}` : "same product"}${after.length ? ` – still flagged: ${after.map(f => f.text).join(" ")}` : " – no mismatch left."}`, !!after.length); }
    catch (e) { qStatus("Re-run failed: " + (e.message || e), true); }
    busy = false; try { saveDraft(); saveSoon(); } catch (e) {} render();
  }
  async function recheckAll(opts = {}) {
    if (busy || !result) return; busy = true; let kept = 0;
    let changed = 0; const items = result.items;
    qStatus(`Re-checking ${items.length} lines with the current rules…`); prog(0, items.length, "Re-running all lines");
    for (let i = 0; i < items.length; i++) {
      prog(i + 1, items.length, "Re-running all lines"); if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));     // let the ring repaint
      if (!items[i].req && !items[i].model) continue;
      if (items[i].acc || (items[i].sub && !items[i].model)) continue;     // profile / driver rows and empty option rows are filled by the team
      if (items[i].locked) continue;     // ticked lines are never changed by a re-run
      const before = flagsOf(items[i]), prevC = opts.keep ? (items[i].cands || []).find(x => x.id === items[i].sel) : null, prevModel = items[i].model;
      const r = await rerunLine(i, null, { offline: true }); if (r && r.changed) changed++;
      // "Re-check all" never swaps a product without permission – only a comment or "Re-run flagged" may (Manu, 25 Nov 2026)
      if (prevC && items[i].model !== prevModel) { const it = items[i], sug = it.model; it.cands = (it.cands || []).filter(x => x.id !== prevC.id).concat([prevC]); applyCandidate(it, prevC); it.suggest = sug; kept++; if (r && r.changed) changed--; }
      const after = flagsOf(items[i]), left = new Set(after.map(f => f.cat));
      for (const f of after) await logIssue(items[i], { ...f, auto: true });
      for (const f of before) if (!left.has(f.cat)) await logIssue(items[i], { ...f, auto: true, status: "fixed", fix: { from: r?.before, to: r?.after, at: new Date().toISOString() } });
    }
    const flagged = items.filter(it => flagsOf(it).length).length;
    busy = false; try { saveDraft(); saveSoon(); } catch (e) {} render();
    const nLock = items.filter(it => it.locked).length;
    progDone(`${changed} changed · ${flagged} flagged`);
    qStatus(`Re-checked: ${changed} line${changed === 1 ? "" : "s"} changed${nLock ? `, ${nLock} checked line(s) left as they are` : ""}, ${flagged} still flagged${kept ? ` · ${kept} product(s) kept as they were (no change without your comment)` : ""}${flagged ? " – press “Re-run flagged lines” or open a line to fix it." : "."}`, !!flagged);
  }
  async function rerunFlagged() {
    if (busy || !result) return;
    const idxs = result.items.map((it, i) => !it.locked && !it.acc && !(it.sub && !it.model) && (flagsOf(it).length || openIssues(it).length) ? i : -1).filter(i => i >= 0);
    if (!idxs.length) return qStatus("No flagged lines.");
    if (!sample) return qStatus("Re-running with Claude needs the page opened inside Claude – “Re-check all lines” works offline.", true);
    busy = true; let fixed = 0; prog(0, idxs.length, "Re-running flagged lines");
    for (let k = 0; k < idxs.length; k++) {
      const i = idxs[k], it = result.items[i]; prog(k + 1, idxs.length, "Re-running flagged lines");
      qStatus(`Re-running flagged line ${k + 1} of ${idxs.length} (${it.sn})…`);
      const note = [...openIssues(it).map(x => x.text), ...flagsOf(it).map(f => f.text)].join(" ");
      try { const { after } = await fixLine(i, note, openIssues(it).slice(-1)[0]); if (!after.length) fixed++; } catch (e) {}
      render();
    }
    busy = false; try { saveDraft(); saveSoon(); } catch (e) {} render();
    progDone(`${fixed} fixed · ${idxs.length - fixed} to check`);
    qStatus(`Re-ran ${idxs.length} flagged line${idxs.length > 1 ? "s" : ""}: ${fixed} fixed, ${idxs.length - fixed} still need a look.`, idxs.length - fixed > 0);
  }
  window.HGIssues = { flagsOf, logIssue, recheckAll, rerunFlagged };

  /* option and accessory rows – Manu, 27 Nov 2026: "1a, 1b" for options; a strip light gets "7b" profile and "7c" driver.
     The first row of the line becomes "a"; every added row has its own comment and Run line. */
  // other families that also fit this line – shown so colleagues see the alternatives (Manu, 30 Nov 2026: balcony ROOKIE AQUA II / SOLACE SOLID / SOLACE …)
  function altLine(it) {
    if (it.sub || !it.model || !(it.cands || []).length) return "";
    const seen = new Set([it.model]), alts = [], top = it.cands.find(c => c.model === it.model) || it.cands[0];
    for (const c of it.cands) { if (seen.has(c.model) || c.score < (top.score || 0) - 30) continue; seen.add(c.model); alts.push(c.model); if (alts.length === 4) break; }
    return alts.length ? `<div class="sub qalt">Alternatives: ${esc(alts.join(" · "))} <span class="mute">– pick in the list or use + Option</span></div>` : "";
  }
  function isStrip(it) { return /strip|neon|cob\b|flex/i.test(`${it.product_type || ""} ${(it.req && it.req.fixture_type) || ""} ${it.model || ""}`); }
  function famOf(base) { return result.items.map((x, i) => ({ x, i })).filter(o => String(o.x.parentSn || "") === base); }
  function relabel(base) { const fam = famOf(base); if (fam.length <= 1) { fam.forEach(o => { o.x.sn = base; delete o.x.parentSn; }); return; } fam.forEach((o, k) => { o.x.sn = base + String.fromCharCode(97 + k); }); }
  function addSub(idx, role) {
    const p = result.items[idx]; if (!p) return; const base = String(p.parentSn || p.sn);
    if (!p.parentSn) p.parentSn = base;
    const head = famOf(base).map(o => o.x).find(x => !x.sub) || p;
    let at = famOf(base).slice(-1)[0].i + 1, ch;
    if (role === "option") {
      ch = JSON.parse(JSON.stringify(stripItems([head])[0]));
      Object.assign(ch, { parentSn: base, sub: "option", locked: false, issues: [], userPick: null, reused: null, suggest: null, decision: null, forceBody: null, ruleMade: false, cmText: "", imgData: null, imgCat: null, imgFor: null,
        model: "", model_no: "", sel: undefined, rows: [], power: "", efficacy: "", ip: "", size: "", extra: "", scope: "", adq: false, adqNot: false, status: "To Confirm", aiNote: "" });
    } else {
      // profile goes before the driver: 7a strip, 7b profile, 7c driver
      if (role === "profile") { const dr = famOf(base).find(o => o.x.sub === "driver"); if (dr) at = dr.i; }
      ch = { parentSn: base, sub: role, acc: true, type_area: head.type_area, requirement: head.requirement, qty: role === "profile" ? head.qty : "", unit: role === "profile" ? (head.unit || "Mtrs") : "Nos.",
        product_type: role === "profile" ? "ALUMINIUM PROFILE FOR STRIP LIGHT" : "LED DRIVER FOR STRIP LIGHT", model: "", model_no: "", status: "To Confirm", issues: [], cmText: "" };
    }
    result.items.splice(at, 0, ch); relabel(base);
    try { saveDraft(); saveSoon(); } catch (e) {} render();
    qStatus(`Row ${ch.sn} added – ${role === "option" ? "pick or write the product for this option" : "write which " + role + " in its comment"} and press Run line.`);
    setTimeout(() => { const t = $("cm" + result.items.indexOf(ch)); if (t) t.focus(); }, 60);
  }
  function delSub(idx) {
    const it = result.items[idx]; if (!it || !it.sub) return; const base = String(it.parentSn);
    result.items.splice(idx, 1); relabel(base); try { saveDraft(); saveSoon(); } catch (e) {} render();
  }
  // profile / driver: filled from the team's words; past Hansagreen quotations are used only as wording reference (Manu, 27 Nov 2026)
  async function accFill(idx, text) {
    const it = result.items[idx]; if (!it) return;
    if (!text) return qStatus(`Write which ${it.sub} in the comment box first.`, true);
    const Q = (window.HG_QUOTES && HG_QUOTES.lines) || [], kind = it.sub === "profile" ? /profile/i : it.sub === "acc" ? /track|joiner|suspension|power supply|connector/i : /driver|power supply|decoder/i;
    const words = String(text).toUpperCase().match(/[A-Z0-9]+/g) || [];
    const refs = Q.filter(l => l.acc && kind.test(`${l.t} ${l.m} ${l.ac || ""}`)).map(l => { const s = `${l.t} ${l.m} ${l.sz || ""} ${(l.x || []).join(" ")}`.toUpperCase(); return { l, sc: words.filter(w => w.length > 1 && s.includes(w)).length }; })
      .sort((a, b) => b.sc - a.sc).slice(0, 6).map(o => o.l);
    let out = null;
    if (typeof sample !== "undefined" && sample) {
      try { out = await askJSON(`You write one line of a Hansagreen LED lighting quotation: the ${it.sub === "profile" ? "aluminium profile for a strip light" : it.sub === "acc" ? String(it.product_type || "accessory").toLowerCase() + " for a track light" : "driver for a strip light"}.
STRIP LIGHT LINE: ${(result.items.find(x => String(x.parentSn) === String(it.parentSn) && !x.sub) || {}).model || ""} – ${it.requirement || ""}
COLLEAGUE WROTE: ${text}
HANSAGREEN DATABOOK ACCESSORIES: ${JSON.stringify(((typeof DATA !== "undefined" && DATA.accessories) || []).filter(a => kind.test(a.name + " " + a.cat)).map(a => a.name + (a.spec ? " – " + a.spec : "")))}
HOW WE WROTE SIMILAR LINES BEFORE (wording reference only): ${JSON.stringify(refs.map(l => ({ type: l.t, model: l.m, size: l.sz || "", lines: l.x || [] })))}
Use only what the colleague wrote, and the reference wording where it is the same item. Never add a wattage, voltage, IP, size or brand the colleague did not write or that is not in a matching reference line.
Reply with only JSON: {"model":"short product name in capitals, e.g. ALUMINIUM SURFACE PROFILE WITH OPAL DIFFUSER or MEANWELL 150W 24V IP67","lines":["extra description lines, short, may be empty"],"size":"size if given, else empty","note":"e.g. 1 driver for every 5 m roll – only if written"}`); } catch (e) { out = null; }
    }
    if (!out || !out.model) out = { model: String(text).toUpperCase().slice(0, 90), lines: [], size: (String(text).match(/\d+\s*[x×*]\s*\d+\s*mm/i) || [""])[0], note: "" };
    Object.assign(it, { model: String(out.model).toUpperCase(), model_no: String(out.model).toUpperCase(), accLines: [...(out.lines || []), out.note || ""].filter(Boolean).join("\n"), size: out.size || "", status: "Complied", cmText: "",
      aiNote: `Done – ${String(out.model).toUpperCase()}${out.size ? ", " + out.size : ""}.` });
    it.issues = (it.issues || []).concat([{ id: "c" + Date.now(), text, status: "fixed", at: new Date().toISOString() }]);
    try { saveDraft(); saveSoon(); } catch (e) {} render(); qStatus(`Row ${it.sn}: ${it.model}.`);
  }
  /* track and magnetic track lines get their accessories as rows straight away (Manu, 29 Nov 2026):
     1a track light, 1b track, 1c straight joiner, 1d suspension kit (only when suspended); magnetic: track + integrated power supply */
  function autoAcc() {
    let n = 0;
    for (let i = result.items.length - 1; i >= 0; i--) {
      const it = result.items[i]; if (!it || it.sub || it.autoAcc || !it.model) continue;
      const ty = `${(it.cands || []).find(c => c.id === it.sel)?.type || ""} ${it.product_type || ""}`, raw = `${it.requirement || ""} ${(it.req && it.req.raw) || ""}`.toLowerCase();
      const mag = /magnetic/i.test(ty), trk = !mag && /track/i.test(ty), neon = /neon/i.test(ty), strip = !neon && /strip/i.test(ty) && !/track/i.test(ty);
      if (!mag && !trk && !neon && !strip) continue;
      const base = String(it.parentSn || it.sn); if (famOf(base).length > 1) { it.autoAcc = true; continue; }
      const susp = /suspen|pendant|hanging/.test(raw), trimless = /trimless|recess/.test(raw), dali = /dali/.test(raw);
      // strip / neon flex: a: light, b: profile (same metres), c: driver – 1 driver for every 5 m roll; Meanwell 150W normally (in stock) (Manu, 30 Nov 2026)
      const metres = /^m|mtr|meter|metre|rmt|lm\b/i.test(String(it.unit || "")) || /\bm(tr|eter|etre)?s?\b/i.test(String(it.qty || "")) ? parseFloat(String(it.qty).replace(/[^0-9.]/g, "")) : NaN;
      const drvQty = metres > 0 ? String(Math.ceil(metres / 5)) : "";
      const v48 = /^NEON FLEX 2030/i.test(it.model || ""), triac = /triac/.test(raw);
      const drvModel = v48 ? "MEANWELL 48V DRIVER 150W" : dali ? "MEANWELL DALI 24V DRIVER 100W" : triac ? "HANSA GREEN CONSTANT VOLTAGE TRIAC DIMMING DRIVER" : "MEANWELL XLG-150W-24A (24V DC)";
      const drvLine = `1 driver for every 5 m${drvQty ? ` – ${metres} m → ${drvQty} nos.` : ""}${!v48 && !dali && !triac ? "; 100W / 200W also available" : ""}`;
      const nsz = (String(it.model || "").match(/1616|2030|1220|1212/) || [""])[0] || (/(16\s*x\s*16)/.test(raw) ? "1616" : /12\s*x\s*20|side.?bend/.test(raw) ? "1220" : "1212");
      const rows = strip ? [
        { t: "ALUMINIUM PROFILE FOR STRIP LIGHT", m: /corner|angle|angular|cove/.test(raw) ? "ALUMINIUM ANGULAR PROFILE 16X16 MM" : "ALUMINIUM PROFILE 15X17 MM", l: "With diffuser, end caps & mounting clips", u: it.unit || "Mtrs", q: metres > 0 ? String(metres) : "" },
        { t: "LED DRIVER FOR STRIP LIGHT", m: drvModel, l: drvLine, u: "Nos.", q: drvQty }
      ] : neon ? [
        { t: "FLEXIBLE PROFILE FOR NEON FLEX", m: `NEON FLEX FLEXIBLE PROFILE ${nsz} (SS304)`, l: "", u: it.unit || "Mtrs", q: metres > 0 ? String(metres) : "" },
        { t: "LED DRIVER FOR NEON FLEX", m: drvModel, l: drvLine, u: "Nos.", q: drvQty }
      ] : mag ? [
        { t: "MAGNETIC TRACK", m: `MAGNETIC TRACK – ${trimless ? "TRIMLESS (RECESSED)" : susp ? "SUSPENDED" : "SURFACE MOUNTED"}`, l: "Per metre, with input module, joints / corners as per layout", u: "Mtrs" },
        { t: "DRIVER FOR MAGNETIC TRACK", m: "INTEGRATED POWER SUPPLY 100W / 200W", l: "Size to suit the connected load", u: "Nos." },
        ...(susp ? [{ t: "SUSPENSION KIT", m: "SUSPENSION KIT FOR MAGNETIC TRACK", l: "", u: "Nos." }] : [])
      ] : [
        { t: "TRACK", m: dali ? "DALI TRACK" : /4.?wire|three.?phase|3.?phase|3.?circuit/.test(raw) ? "4-WIRE TRACK (THREE PHASE)" : "2-WIRE TRACK (SINGLE PHASE)", l: "Per metre, with feeder & end cap", u: "Mtrs" },
        { t: "TRACK ACCESSORY", m: "STRAIGHT JOINER", l: "L / T / cross joiners as per layout", u: "Nos." },
        ...(susp ? [{ t: "TRACK ACCESSORY", m: "SUSPENSION KIT", l: "", u: "Nos." }] : [])
      ];
      it.parentSn = base; let at = i + 1;
      for (const r of rows) { result.items.splice(at++, 0, { parentSn: base, sub: /PROFILE/.test(r.t) ? "profile" : /DRIVER/.test(r.t) && (strip || neon) ? "driver" : "acc", subLabel: r.t.toLowerCase().replace(/^\w/, ch => ch.toUpperCase()).replace(/\bled\b/gi, "LED"), acc: true, autoMade: true, type_area: it.type_area, requirement: it.requirement, qty: r.q || "", unit: r.u,
        product_type: r.t, model: r.m, model_no: r.m, accLines: r.l, status: "Complied", issues: [], cmText: "", aiNote: "Added automatically – change it with a comment if needed." }); }
      relabel(base); it.autoAcc = true; n++;
    }
    return n;
  }
  /* "panel light 18W / 24W" with no size and no client picture: give both – round panel-type downlight (CORILLO DC) and square SUPREMO ECO 60x60 (Manu, 30 Nov 2026) */
  function autoPanelOpt() {
    let n = 0;
    for (let i = result.items.length - 1; i >= 0; i--) {
      const it = result.items[i]; if (!it || it.sub || it.autoOpt || !it.model) continue;
      const raw = `${it.requirement || ""} ${(it.req && it.req.raw) || ""}`.toLowerCase();
      if (!/panel/.test(raw) || /\d{2,3}\s*[x×*]\s*\d{2,4}|round|square|\bsq\b|\brd\b|ø|dia/.test(raw)) continue;
      const fx = (typeof fixtures !== "undefined" ? fixtures : []).find(f => norm(f.sn || f.type_ref) === norm(it.parentSn || it.sn)); if (fx && fx.img) continue;     // a picture decides
      const base = String(it.parentSn || it.sn); if (famOf(base).length > 1) { it.autoOpt = true; continue; }
      const want = /SUPREMO/i.test(it.model) ? "CORILLO DC" : "SUPREMO ECO";
      let cand = (it.cands || []).find(c => c.model === want);
      if (!cand && it.req && window.HGMatch) try { cand = HGMatch.rank({ ...it.req, fixture_type: want === "SUPREMO ECO" ? "panel_600x600" : "downlight_recessed" }, [], 8).find(c => c.model === want); } catch (e) {}
      if (!cand) { it.autoOpt = true; continue; }
      it.parentSn = base;
      const ch = JSON.parse(JSON.stringify(stripItems([it])[0]));
      Object.assign(ch, { parentSn: base, sub: "option", locked: false, issues: [], userPick: null, reused: null, suggest: null, decision: null, cmText: "", imgData: null, imgCat: null, imgFor: null, autoOpt: true });
      applyCandidate(ch, cand); ch.aiNote = "Option added automatically – no size or picture given, so both round and square panels are offered.";
      result.items.splice(i + 1, 0, ch); relabel(base); it.autoOpt = true; n++;
    }
    return n;
  }
  window.HGsub = { addSub, delSub, accFill, isStrip, autoAcc, autoPanelOpt };

  function rowsAll() {
    const items = (result && result.items) || (window.HG_EXAMPLE && window.HG_EXAMPLE.items) || [];
    return items.map((it, idx) => ({ it, idx, L: light(it), act: action(it), sp: specified(it), ref: refOf(it), q: qtyOf(it), fl: result ? flagsOf(it) : [] }));
  }

  /* ---------- render ---------- */
  function renderQuote(...a) { try { picsLoad(); } catch (e) {} try { (result && result.items || []).forEach(it => { if (typeof it.driver === "string") it.driver = it.driver.replace(/\s*\(separate driver\)/i, ""); }); } catch (e) {} const o = renderQuote0(...a); try { refreshPreviewSoon(); } catch (e) {} return o; }
  function renderQuote0() {
    const sec = $("secQuote"); if (!sec) return;
    const R = rowsAll();
    const n = { green: 0, amber: 0, red: 0 }; R.forEach(r => n[r.L]++);
    const nFlag = R.filter(r => r.fl.length || openIssues(r.it).length).length;
    const cust = $("customer").value || result?.customer || "", proj = $("project").value || result?.project || "";
    $("qProj").textContent = [proj, cust].filter(Boolean).join(" · ") || "Current tender";
    $("qNo").hidden = !projectNo; $("qNo").textContent = projectNo ? `Project #${projectNo}` : "";
    const chip = (k, t) => `<button class="qchip q-${k} ${filter === k ? "on" : ""}" data-f="${k}"><i></i>${t}</button>`;
    $("qChips").innerHTML = chip("all", `All <b>${R.length}</b>`) + chip("green", `Complied <b>${n.green}</b>`) + chip("amber", `Check first <b>${n.amber}</b>`) + chip("red", `Not in range <b>${n.red}</b>`) + (result ? chip("flag", `⚠ Flagged <b>${nFlag}</b>`) : "");
    $("qChips").querySelectorAll("[data-f]").forEach(b => b.onclick = () => { filter = b.dataset.f; renderQuote(); });
    // compliance score: specified vs proposed, every checked parameter of every product line (target ≥ 95 %, Manu 26 Nov 2026)
    if (result) { let ok = 0, all = 0; const low = [];
      (result.items || []).forEach(it => { if (!hasCode(it)) return; let o = 0, a = 0; (it.rows || []).forEach(r => { if (r.result === "Not Applicable" || r.req === "Not specified") return; a++; if (r.result === "Complied") o++; }); ok += o; all += a; if (a && o / a < 0.95) low.push(it.sn); });
      const pc = all ? Math.round(ok / all * 100) : 100;
      $("qChips").insertAdjacentHTML("beforeend", `<span class="qscore ${pc >= 95 ? "good" : "low"}" title="Share of the client's stated parameters that the proposed products meet, from the DATABOOK, datasheets and product pages">Compliance <b>${pc}%</b>${pc >= 95 ? " ✓" : ` · target 95% · check lines ${low.slice(0, 8).join(", ")}${low.length > 8 ? "…" : ""}`}</span>`); }
    const pr = certReq(); try { adqSyncAll(); } catch (e) {}
    $("qCert").innerHTML = result ? `<span>Quote:</span><label><input type="checkbox" data-mode="std" ${(pr.STD ?? !pr.ADQCC) ? "checked" : ""}> Standard products</label><label><input type="checkbox" data-mode="adq" ${pr.ADQCC ? "checked" : ""}> ADQCC products</label><span class="qsep">|</span><label><input type="checkbox" data-cert="DarkSky" ${pr.DarkSky ? "checked" : ""}> DarkSky (outdoor)</label>${pr.auto && (pr.ADQCC || pr.DarkSky) ? `<em>detected in tender documents</em>` : ""}` : "";
    try { const p0 = certReq(); if ($("mStd")) $("mStd").checked = !!(p0.STD ?? !p0.ADQCC); if ($("mAdq")) $("mAdq").checked = !!p0.ADQCC; } catch (e) {}
    $("qCert").querySelectorAll("[data-mode]").forEach(c => c.onchange = () => { const s = $("qCert").querySelector('[data-mode="std"]').checked, a = $("qCert").querySelector('[data-mode="adq"]').checked;
      if (!s && !a) { c.checked = true; return; } result.certReq = { ...certReq(), ADQCC: a, STD: s, auto: false }; try { saveDraft(); saveSoon(); } catch (e) {} adqMatchSync(); recheckAll(); renderQuote(); });
    $("qCert").querySelectorAll("[data-cert]").forEach(c => c.onchange = () => { result.certReq = { ...certReq(), [c.dataset.cert]: c.checked, auto: false }; try { saveDraft(); } catch (e) {} if (c.dataset.cert === "ADQCC") { adqMatchSync(); recheckAll(); } renderQuote(); });
    const s = ($("qSearch").value || "").toLowerCase();
    const shown = R.filter(r => (filter === "all" || r.L === filter || (filter === "flag" && (r.fl.length || openIssues(r.it).length))) && (!s || `${r.ref} ${r.sp.ref} ${r.sp.text} ${r.sp.area} ${r.it.model} ${r.it.model_no}`.toLowerCase().includes(s)));
    const demo = typeof isExample !== "undefined" && isExample;
    $("qBody").innerHTML = shown.map(r => {
      const it = r.it, ds = hasCode(it) ? dsFor(it) : null;
      return `<tr class="ql-${r.L}${it.locked ? " qlocked" : ""}">
        <td class="c qref" data-l="Client ref"><b>${esc(r.ref)}</b></td>
        <td data-l="Specified">${it.sub ? `<div class="qsubtag">${it.subLabel ? esc(it.subLabel) : it.sub === "option" ? "Option" : it.sub === "profile" ? "Aluminium profile" : "Driver"} for line ${esc(it.parentSn)}a</div>` : `${r.sp.img ? `<img class="cimg" src="data:image/jpeg;base64,${r.sp.img}" alt="Client picture" title="Picture from the client's BOQ">` : ""}${r.sp.ref ? `<div class="qtr">${esc(r.sp.ref)}</div>` : ""}<div>${esc(r.sp.text)}</div>${r.sp.key ? `<div class="keyspec">Key spec: ${esc(r.sp.key)}</div>` : ""}${r.sp.area ? `<div class="sub">${esc(r.sp.area)}</div>` : ""}`}</td>
        <td data-l="Propose">${hasCode(it) ? `${(() => { const t = thumbFor(it), can = result && !demo;
          return t ? `<img class="pimg${can ? " pick" : ""}" src="data:image/jpeg;base64,${t}" alt="Proposed product" ${can ? `data-imgpick="${r.idx}" title="Click to choose another picture"` : ""}>${imgPicked(it) ? `<div class="imgcap">your picture</div>` : ""}` : can ? `<button class="pimg pimgadd" data-imgpick="${r.idx}" title="Add a picture">+ Picture</button>` : ""; })()}<div class="sub qpt">${esc(it.product_type)}</div><div class="pmodel">${esc(modelLabel(it))} ${it.adq ? `<span class="cert cert-ADQCC" title="ADQCC approved – outdoor line in an ADQCC tender">ADQCC</span>` : ""}${certsOf(it.model).includes("DarkSky") ? certBadges(it.model).replace(/<span class="cert cert-ADQCC"[^<]*<\/span>/, "") : ""}</div>${it.picNote ? `<div class="sub">📷 ${esc(it.picNote)}</div>` : ""}${altLine(it)}${it.reused ? `<div class="sub">${it.reused === "comment" ? "Corrected earlier by a team comment – same product used again" : `Same product as project #${esc(String(it.reused))} for this BOQ line`}</div>` : ""}${it.suggest && it.suggest !== it.model ? `<div class="sub">Re-check suggests ${esc(it.suggest)} – kept ${esc(it.model)}; write a comment to change</div>` : ""}${it.adqNot && it.adqWhy ? `<div class="sub warn">ADQCC not approved – ${esc(it.adqWhy)}</div>` : ""}${(() => { const u = pageOf(it), g = gapsOf(it); return (g.length ? `<div class="pgap">Not in DATABOOK / website: ${esc(g.join(", "))} – check before sending</div>` : ""); })()}<div class="sub">${esc(keySpec(it))}</div>${drvSpec(it) ? `<div class="sub">${esc(drvSpec(it))}</div>` : ""}${it.scope ? `<div class="sub"><b>${esc(it.scope).replace(/\n/g, "<br>")}</b></div>` : ""}${it.extra ? `<div class="sub">${esc(it.extra)}</div>` : ""}${qhLine(it)}${(findCat(it) || {}).iw ? `<div class="sub warn">No picture for this wattage – the website photo shows another body size</div>` : ""}${webOf(it) ? `<a class="weblnk" href="${esc(webOf(it))}" target="_blank" rel="noopener">Product page ↗</a>` : ""}` : it.sub ? `<div class="sub qpt">${esc(it.product_type || "")}</div><div class="sub">${it.acc ? `Write which ${it.sub === "profile" ? "profile (e.g. 15x17mm surface profile with opal diffuser)" : "driver (e.g. Meanwell 150W 24V IP67)"} in the comment and press Run line.` : "Pick a product in the list or write it in the comment (e.g. PETRA CB 10W) and press Run line."}</div>` : `<span class="sub">—</span>`}</td>
        <td data-l="Model code">${hasCode(it) ? `<span class="mono">${esc(it.model_no)}</span>` : "—"}</td>
        <td class="c" data-l="Qty"><b>${esc(r.q.q)}</b> <span class="sub">${esc(it.unit || "")}</span>${r.q.est ? `<div class="est">estimated</div>` : ""}</td>
        <td data-l="Status"><span class="tl tl-${r.L}"><i></i>${LBL[r.L]}</span>${!demo && (it.cands || []).length ? `<div class="rv">${(it.cands || []).length > 1 ? `<select data-rvsel="${r.idx}" aria-label="Change proposed product">${it.cands.slice(0, 6).map(c => `<option value="${esc(c.id)}" ${c.id === it.sel ? "selected" : ""}>${esc(c.model)} ${esc(c.w)}W</option>`).join("")}</select>` : ""}</div>` : ""}</td>
        <td class="qact" data-l="What to do">${r.fl.map(f => `<div class="qflag" title="${esc(HGMatch.AUDIT_LABEL[f.cat] || "")}">⚠ ${esc(f.text)}</div>`).join("")}${r.act ? esc(r.act) : ""}
          ${(r.it.issues || []).map(x => `<div class="qiss ${x.status === "fixed" ? "fixed" : ""}">${x.status === "fixed" ? "✓ Done" : "● Comment"}: ${esc(x.text)}${x.fix && x.fix.from && x.fix.to && x.fix.from !== x.fix.to ? `<div class="qchg">changed: ${esc(x.fix.from)} → <b>${esc(x.fix.to)}</b></div>` : x.fix ? `<div class="qchg">product unchanged</div>` : ""}</div>`).join("")}
          ${result && !demo && !it.sub && ((it.issues || []).some(x => x.status === "fixed") || it.userPick) ? (it.ruleMade ? `<div class="qrule done">⭐ Saved as a team rule</div>` : `<button class="qrule" data-mkrule="${r.idx}" title="Use this product for every line of this kind, in every BOQ, for the whole team">⭐ Make this a rule for everyone</button>`) : ""}
          ${result && !demo ? `<div class="qsubs">${!it.acc ? `<button class="qsubbtn" data-addsub="${r.idx}|option" title="Add another product as an option for this line (1a, 1b …)">+ Option</button>` : ""}${!it.sub && isStrip(it) ? `<button class="qsubbtn" data-addsub="${r.idx}|profile" title="Add the aluminium profile for this strip light">+ Profile</button><button class="qsubbtn" data-addsub="${r.idx}|driver" title="Add the driver for this strip light">+ Driver</button>` : ""}${it.sub ? `<button class="qsubbtn del" data-delsub="${r.idx}" title="Remove this row">✕ Remove row</button>` : ""}</div>` : ""}
          ${result && !demo ? `<label class="qlock ${it.locked ? "on" : ""}" title="Tick when this line is right – no re-run will change it. Untick to change it again."><input type="checkbox" data-lock="${r.idx}" ${it.locked ? "checked" : ""}> ${it.locked ? "Locked" : "Lock"}</label>` : ""}
          ${result && !demo && !it.locked ? `<div class="qfix"><textarea rows="1" id="cm${r.idx}" data-cm="${r.idx}" placeholder="${it.acc ? "Which " + (it.subLabel ? it.subLabel.toLowerCase() : it.sub === "profile" ? "profile" : "driver") + "?" : it.sub ? "Which product for this option?" : "Comment…"}" title="What is wrong? e.g. this is a batten, propose LUMIBROOK SLIM and raise the wattage">${esc(it.cmText || "")}</textarea>
          <div class="qbtns"><button class="btn small" data-runline="${r.idx}" title="Runs only this line. With a comment, Claude checks the product against your comment.">Run line</button></div>${r.it.aiNote ? `<div class="qai">↳ ${esc(r.it.aiNote)}</div>` : ""}</div>` : ""}</td>
</tr>`;
    }).join("") || `<tr><td colspan="7" class="empty">No lines match.</td></tr>`;
    $("qBody").querySelectorAll("[data-imgpick]").forEach(b => b.onclick = () => openImgPick(+b.dataset.imgpick));
    $("qBody").querySelectorAll("[data-mkrule]").forEach(b => b.onclick = () => { b.disabled = true; b.textContent = "Saving rule…"; window.HGmakeRule && HGmakeRule(+b.dataset.mkrule); });
    $("qBody").querySelectorAll("[data-lock]").forEach(b => b.onchange = () => { const it = result.items[+b.dataset.lock]; it.locked = b.checked;
      if (b.checked) { try { recordDecision(it, "accept", selOf(it), "checked and locked"); } catch (e) {} }
      try { saveDraft(); saveSoon(); } catch (e) {} renderQuote(); });
    $("qBody").querySelectorAll("[data-cm]").forEach(t => t.oninput = () => { const it = result.items[+t.dataset.cm]; if (!it) return; it.cmText = t.value; try { saveDraft(); saveSoon(); } catch (e) {} });
    $("qBody").querySelectorAll("[data-addsub]").forEach(b => b.onclick = () => { const [i, role] = b.dataset.addsub.split("|"); addSub(+i, role); });
    $("qBody").querySelectorAll("[data-delsub]").forEach(b => b.onclick = () => delSub(+b.dataset.delsub));
    $("qBody").querySelectorAll("[data-runline]").forEach(b => b.onclick = async () => { const i = +b.dataset.runline, t = $("cm" + i).value.trim();
      if (result.items[i] && result.items[i].acc) { b.disabled = true; b.textContent = "Filling…"; try { await accFill(i, t); } finally { b.disabled = false; } return; }
      if (t && result.items[i]) result.items[i].cmText = "";     // the comment is now in the line's history
      // a comment that only changes the efficacy keeps the product and just updates lm/W and lumens (Manu, 25 Nov 2026)
      const em = t.match(/(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?/), rest = t.replace(/(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?/, " ").replace(/\b(go|with|use|make|it|please|change|set|the|to|as|efficacy|efficiency|eff|luminaire|lumens?|per|watt|lm|w|lpw|is|should|be|only|ok)\b|[\/.,:–-]/gi, " ").trim();
      if (t && em && /effic|lm\s*\/\s*w|lpw|lumens?\s*per\s*watt/i.test(t) && !rest) { const it = result.items[i], e1 = +em[1], e2 = +(em[2] || em[1]);
        if (e1 >= 40 && e2 <= 250) { it.effUser = [Math.min(e1, e2), Math.max(e1, e2)]; try { evalItem(it); } catch (e) {} it.aiNote = `Done – efficacy ${it.effUser.join("–")} lm/W as you asked; product unchanged.`;
          try { saveDraft(); saveSoon(); } catch (e) {} render(); return; } }
      b.disabled = true; b.textContent = "Running this line…";
      try { if (t) await reportIssue(i, t, true); else await rerunOne(i); } finally { b.disabled = false; } });
    $("qRecheck").hidden = $("qRerunFl").hidden = !result || demo; $("qRunBar").hidden = !result || demo; try { refSync(); adqMatchSync(); } catch (e) {}
    $("qBody").querySelectorAll("[data-rvsel]").forEach(s => s.onchange = () => { const it = result.items[+s.dataset.rvsel], c = it.cands.find(x => x.id === s.value); if (!c) return; applyCandidate(it, c); it.userPick = c.code; recordDecision(it, "change", c, "changed on review screen"); render(); });
    $("qBody").querySelectorAll("[data-rvok]").forEach(b => b.onchange = () => { const it = result.items[+b.dataset.rvok]; if (b.checked) recordDecision(it, "accept", selOf(it), "approved on review screen"); else { it.decision = null; try { saveDraft(); saveSoon(); } catch (e) {} } renderQuote(); });
    const ok = R.filter(r => r.it.decision && r.it.decision.decision !== "reject").length, cr = typeof clientRows !== "undefined" ? clientRows : [];
    const noQ = R.filter(r => !r.it.qty || /TBC/i.test(r.it.qty)).length, canEst = typeof digest !== "undefined" && digest.rooms.length;
    $("qReview").innerHTML = demo || !R.length ? "" : `<b>${R.length} types</b>${cr.length ? ` from <b>${cr.length}</b> client lines` : ""} – check the lines; to fix one, write your comment under it and press "Run this line only"${noQ ? `<div style="margin-top:4px">Quantity blank on ${noQ} line(s) – left blank as given. ${canEst ? `<button class="btn sm" id="qEst">Estimate quantities (optional)</button>` : "Add drawings with room sizes to estimate them (optional)."}</div>` : ""}`;
    if ($("qEst")) $("qEst").onclick = () => estimateQuantities();
    // not quoted: exit lights and non-lighting items keep every client line accounted for
    const nq = [];
    if (typeof exitInfo !== "undefined" && exitInfo) nq.push(["Exit lights", `${exitInfo.qty || exitInfo.lines + " line(s)"}`, "Counted, not quoted."]);
    (typeof removedItems !== "undefined" ? removedItems : []).forEach(f => nq.push([f.description || "", [f.qty, f.unit].filter(Boolean).join(" "), "Not a light fitting – excluded."]));
    $("qNq").hidden = !nq.length;
    $("qNqBody").innerHTML = nq.map(x => `<tr class="muted"><td>${esc(x[0])}</td><td class="c">${esc(x[1])}</td><td>${esc(x[2])}</td></tr>`).join("");

  }
  $("qSearch").oninput = () => { if (result && !isExample) { result.uiSearch = $("qSearch").value; try { saveDraft(); saveSoon(); } catch (e) {} } renderQuote(); };     // the last search is kept with the project
  $("qRecheck").onclick = () => recheckAll({ keep: true }); $("qRerunFl").onclick = rerunFlagged;
  $("qRunAll").onclick = recheckAll; $("qRunFl2").onclick = rerunFlagged;
  // refresh: reload this project from the register (picks up colleagues' changes) and redraw the sheet
  if ($("qRefresh")) $("qRefresh").onclick = () => {
    const p = typeof projects !== "undefined" && typeof projectNo !== "undefined" && projectNo ? projects.find(x => +x.no === +projectNo) : null;
    prog(0, 1, "Refreshing");
    try { if (p && typeof openProject === "function") openProject(p); else { try { adqSyncAll(); } catch (e) {} render(); } } catch (e) { render(); }
    progDone(p ? "reloaded from the project register" : "sheet redrawn");
  };

  /* reference quotation (Lighting Design, 24 Nov 2026): propose like an existing quotation */
  const refFill = () => {
    const Q = window.HG_QUOTES; if (!Q || $("qRefList").options.length) return;
    $("qRefList").innerHTML = Object.entries(Q.quotes || {}).map(([k, v]) => `<option value="${esc(k)}">${esc([v[0], v[1]].filter(Boolean).join(" · "))}</option>`).join("");
  };
  const refSt = (t, err) => { $("qRefSt").textContent = t; $("qRefSt").className = "status" + (err ? " err" : ""); };
  function refSync() {     // keep the matcher's reference in step with the open project
    const r = result && result.refQuote, cur = HGMatch.getRef();
    if (r && (!cur || cur.label !== r.label)) HGMatch.setRef(r.lines, r.label);
    if (!r && cur) HGMatch.setRef(null);
    const on = HGMatch.getRef(); $("qRefOn").hidden = !on; if (on) $("qRefOn").textContent = `Reference: ${on.label} (${on.lines.length} products)`;
  }
  window.refSync = refSync;
  window.HGadqPrime = on => { if (!on) { HGMatch.setAdq(null); return; } HGMatch.setAdq(Object.keys(adqMap()).filter(k => k !== "_q")); };
  function adqMatchSync() { const on = !!(result && result.certReq && result.certReq.ADQCC), cur = HGMatch.getAdq(); if (!on) { if (cur) HGMatch.setAdq(null); return; } const list = Object.keys(adqMap()).filter(k => k !== "_q"); if (!cur || cur.size !== list.length) HGMatch.setAdq(list); }
  window.adqMatchSync = adqMatchSync;
  async function refFromFile(f) {
    const rows = [];
    if (/\.pdf$/i.test(f.name)) {
      const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
      for (let p = 1; p <= Math.min(pdf.numPages, 40); p++) { const tc = await (await pdf.getPage(p)).getTextContent(); const by = {}; for (const i of tc.items) { const y = Math.round(i.transform[5] / 4); (by[y] = by[y] || []).push(i.str); } Object.keys(by).sort((a, b) => b - a).forEach(y => rows.push(by[y].join(" "))); }
    } else {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer());
      wb.eachSheet(ws => ws.eachRow(r => { const t = (r.values || []).map(v => v && typeof v === "object" ? (v.richText ? v.richText.map(x => x.text).join("") : v.result ?? v.text ?? "") : v).filter(v => v !== null && v !== undefined).join(" "); if (t.trim()) rows.push(t); }));
    }
    return rows.map(t => ({ text: t }));
  }
  $("qRefBtn").onclick = () => { refFill(); $("qRefBox").hidden = !$("qRefBox").hidden; refSt(""); };
  $("qRefClose").onclick = () => { $("qRefBox").hidden = true; };
  $("qRefClear").onclick = async () => { if (!result) return; delete result.refQuote; HGMatch.setRef(null); refSync(); refSt("Reference removed – re-running all lines…"); window.HG_FORCE_TOP = 1; try { await recheckAll(); } finally { window.HG_FORCE_TOP = 0; } refSt("Reference removed."); };
  $("qRefApply").onclick = async () => {
    if (!result) return; const pick = $("qRefPick").value.trim(), f = $("qRefFile").files[0];
    let lines = null, label = "";
    try {
      if (f) { lines = await refFromFile(f); label = f.name.replace(/\.[^.]+$/, ""); }
      else if (pick) {
        const Q = window.HG_QUOTES || { lines: [] }, key = Object.keys(Q.quotes || {}).find(k => k.toUpperCase() === pick.toUpperCase()) || Object.entries(Q.quotes || {}).find(([k, v]) => (v[0] || "").toUpperCase().includes(pick.toUpperCase()))?.[0];
        if (!key) { refSt("No quotation found with that number or project name.", true); return; }
        lines = Q.lines.filter(l => l.q === key && !l.acc).map(l => ({ m: l.m, w: l.w, f: l.f, ip: l.ip })); label = key;
      } else { refSt("Pick a quotation or upload one first.", true); return; }
      const n = HGMatch.setRef(lines, label);
      if (!n) { refSt("No Hansagreen products could be read from that quotation.", true); HGMatch.setRef(null); return; }
      const ref = HGMatch.getRef(); result.refQuote = { label: ref.label, lines: ref.lines };
      refSt(`${n} product line(s) read from ${label} – re-running all lines…`); refSync();
      await recheckAll();
      refSt(`Done – lines now follow ${label} where the products fit. Lines it doesn't cover keep the normal rules.`);
    } catch (e) { refSt("Could not read the quotation: " + (e.message || e), true); }
  };

  /* engineering detail (dashboard, matrix, edit) collapsed by default */
  const ws = $("v-proposal");
  function setEng(on) { ws.classList.add("eng-off"); }
  setEng(false);
  function openDetail(idx) {
    setEng(true); const it = result.items[idx]; it._open = true; render();
    setTimeout(() => { const b = document.querySelector(`[data-det="${idx}"]`); (b ? b.closest("tr") : $("secProp")).scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
  }

  /* mirror proposal visibility; refresh on every render */
  new MutationObserver(() => { $("secQuote").hidden = $("secProp").hidden; $("engBar").hidden = $("secProp").hidden; if (!$("secProp").hidden) renderQuote(); })
    .observe($("secProp"), { attributes: true, attributeFilter: ["hidden"] });
  const f0 = window.render; window.render = function () { const r = f0.apply(this, arguments); try { renderQuote(); } catch (e) { console.error(e); } return r; };

  /* ---------- copy / Excel ---------- */
  const fname = s => (($("project").value || "BOQ") + "_" + s).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_");
  function tsv() {
    const head = ["Client ref", "Type ref", "Specified", "Area", "Proposed product", "Model", "Model code", "Qty", "Unit", "Status", "Action", "Website"];
    const rows = rowsAll().map(r => [r.ref, r.sp.ref, r.sp.text, r.sp.area, hasCode(r.it) ? r.it.product_type : "", hasCode(r.it) ? r.it.model : "", hasCode(r.it) ? r.it.model_no : "", r.q.q, r.it.unit || "", LBL[r.L], (r.fl.length ? "⚠ " + r.fl.map(f => f.text).join(" ") + " " : "") + r.act, hasCode(r.it) ? webOf(r.it) : ""]);
    return [head, ...rows].map(a => a.map(v => String(v ?? "").replace(/[\t\n\r]+/g, " ")).join("\t")).join("\n");
  }
  $("qCopy").onclick = async () => {
    const t = tsv(); let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
      const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) {} ta.remove();
    }
    qStatus(ok ? "Copied – paste into your quotation sheet (one row per line, tab-separated)." : "Copy was blocked by the browser – use Download Excel instead.", !ok);
  };
  function qStatus(t, err) { $("qStatus").textContent = t; $("qStatus").className = "status" + (err ? " err" : ""); }

  async function quoteXlsx() {
    const X = window.ExcelJS, wb = new X.Workbook(), ws = wb.addWorksheet("Proposed products", { views: [{ state: "frozen", ySplit: 5, showGridLines: false }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    const F = o => ({ name: "Arial", size: 9.5, ...o }), B = { top: { style: "thin", color: { argb: "FFD5DCCF" } }, bottom: { style: "thin", color: { argb: "FFD5DCCF" } }, left: { style: "thin", color: { argb: "FFD5DCCF" } }, right: { style: "thin", color: { argb: "FFD5DCCF" } } };
    const W = [10, 12, 46, 16, 22, 18, 24, 8, 7, 13, 52, 16]; W.forEach((w, i) => ws.getColumn(i + 1).width = w);
    ws.getCell("A1").value = "PROPOSED PRODUCT SHEET – HANSAGREEN"; ws.getCell("A1").font = F({ bold: true, size: 14, color: { argb: "FF2A6614" } });
    ws.getCell("A2").value = [projectNo ? "Project #" + projectNo : "", $("project").value, $("customer").value, new Date().toLocaleDateString("en-GB")].filter(Boolean).join("  ·  "); ws.getCell("A2").font = F({ color: { argb: "FF5D6B60" } });
    ws.getCell("A3").value = "Green = complied · Amber = check the action first · Red = not in Hansagreen range. Internal use – no prices."; ws.getCell("A3").font = F({ italic: true, size: 9, color: { argb: "FF5D6B60" } });
    const hd = ["Client ref", "Type ref", "Specified (client)", "Area", "Proposed product", "Model", "Model code", "Qty", "Unit", "Status", "Action before quoting", "Website"];
    const hr = ws.getRow(5); hd.forEach((t, i) => { const c = hr.getCell(i + 1); c.value = t; c.font = F({ bold: true, color: { argb: "FFFFFFFF" } }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF357A1C" } }; c.border = B; c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; }); hr.height = 22;
    const FILL = { green: "FFDFF2D8", amber: "FFFFF1C7", red: "FFFBE3D6" }, FG = { green: "FF1F6A12", amber: "FF7A5A00", red: "FF9C3D0F" };
    let rn = 6;
    rowsAll().filter(r => HGlive(r.it)).forEach(r => {
      const it = r.it, p = hasCode(it);
      const vals = [r.ref, r.sp.ref, r.sp.text, r.sp.area, p ? it.product_type : "", p ? it.model + (certsOf(it.model).length ? " (" + certsOf(it.model).join(", ") + ")" : "") : "", p ? it.model_no : "—", isNaN(+r.q.q) ? r.q.q : +r.q.q, it.unit || "", LBL[r.L], (r.fl.length ? "⚠ " + r.fl.map(f => f.text).join(" ") + " " : "") + (r.act || "Complied – ready to propose.")];
      const row = ws.getRow(rn++);
      vals.forEach((v, i) => { const c = row.getCell(i + 1); c.value = v; c.border = B; c.font = F({ bold: i === 5 }); c.alignment = { vertical: "top", wrapText: true, horizontal: [0, 7, 8, 9].includes(i) ? "center" : "left" }; });
      const wu = p ? webOf(it) : ""; const wc = row.getCell(12); wc.border = B; if (wu) { wc.value = { text: "Product page", hyperlink: wu }; wc.font = F({ color: { argb: "FF1F4F9C" }, underline: true }); }
      const st = row.getCell(10); st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[r.L] } }; st.font = F({ bold: true, color: { argb: FG[r.L] } });
    });
    const nq = [];
    if (typeof exitInfo !== "undefined" && exitInfo) nq.push(["Exit lights", exitInfo.qty || "", "Counted, not quoted."]);
    (typeof removedItems !== "undefined" ? removedItems : []).forEach(f => nq.push([f.description || "", [f.qty, f.unit].filter(Boolean).join(" "), "Not a light fitting – excluded."]));
    if (nq.length) {
      rn++; ws.getCell(`A${rn}`).value = "NOT QUOTED"; ws.getCell(`A${rn}`).font = F({ bold: true, color: { argb: "FF5D6B60" } }); rn++;
      nq.forEach(x => { const row = ws.getRow(rn++); row.getCell(3).value = x[0]; row.getCell(8).value = x[1]; row.getCell(11).value = x[2]; [3, 8, 11].forEach(i => { row.getCell(i).font = F({ color: { argb: "FF8C8C8C" } }); row.getCell(i).alignment = { wrapText: true, vertical: "top" }; }); });
    }
    expandSheet(wb, F, B, FILL, FG);
    return wb.xlsx.writeBuffer();
  }
  /* every client line, in the client's order, carrying its type's proposal */
  function expandRows() {
    const cr = typeof clientRows !== "undefined" ? clientRows : [], R = rowsAll().filter(r => HGlive(r.it) && !r.it.sub);
    if (!cr.length) return [];
    const byFx = new Map(); R.forEach(r => { const f = fixtures.findIndex(x => norm(x.sn || x.type_ref) === norm(r.it.parentSn || r.it.sn)); if (f >= 0) byFx.set(f, r); });
    return cr.map(c => { const fx = c.fx != null ? fixtures[c.fx] : null; const r = c.fx != null ? byFx.get(c.fx) : null;
      const why = !fx ? "Not consolidated – check" : fx.category === "exit" ? "Exit light – counted, not quoted" : fx.category === "other" ? "Not a light fitting – excluded" : !r ? "Not proposed" : "";
      return { c, fx, r, why }; });
  }
  window.HGexpandSheet = (...a) => expandSheet(...a);
  function expandSheet(wb, F, B, FILL, FG) {
    const E = expandRows(); if (!E.length) return;
    const ws = wb.addWorksheet("Client BOQ (all lines)", { views: [{ state: "frozen", ySplit: 4, showGridLines: false }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    [8, 10, 46, 16, 8, 7, 12, 20, 24, 30, 12, 44, 14].forEach((w, i) => ws.getColumn(i + 1).width = w);
    ws.getCell("A1").value = "CLIENT BOQ – ALL LINES WITH HANSAGREEN PROPOSAL"; ws.getCell("A1").font = F({ bold: true, size: 13, color: { argb: "FF2A6614" } });
    ws.getCell("A2").value = `${E.length} client lines in the client's order · each line carries the proposal approved for its type (see sheet 'Proposed products'). Internal use – no prices.`; ws.getCell("A2").font = F({ italic: true, size: 9, color: { argb: "FF5D6B60" } });
    const hd = ["Line", "Client ref", "Description (client)", "Area", "Qty", "Unit", "Type", "Model", "Model code", "Key spec / driver / extras", "Status", "Remark", "Client picture"];
    const hr = ws.getRow(4); hd.forEach((t, i) => { const c = hr.getCell(i + 1); c.value = t; c.font = F({ bold: true, color: { argb: "FFFFFFFF" } }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF357A1C" } }; c.border = B; c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; });
    let rn = 5;
    E.forEach((e, k) => { const it = e.r ? e.r.it : null, p = it && hasCode(it), L = e.r ? e.r.L : null;
      const q = parseFloat(String(e.c.qty).replace(/,/g, ""));
      const vals = [k + 1, e.c.sn, e.c.description, e.c.area, isNaN(q) ? e.c.qty : q, e.c.unit, e.fx ? (e.fx.type_ref || e.fx.sn) : "", p ? it.model : "", p ? it.model_no : "", p ? [keySpec(it), it.driver ? "Driver: " + it.driver : "", it.warranty, it.extra, (it.subs || []).length ? "Sub-items: " + it.subs.join("; ") : ""].filter(Boolean).join(" · ") : "", L ? LBL[L] : "", e.why || (e.r.act || "Complied – ready to propose.")];
      const row = ws.getRow(rn++);
      vals.forEach((v, i) => { const c = row.getCell(i + 1); c.value = v; c.border = B; c.font = F({ bold: i === 7, color: e.why ? { argb: "FF8C8C8C" } : undefined }); c.alignment = { vertical: "top", wrapText: true, horizontal: [0, 4, 5, 10].includes(i) ? "center" : "left" }; });
      if (e.c.img) { try { const id = wb.addImage({ base64: e.c.img, extension: "jpeg" }); ws.addImage(id, { tl: { col: 12.1, row: row.number - 0.9 }, ext: { width: 80, height: 60 } }); row.height = 50; } catch (er) {} }
      if (L) { const st = row.getCell(11); st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[L] } }; st.font = F({ bold: true, color: { argb: FG[L] } }); }
    });
  }
  $("qXlsx").onclick = async () => {
    if (!downloads) return qStatus("Downloads need the page opened inside Claude.", true);
    try { await downloads.save({ filename: fname("Proposed_Product_Sheet") + ".xlsx", data: new Blob([await buildExcel()]) }); qStatus("Proposed product sheet saved."); }
    catch (e) { qStatus("Could not save the sheet: " + e.message, true); }
  };

  /* ---------- spec sheets (from the DATABOOK, clearly labelled) ---------- */
  function sheetsHTML(idxs) {
    const items = (result && result.items) || window.HG_EXAMPLE.items;
    const seen = new Set(), pages = [];
    idxs.map(i => items[i]).filter(it => it && hasCode(it)).forEach(it => {
      const cat = findCat(it), key = cat ? cat.m : it.model;
      const usedIt = items.filter(x => hasCode(x) && (findCat(x)?.m || x.model) === key);
      if (seen.has(key)) return; seen.add(key);
      const fam = cat ? DATA.catalogue.filter(c => c.m === cat.m) : [];
      const img = cat && DATA.thumbs[cat.i] ? `<img src="data:image/jpeg;base64,${DATA.thumbs[cat.i]}" alt="">` : `<div class="noimg">${esc(key)}</div>`;
      const ds = dsFor(it);
      pages.push(`<section class="pg"><header><img class="logo" src="data:image/png;base64,${DATA.logo}" alt="Hansagreen"><div><div class="t">${esc(cat ? cat.t : it.product_type)}</div><h1>${esc(key)}</h1></div></header>
        <div class="grid"><div class="pic">${img}</div><table>
        <tr><th>Product type</th><td>${esc(cat ? cat.t : it.product_type)}</td></tr>
        <tr><th>Luminaire efficacy</th><td>${esc(it.efficacy || (cat && cat.e) || "")}</td></tr>
        <tr><th>IP rating</th><td>${esc(it.ip || (cat && cat.ip) || "")}</td></tr>
        <tr><th>Dimensions</th><td>${esc(it.size || (cat && cat.sz) || "")}</td></tr>
        ${cat && cat.ls ? `<tr><th>Light source</th><td>${esc(cat.ls)}</td></tr>` : ""}
        <tr><th>Available CCT</th><td>3000K / 4000K / 6500K</td></tr>
        ${webOf(it) ? `<tr><th>Product page</th><td><a href="${esc(webOf(it))}">${esc(webOf(it).replace("https://", ""))}</a></td></tr>` : ""}
        ${certsOf(key).length ? `<tr><th>Approvals</th><td>${certsOf(key).map(k => k === "ADQCC" ? "ADQCC approved" : "DarkSky approved").join(" · ")}</td></tr>` : ""}
        </table></div>
        <h2>Proposed in this tender</h2><table class="fam"><tr><th>Client ref</th><th>Qty</th><th>Model code</th><th>Power</th><th>Lumen output (calc.)</th><th>CCT</th></tr>
        ${usedIt.map(x => `<tr><td>${esc(refOf(x))}</td><td>${esc(qtyOf(x).q)} ${esc(x.unit || "")}</td><td class="mono">${esc(x.model_no)}</td><td>${esc(x.power || "")}</td><td>${esc(lmTxt(x))}</td><td>${esc(x.cct || "TBC")}</td></tr>`).join("")}</table>
        ${fam.length > 1 ? `<h2>Family range</h2><table class="fam"><tr><th>Model code</th><th>Power</th><th>Efficacy</th><th>IP</th><th>Size</th></tr>${fam.map(c => `<tr><td class="mono">${esc(c.c)}</td><td>${esc(c.p)}</td><td>${esc(c.e)}</td><td>${esc(c.ip)}</td><td>${esc(c.sz)}</td></tr>`).join("")}</table>` : ""}
        <p class="note">${ds ? `Factory datasheet in library: ${esc(ds.file || "")}. ` : ""}Summary generated from the Hansagreen DATABOOK. Lumen output is calculated as power × catalogue efficacy. Photometric data, CRI, UGR, IK, beam angle and emergency data are as per the factory datasheet.${certsOf(key).length ? " Approvals as listed on hansagreen.com." : ""}</p>
        <footer><b>Hansa Green Trading LLC</b> · Office 209, Atrium Building, Sheikh Zayed Rd, Al Wasl, Dubai, UAE · Manufacturing: Hamriyah Free Zone, Sharjah (UAE) · Zamil Industrial City, Riyadh (KSA) · AMRL Hitech City SEZ, Tamil Nadu (India) · sales@hansagreen.com · hansagreen.com</footer></section>`);
    });
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Spec sheets – ${esc($("project").value || "")}</title><style>
      body{font:12px/1.45 Arial,sans-serif;color:#18221a;margin:0;background:#f1f5ee}
      .pg{background:#fff;max-width:780px;margin:18px auto;padding:28px 34px;border-radius:8px;page-break-after:always}
      header{display:flex;align-items:center;gap:16px;border-bottom:3px solid #93bc42;padding-bottom:12px;margin-bottom:16px}
      .logo{height:40px} .t{font-size:11px;font-weight:700;letter-spacing:.06em;color:#2a6614;text-transform:uppercase} h1{margin:2px 0 0;font-size:24px}
      .grid{display:grid;grid-template-columns:240px 1fr;gap:20px;align-items:start}
      .pic{border:1px solid #e1e7dc;border-radius:8px;display:grid;place-items:center;min-height:200px} .pic img{max-width:92%;max-height:220px}
      .noimg{color:#9aa79c;font-weight:700} table{border-collapse:collapse;width:100%} th,td{border-bottom:1px solid #e1e7dc;padding:6px 8px;text-align:left;vertical-align:top}
      th{color:#5d6b60;font-weight:600;width:42%} .fam th{background:#f1f5ee;width:auto} .mono{font-family:Consolas,monospace}
      h2{font-size:13px;margin:18px 0 6px;color:#2a6614} small{color:#5d6b60} .note{margin-top:18px;font-size:10.5px;color:#5d6b60;border-top:1px solid #e1e7dc;padding-top:8px}
      footer{margin-top:10px;font-size:9.5px;color:#5d6b60;border-top:3px solid #93bc42;padding-top:8px}
      @media print{body{background:#fff}.pg{margin:0;border-radius:0;max-width:none}}</style></head><body>${pages.join("") || "<p>No products.</p>"}</body></html>`;
  }
  async function saveSheets(idxs) {
    if (!downloads) return qStatus("Downloads need the page opened inside Claude.", true);
    const items = (result && result.items) || window.HG_EXAMPLE.items;
    const name = idxs.length === 1 ? fname("Spec_" + (items[idxs[0]].model || "sheet")) : fname("Spec_Sheets");
    try { await downloads.save({ filename: name + ".html", data: sheetsHTML(idxs) }); qStatus("Spec sheet saved – open it and use Print → Save as PDF to attach."); }
    catch (e) { qStatus("Could not save: " + e.message, true); }
  }
  window.HGQuote = { webOf, renderQuote, light, action, sheetsHTML, tsv, certsOf, CERTS, CERT_SRC };
})();

/* ---------- picture picker (25 Nov): choose another Hansagreen picture or upload one for this line ---------- */
// team picture library: pictures uploaded for a product are kept for everyone and offered on every line of that product (25 Nov 2026)
let PICS = null, GAL = null;
// product gallery from our datasheets / website (gallery.json: { MODEL: [base64 jpeg, …] }) – loaded once
try { fetch("gallery.json?v=20261126").then(r => r.ok ? r.json() : {}).then(g => { GAL = g || {}; }).catch(() => { GAL = {}; }); } catch (e) { GAL = {}; }
function picsLoad() { if (PICS || typeof db === "undefined" || !db) return; PICS = {};
  try { db.collection("pics").limit(800).onSnapshot(s => { PICS = {}; s.docs.forEach(d => { const x = d.data(); if (x && x.m && x.img) (PICS[String(x.m).toUpperCase()] = PICS[String(x.m).toUpperCase()] || []).push({ id: d.id, ...x }); }); }, () => {}); } catch (e) {} }
function openImgPick(i) {
  const it = result && result.items[i]; if (!it) return; picsLoad();
  const cur = findCat(it), type = cur ? cur.t : String(it.product_type || ""), seen = new Set(), pics = [];
  const add = (c, grp) => { const t = DATA.thumbs[c.i]; if (!t || seen.has(t.length + t.slice(-120))) return; seen.add(t.length + t.slice(-120)); pics.push({ i: c.i, t, grp, name: `${c.m} ${c.p || ""}`.trim() }); };
  if (cur) add(cur, "This product");
  ((GAL || {})[String(it.model || "").toUpperCase()] || []).forEach(t => { if (!seen.has(t.length + t.slice(-120))) { seen.add(t.length + t.slice(-120)); pics.push({ up: t, t, grp: "Product picture", name: `${it.model} – view ${pics.length + 1}` }); } });
  ((PICS || {})[String(it.model || "").toUpperCase()] || []).forEach(p => { if (!seen.has(p.img.length + p.img.slice(-120))) { seen.add(p.img.length + p.img.slice(-120)); pics.push({ up: p.img, t: p.img, grp: "Team picture", name: `${it.model} – team picture` }); } });
  DATA.catalogue.filter(c => cur && c.m === cur.m).forEach(c => add(c, "This product"));
  // only pictures of the chosen product (Manu, 26 Nov 2026) – DATABOOK, product gallery and team pictures
  let dlg = document.getElementById("imgPickDlg"); if (dlg) dlg.remove();
  dlg = document.createElement("div"); dlg.id = "imgPickDlg"; dlg.className = "ipk";
  dlg.innerHTML = `<div class="ipk-box" role="dialog" aria-label="Choose picture"><div class="ipk-h"><b>Picture for line ${esc(String(it.ref || i + 1))}</b><button class="btn ghost small" data-x>Close</button></div>
    <div class="ipk-sub">${esc(modelLabel(it))} – used in the product sheet, proposal, Excel and quotation.</div>
    <div class="ipk-grid">${pics.map((p, k) => `<button class="ipk-it${(it.imgCat === p.i && imgPicked(it)) ? " on" : ""}" data-k="${k}" title="${esc(p.name)}"><img src="data:image/jpeg;base64,${p.t}" alt=""><span>${esc(p.grp === "This product" ? p.name : p.name)}</span></button>`).join("")}</div>
    <div class="ipk-f"><label class="btn small">Upload picture(s)<input type="file" accept="image/*" multiple hidden data-up></label><label class="ipk-sh"><input type="checkbox" data-share checked> keep for everyone on ${esc(it.model || "this product")}</label>${imgPicked(it) ? `<button class="btn ghost small" data-reset>Use default picture</button>` : ""}</div></div>`;
  document.body.appendChild(dlg);
  const done = () => { dlg.remove(); try { saveDraft(); saveSoon(); } catch (e) {} render(); };
  const key = `${it.model}|${it.model_no}`;
  dlg.onclick = e => { if (e.target === dlg || e.target.closest("[data-x]")) dlg.remove(); };
  dlg.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const p = pics[+b.dataset.k]; if (p.up) { it.imgData = p.up; delete it.imgCat; } else { delete it.imgData; it.imgCat = p.i; } it.imgFor = key; done(); });
  const rs = dlg.querySelector("[data-reset]"); if (rs) rs.onclick = () => { delete it.imgData; delete it.imgCat; delete it.imgFor; done(); };
  const shrink = f => new Promise(res => { const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { const s = Math.min(1, 300 / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url); res(cv.toDataURL("image/jpeg", 0.82).split(",")[1]); };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); }; img.src = url; });
  dlg.querySelector("[data-up]").onchange = async e => { const fs = [...e.target.files]; if (!fs.length) return; const share = dlg.querySelector("[data-share]").checked; let first = null;
    for (const f of fs) { const b64 = await shrink(f); if (!b64) continue; if (!first) first = b64;
      if (share && typeof db !== "undefined" && db) { try { await db.doc("pics/" + String(it.model).toUpperCase().replace(/[^A-Z0-9]+/g, "_") + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)).set({ m: String(it.model).toUpperCase(), img: b64, by: (typeof uid !== "undefined" && uid) || "", at: new Date().toISOString() }); } catch (er) { console.warn(er); } } }
    if (!first) { alert("This picture could not be read."); return; }
    it.imgData = first; delete it.imgCat; it.imgFor = key; done(); };
}
/* proposal preview follows every change in the product sheet */
(function () { const r0 = window.render; window.render = function () { const out = r0.apply(this, arguments); try { refreshPreviewSoon(); } catch (e) {} return out; }; })();

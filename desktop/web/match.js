/* Hansagreen Lighting Intelligence – matching, compliance and emergency module.
   Pure logic, no DOM, no AI calls: deterministic filtering, ranking and verification.
   The AI only (1) turns BOQ text into a structured requirement and (2) chooses among the
   candidates ranked here. Every product code and value shown comes from the catalogue
   or from an uploaded datasheet; anything without evidence is "To Confirm". */
(function (root) {
  "use strict";

  /* ---------- fixture-type taxonomy → catalogue types ---------- */
  const TYPES = {
    downlight_recessed: { primary: ["LED Recessed Downlight"], alt: ["LED Recessed Spotlight", "LED Gimbal Light", "LED 60x60 Panel Light"], mount: "recessed" },     // "panel light 18W" with no size can be either (Manu, 30 Nov 2026)
    downlight_surface: { primary: ["LED Surface Downlight"], alt: ["LED Pendant Downlight", "LED Bulkhead Light"], mount: "surface" },
    downlight_pendant: { primary: ["LED Pendant Downlight"], alt: ["LED Surface Downlight", "LED Pendant Ring Light"], mount: "pendant" },
    spotlight_recessed: { primary: ["LED Recessed Spotlight", "LED Gimbal Light"], alt: ["LED Recessed Downlight"], mount: "recessed" },
    panel_600x600: { primary: ["LED 60x60 Panel Light"], alt: ["LED Recessed Downlight"], mount: "recessed" },
    panel_300x1200: { primary: ["LED 30x120 Panel Light"], alt: ["LED 60x120 Panel Light"], mount: "recessed" },
    panel_600x1200: { primary: ["LED 60x120 Panel Light"], alt: ["LED 30x120 Panel Light"], mount: "recessed" },
    panel_150x1200: { primary: ["LED 15x120 Panel Light"], alt: ["LED 20x120 Panel Light", "LED 30x120 Panel Light"], mount: "recessed" },
    panel_200x1200: { primary: ["LED 20x120 Panel Light"], alt: ["LED 15x120 Panel Light", "LED 30x120 Panel Light"], mount: "recessed" },
    linear_weatherproof: { primary: ["LED Weatherproof Light"], alt: ["LED Vandal Proof Light"], mount: "surface" },
    linear_vandal: { primary: ["LED Vandal Proof Light"], alt: ["LED Weatherproof Light"], mount: "surface" },
    linear_recessed: { primary: ["LED Linear Recessed Light"], alt: [], mount: "recessed" },
    linear_pendant: { primary: ["LED Linear Pendant Light"], alt: ["LED Pendant Ring Light"], mount: "pendant" },
    linear_wall: { primary: ["LED Linear Wall Light"], alt: ["LED Wall Light"], mount: "wall" },
    bulkhead: { primary: ["LED Bulkhead Light"], alt: ["LED Wall Light"], mount: "surface" },
    floodlight: { primary: ["LED Flood Light"], alt: ["LED Façade Light", "LED Pendant Ring Light"], mount: "bracket" },       // spike / projector lights: CORVUS (façade family) is quoted as well
    street: { primary: ["LED Street Light"], alt: ["LED Column Light", "LED Solar Street Light"], mount: "pole" },
    solar_street: { primary: ["LED Solar Street Light"], alt: ["LED Street Light"], mount: "pole" },
    post_top: { primary: ["LED Pole Top Light"], alt: [], mount: "pole" },
    bollard: { primary: ["LED Bollard Light", "LED Column Light"], alt: ["LED Garden Reed Light"], mount: "ground" },
    inground: { primary: ["LED Inground Light"], alt: [], mount: "inground" },
    highbay: { primary: ["LED Highbay Light", "LED Linear Highbay Light"], alt: [], mount: "suspended" },
    canopy: { primary: ["LED Canopy Light", "LED Linear Canopy Light"], alt: [], mount: "recessed" },
    wall: { primary: ["LED Wall Light", "LED Adjustable Wall Light"], alt: ["LED Bulkhead Light", "LED Boundary Wall Light", "LED Ramp Light"], mount: "wall" },
    boundary_wall: { primary: ["LED Boundary Wall Light"], alt: ["LED Wall Light"], mount: "wall" },
    facade: { primary: ["LED Façade Light", "LED Linear Façade Light"], alt: [], mount: "wall" },
    track: { primary: ["LED Track Mounted Light"], alt: [], mount: "track" },
    magnetic_track: { primary: ["LED Magnetic Track Mounted Light"], alt: [], mount: "track" },      // only when the BOQ asks for a magnetic (low-voltage) track system
    strip: { primary: ["LED Strip Light", "COB Strip Light"], alt: [], mount: "profile" },          // never neon for a strip line (colleague feedback 21 Nov 2026)
    neon: { primary: ["Neon Flex LED Strip Light"], alt: ["LED Strip Light", "COB Strip Light"], mount: "profile" },
    mirror: { primary: ["LED Mirror Light"], alt: [], mount: "wall" },
    tunnel: { primary: ["LED Tunnel Light"], alt: ["LED Flood Light"], mount: "surface" },
    step_ramp: { primary: ["LED Ramp Light"], alt: ["LED Handrail Light", "LED Inground Light"], mount: "recessed" },
  };
  const TYPE_KEYS = Object.keys(TYPES);
  const MOUNT_OF_TYPE = t => /Recessed|Panel|Inground|Ramp/i.test(t) ? "recessed" : /Surface|Bulkhead|Weatherproof|Vandal|Tunnel/i.test(t) ? "surface" : /Pendant/i.test(t) ? "pendant"
    : /Track/i.test(t) ? "track" : /Wall|Façade|Mirror/i.test(t) ? "wall" : /Street|Pole/i.test(t) ? "pole" : /Flood/i.test(t) ? "bracket" : /Bollard|Column/i.test(t) ? "ground"
    : /Highbay/i.test(t) ? "suspended" : /Canopy/i.test(t) ? "recessed" : /Strip|Neon|COB/i.test(t) ? "profile" : /Gimbal|Spot/i.test(t) ? "recessed" : "";
  const MOUNT_EQUIV = { surface: ["surface", "ceiling", "wall"], wall: ["wall", "surface"], recessed: ["recessed"], pendant: ["pendant", "suspended"], suspended: ["suspended", "pendant"],
    pole: ["pole", "post"], bracket: ["bracket", "pole", "wall", "surface"], ground: ["ground", "floor"], inground: ["inground", "recessed", "floor"], track: ["track"], profile: ["profile", "surface", "recessed"] };
  const CCT_AVAILABLE = [2700, 3000, 4000, 5000, 6000, 6500];   // 2700/5000/6000K on request (Lighting Design, 22 Nov 2026)
  const CONTROLS = ["On/Off", "Phase Dimmable", "Triac Dimmable", "DALI Dimmable", "1-10V Dimmable"];

  /* ---------- helpers ---------- */
  const N = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const num = s => { const m = String(s ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  // "2x8W" -> 16, "1x15W" -> 15, "40W/m" -> 40
  const pw = s => { const m = String(s ?? "").match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*W/i); return m ? +m[1] * +m[2] : num(s); };
  const has = v => v !== undefined && v !== null && v !== "" && !(typeof v === "number" && isNaN(v));
  function effRange(e) { const m = String(e || "").match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/); if (m) return [+m[1], +m[2]]; const v = num(e); return isNaN(v) ? null : [v, v]; }
  const ipDigits = ip => { const m = String(ip || "").match(/IP\s?(\d)(\d)/i); return m ? [+m[1], +m[2]] : null; };
  const ipOK = (off, req) => off && req && off[0] >= req[0] && off[1] >= req[1];
  function parseSize(sz) {
    const s = String(sz || "").replace(/Ø/g, "").replace(/\s+/g, "");
    const o = {}; const re = /([LWHDC])(\d+(?:\.\d+)?)(?:x(\d+(?:\.\d+)?)(?![LWHDC\d]))?/gi; let m;
    while ((m = re.exec(s))) { const k = m[1].toUpperCase(); if (!o[k]) { o[k] = +m[2]; if (m[3] && k === "C") o.C2 = +m[3]; } }
    return o;
  }
  const fmtLm = r => r ? `${Math.round(r[0] / 10) * 10 === Math.round(r[1] / 10) * 10 ? (Math.round(r[0] / 10) * 10).toLocaleString("en-US") : (Math.round(r[0] / 10) * 10).toLocaleString("en-US") + "–" + (Math.round(r[1] / 10) * 10).toLocaleString("en-US")} lm` : "";

  /* ---------- catalogue families ---------- */
  let FAM = null, CAT = null;
  // house efficacy (Manu, 25 Nov 2026): downlights & recessed spotlights 80–100, LUMIBROOK 110–120, SUPREMO 100–110; everything else as the DATABOOK
  function houseEff(c) {
    const t = String(c.t || ""), md = String(c.m || "").toUpperCase();
    if (/^LUMIBROOK/.test(md)) return "110-120lm/W";
    if (/^SUPREMO/.test(md)) return "100-110lm/W";
    if (/Downlight|Recessed Spotlight/i.test(t)) return "80-100lm/W";
    return c.e;
  }
  function init(catalogue) {
    CAT = catalogue; const by = new Map();
    for (const c of catalogue) { if (!c.e0) c.e0 = c.e; c.e = houseEff({ ...c, e: c.e0 });
      const key = c.t + "|" + c.m; if (!by.has(key)) by.set(key, { type: c.t, model: c.m, members: [] });
      by.get(key).members.push({ ...c, w: pw(c.p), eff: effRange(c.e), ipd: ipDigits(c.ip), size: parseSize(c.sz) });
    }
    FAM = [...by.values()].map(f => { f.members.sort((a, b) => a.w - b.w); f.wMin = f.members[0].w; f.wMax = f.members[f.members.length - 1].w; f.wMaxList = Math.max(0, ...f.members.map(x => x.lx || 0)); f.perM = f.members.some(m => /\/\s*m/i.test(m.p));
      const X = FAMX[f.model]; if (X) { if (X.max) { f.wMaxList = X.max; if (X.max < f.wMax) { f.members = f.members.filter(m => m.w <= X.max) ; f.wMax = f.members.length ? f.members[f.members.length - 1].w : f.wMax; } } if (X.min) f.wMinX = X.min; }
      return f; });
    return FAM.length;
  }
  // hint {model, types}: several products share a code (e.g. SPL-PR-12-RD = EXCELLENTO GRANDEUR RD and CLASSIC RD) – prefer the matching model / fixture type
  const findByCode = (code, hint) => { const s = N(code).replace(/(3000|4000|6500|XXXX)K$/, ""); if (!s) return null; const hits = [];
    for (const f of FAM) for (const m of f.members) { const c = N(m.c).replace(/XXXXK$/, ""); if (c === s) hits.unshift({ fam: f, mem: m, exact: 1 }); else if (s.startsWith(c)) hits.push({ fam: f, mem: m, exact: 0 }); }
    if (!hits.length) return null; const ex = hits.filter(h => h.exact); const pool = ex.length ? ex : hits;
    if (pool.length > 1 && hint) { const byM = hint.model && pool.find(h => N(h.fam.model) === N(hint.model)); if (byM) return byM; const byT = hint.types && pool.find(h => hint.types.includes(h.fam.type)); if (byT) return byT; }
    return pool[0]; };


  /* ---------- Hansagreen's own sent quotations (what engineers actually proposed before) ---------- */
  let QH = null, QF = null;
  const QFIX = s => N(s).replace("QUADRILLA", "QUADRILA").replace("CORRILO", "CORILLO");
  // reference quotation: the user picks one of our quotations (or uploads one) and the platform proposes the same products where they fit
  let REF = null;
  function setRef(lines, label) {
    if (!lines || !lines.length) { REF = null; return 0; }
    const models = FAM ? [...new Set(FAM.map(f => f.model))].sort((a, b) => N(b).length - N(a).length) : [];
    const out = [];
    for (const l of lines) {
      const txt = QFIX(l.m || l.text || ""); const fm = l.m ? models.find(m => txt.startsWith(QFIX(m))) : models.find(m => txt.includes(QFIX(m)));
      if (!fm) continue;
      const w = parseFloat(String(l.w || "").replace(/[^\d.]/g, "")) || (String(l.text || "").match(/(\d+(?:\.\d+)?)\s*W\b/i) || [])[1] || null;
      out.push({ m: fm, w: w ? +w : null, f: l.f || "", ip: l.ip || "" });
    }
    REF = out.length ? { label: label || "reference quotation", lines: out } : null;
    return out.length;
  }
  // ADQCC tender ticked: prefer products on our ADQCC list (Lighting Design, 24 Nov 2026)
  // shared rules made from colleagues' corrections ("Make this a rule"): same kind of line → that product family (Lighting Design, 24 Nov 2026)
  let RULES = [];
  function setRules(list) { RULES = Array.isArray(list) ? list.filter(r => r && r.m && r.t) : []; }
  const ipBand = ip => { const d = ipDigits(ip); return d && d[0] >= 5 ? "hi" : "lo"; };
  function ruleHit(fam, req) {
    for (const r of RULES) {
      if (r.t !== req.fixture_type || r.m !== fam.model) continue;
      if (r.ip && r.ip !== ipBand(req.ip)) continue;
      if (r.kw && r.kw.length && !r.kw.every(k => String(req.raw || "").toLowerCase().includes(String(k).toLowerCase()))) continue;
      return r;
    }
    return null;
  }
  let ADQSET = null;
  const OUTDOOR_TYPES = /street|flood|bollard|inground|in_ground|garden|facade|landscape|tunnel|post_top|pole|spike|wall_washer_out|high_mast|area/;
  const OUT_LINE = /\b(outdoor|external|exterior|outside|fa[cç]ade|landscape|garden|street|road|parking|car ?park|boundary|perimeter|pool|podium|plaza|pathway|walkway|bollard|flood|pole|in-?ground|site lighting|roof ?top|terrace|balcony|canopy|gate)\b/i;
  function setAdq(list) { ADQSET = list && list.length ? new Set(list.map(x => String(x).toUpperCase())) : null; }
  function refBonus(fam, req, w) {
    if (!REF) return null;
    const hits = REF.lines.filter(r => r.m === fam.model || (fam.model.startsWith(r.m + " ") && r.m.length > 3)); if (!hits.length) return null;
    let b = 18; const same = hits.filter(r => r.f && r.f === req.fixture_type);
    if (same.length) b += 14;
    const ww = (same.length ? same : hits).map(r => r.w).filter(Boolean);
    if (w && ww.some(x => Math.abs(x - w) / Math.max(x, w) <= 0.3)) b += 6;
    return b;
  }
  let USE_QH = false;
  function initQuotes(q) { QH = q && Array.isArray(q.lines) ? q : null; QF = null; return QH ? QH.lines.length : 0; }
  function quoteIndex() {
    if (QF || !QH || !FAM) return QF;
    QF = new Map();
    const models = [...new Set(FAM.map(f => f.model))].sort((a, b) => N(b).length - N(a).length);
    const accBy = new Map();
    for (const l of QH.lines) if (l.acc) { const k = l.q + "|" + String(l.n).split(".")[0]; if (!accBy.has(k)) accBy.set(k, []); accBy.get(k).push(l.ac || l.m); }
    for (const l of QH.lines) {
      if (l.acc || !l.m) continue;
      const k = QFIX(l.m); let fm = models.find(m => k.startsWith(QFIX(m)));
      if (!fm) continue;
      const ipv = String(l.ip || "").toUpperCase().replace(/\s/g, ""); if (ipv && models.includes(fm + " " + ipv)) fm = fm + " " + ipv;     // e.g. STRIPOSE quoted in IP65 → STRIPOSE IP65
      l._acc = accBy.get(l.q + "|" + String(l.n).split(".")[0]) || [];
      if (!QF.has(fm)) QF.set(fm, []); QF.get(fm).push(l);
    }
    return QF;
  }
  const QW = s => { const v = num(s); return isNaN(v) ? null : v; };
  /* months since a quotation (from its number, e.g. HGT-QOT-NOV-26-0040) – recent quotations weigh more */
  const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  function qAge(q) { const m = String(q).match(/-(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*-(\d\d)-/); if (!m) return 99; const d = new Date(); return (d.getFullYear() - 2000 - +m[2]) * 12 + d.getMonth() - MON[m[1]]; }
  /* past quotation lines of this family for this kind of fixture */
  function quoteSupport(fam, req, w) {
    const idx = quoteIndex(); if (!idx) return null;
    const all = idx.get(fam.model) || []; if (!all.length) return null;
    const td = TYPES[req.fixture_type] || { primary: [], alt: [] };
    const same = all.filter(l => l.f === req.fixture_type || (l.f && TYPES[l.f] && TYPES[l.f].primary.some(t => td.primary.includes(t))));
    if (!same.length) return null;
    const rip = ipDigits(req.ip);
    const close = same.filter(l => { const lw = QW(l.w); const ipok = !rip || ipOK(ipDigits(l.ip), rip); return ipok && lw && w && Math.abs(lw - w) <= Math.max(2, w * 0.2); });
    const pickFrom = (close.length ? close : same);
    const ex = pickFrom[pickFrom.length - 1];
    const acc = {}; for (const l of same) for (const a of l._acc || []) { const k = a.replace(/\s+/g, " ").trim(); if (k === "Accessory") continue; acc[k] = (acc[k] || 0) + 1; }
    const qs = [...new Set(same.map(l => l.q))], quotes = qs.length;
    const recent = qs.filter(q => qAge(q) <= 1).length, own = qs.filter(q => ((QH.quotes || {})[q] || [])[2] === "own").length;
    return { n: same.length, quotes, recent, own, close: close.length, ex: { q: ex.q, r: ex.r || "", t: ex.t || "", w: ex.w || "", ip: ex.ip || "", cct: ex.cct || "", ctl: ex.ctl || "", war: ex.war || "" },
      acc: Object.entries(acc).filter(x => x[1] >= Math.max(2, same.length * 0.2)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]) };
  }
  function quoteLines() { return QH ? QH.lines : []; }
  function quoteInfo() { return QH ? { quotes: Object.keys(QH.quotes || {}).length, lines: QH.lines.length, built: QH.built || "", meta: QH.quotes || {} } : null; }

  /* ---------- house standards: what Hansagreen engineers quote for each kind of line (from 225 sent quotations + Manu's rules) ---------- */
  /* ---------- Manu's product guide (29 Nov 2026): what each family is for and which one comes first ---------- */
  // family wattage ranges beyond the DATABOOK bodies (customised on the largest body), fixed-wattage families, and bodies used for lower wattages
  const FAMX = { "MAGNOR RD": { max: 40 }, "CORILLO DC": { max: 40 }, "CORILLO CB": { max: 30 }, "LAUREL": { max: 40 }, "STEFANO": { max: 45 }, "ROOKIE AQUA II": { max: 100, min: 6, body: 30 },
    "EXCELLENTO CLASSIC RD": { body: 24, min: 6 }, "EXCELLENTO CLASSIC SQ": { body: 24, min: 6 }, "SLIM ROOK": { max: 15, min: 10 }, "SOLACE SOLID": { min: 7 }, "TECO": { max: 80 }, "SPLASH L 1000": { max: 40 },
    "NEGOZIO WASHER": { max: 36 }, "ORBITER SURFACE": { max: 40 }, "PETRA DC1": { max: 20 },
    // bollards (Manu, 30 Nov 2026): BOLLAX 360 up to 15W; the other bollards up to 20W
    "BOLLAX 360": { max: 15 }, ...Object.fromEntries(["BOLLAX CON", "BOLLAX CT", "BOLLAX F", "BOLLAX G", "BOLLAX L", "BOLLAX MR", "BOLLAX ST", "BOLLAX T", "BOLLAX U", "BOLLAX Z", "BOLLAX RD TD", "BOLLAX C"].map(m => [m, { max: 20 }])) };
  const FIXED_W = /^(MAGTEC|MAGLINE|MAGNETO|MAGDOT)/;     // magnetic track lights: wattage can't be changed – nearest product-list wattage
  const WTY_OVR = { "LINAC E": "3 Years Warranty", "LINAC F": "3 Years Warranty" };
  /* product areas (Manu, 30 Nov 2026): indoor / outdoor building / landscape / street & area – a line is proposed from its own area */
  function famArea(type) {
    const t = String(type || "");
    if (/Street|Solar|Flood|Pole Top|Tunnel/i.test(t)) return "street";
    if (/Inground|Bollard|Column|Garden|Handrail|Ramp|Façade Light$|Facade Light$/i.test(t)) return "landscape";
    if (/Bulkhead|Wall Light|Boundary|Canopy|Weatherproof|Vandal|Linear Façade|Linear Facade/i.test(t)) return "outdoor";
    if (/Highbay/i.test(t)) return "industrial";
    return "indoor";     // downlights, spots, gimbals, panels, track, magnetic, linear, strip, neon, mirror, pendants
  }
  const IN_LINE = /\b(office|corridor|lobby|reception|room|bed ?room|living|kitchen|toilet|washroom|bath|wc|pantry|meeting|conference|retail|shop|showroom|restaurant|cafe|gym|clinic|ward|classroom|hall|majlis|store ?room|lift|false ceiling|gypsum|indoor|interior)\b/i;
  const LAND_LINE = /\b(landscape|garden|lawn|planter|tree|palm|shrub|pathway|walkway|park|pool|fountain|water feature|step|ramp|bollard|in-?ground|softscape|hardscape)\b/i;
  const STREET_LINE = /\b(street|road|highway|car ?park|parking|stadium|sports?|court|pitch|field|high ?mast|yard|perimeter|security|area lighting|site lighting|pole)\b/i;
  function lineArea(req) {
    const s = `${req.raw || ""} ${req.area || ""} ${req.location || ""}`;
    const t = req.fixture_type || "";
    if (/^(street|solar_street|floodlight|post_top|tunnel)$/.test(t) || STREET_LINE.test(s) && !IN_LINE.test(s)) return "street";
    if (/^(inground|bollard|step_ramp)$/.test(t) || LAND_LINE.test(s) && !IN_LINE.test(s)) return "landscape";
    if (OUT_LINE.test(s) && !IN_LINE.test(s)) return "outdoor";
    if (IN_LINE.test(s)) return "indoor";
    return "";
  }
  function areaBonus(req, type) {
    const la = lineArea(req), fa = famArea(type); if (!la) return 0;
    if (la === fa) return 6;
    if (la === "indoor") return fa === "street" || fa === "landscape" ? -30 : fa === "outdoor" ? (/Bulkhead|Weatherproof/i.test(type) ? 0 : -10) : 0;     // bulkheads / battens are used in staircases, car parks etc.
    if (la === "landscape") return fa === "indoor" ? (/Strip|Neon|Linear/i.test(type) ? -4 : -24) : fa === "street" ? (/Flood|Pole Top/i.test(type) ? 0 : -10) : 0;
    if (la === "street") return fa === "indoor" ? -30 : fa === "landscape" ? (/Column/i.test(type) ? 0 : -6) : 0;
    if (la === "outdoor") return fa === "indoor" ? (/Strip|Neon|Linear|Surface Downlight/i.test(type) ? -2 : -16) : 0;     // outdoor ceilings (balconies, canopies) use IP65 surface downlights
    return 0;
  }
  // height asked for a bollard / column / pole light, in mm (H800, 1.5 m, 4 m pole …)
  function bollardH(req) {
    const H = req.dims && req.dims.H; if (H) return H;
    const s = String(req.raw || "").toLowerCase(), m = s.match(/(\d+(?:\.\d+)?)\s*(mm|m|mtr|meter|metre)s?\b\s*(high|height|tall|h\b|pole|column|mast)?/) || s.match(/\bh\s*(\d{3,4})\b/);
    if (!m) return null; const v = parseFloat(m[1]); if (m[0].startsWith("h")) return v;
    if (!/high|height|tall|pole|column|mast|bollard/.test(s)) return null;
    return /mm/.test(m[2] || "") ? v : v <= 20 ? v * 1000 : null;
  }
  const fType = model => { const f = (FAM || []).find(x => x.model === model); return f ? f.type : ""; };
  function guideBonus(req, model) {
    const roundAsked = /ø|⌀|\bdia\b|diameter|round|\bd\s?\d{2,3}\b/i.test(String(req.raw || "")) && !/square|\bsq\b/i.test(String(req.raw || ""));
    const m = N(model), raw = String(req.raw || "").toLowerCase(), t = req.fixture_type, w = req.watt ? req.watt.v : null, is = f => m.startsWith(N(f));
    const ip = ipDigits(req.ip), ip1 = ip ? Number(String(ip)[0]) : 0, D = (req.dims || {}).D, C = req.cutout && req.cutout.max;
    let b = 0;
    if (/^downlight_/.test(t) && /Panel Light/i.test(fType(model)) && !/panel/.test(raw)) return -40;
    if (/^panel/.test(t) && /Downlight/i.test(fType(model)) && (/60\s*x\s*60|600\s*x\s*600|595/.test(raw) || !/panel/.test(raw))) return -40;
    if (roundAsked && (/(^|\s)(SQ|SQ1|SQ2|SQUARE)(\s|$)/.test(String(model).toUpperCase()) || is("SPLASH SQ") || is("ROOKIE SQ"))) b -= 15;     // a round / Ø line never gets a square fitting
    // never / last choices
    if (is("CASTEL")) return -60;                                         // stock almost finished – don't quote
    // on hold (Manu, 30 Nov 2026): proposed only when the client or a colleague names them
    if (is("ARC HEMI") || is("ARC LID") || is("TUNNEL PRO") || is("LINAC F")) return -150;
    if (is("SILVER LINE") || is("DOTLUXE")) b -= 15;                       // rarely used
    if (is("FALCON DC")) return /solar/.test(raw) ? 20 : -30;              // FALCON DC for solar cases
    if (is("NEBULAX")) return /palm/.test(raw) ? 70 : -40;
    if (/palm/.test(raw) && /4 ?(heads?|x)|four/.test(raw)) b -= 15;                 // palm-tree light with 4 heads only
    if (is("CELESTIUM")) b += /petrol|fuel|adnoc|enoc|emarat|gas station|service station|canopy/.test(raw) ? (is("CELESTIUM L") || is("CELESTIUM MINI") ? 10 : 20) : -20;     // petrol-station canopies (ADNOC, ENOC …)
    if (is("STELLAR") || is("TRI OPTICS")) b -= 22;                        // last priority: only when nothing else fits (the diameter / wattage match can still win it)
    if (is("ECLIPSE")) b -= /tilt|small|mini/.test(raw) || (w && w > 20 && /adjust|tilt|swivel|aim/.test(raw)) ? 0 : 8;          // good range but usually no stock – small tilting spot only; adjustable → LUMINX first      // good range but usually no stock – small tilting spot only
    if (is("PELICAN")) b -= 12;                                           // only when the client asks for it (named products win anyway)
    if (is("FALCON S") || is("FALCON DC")) b -= 8;
    if (is("ARC HEMI") || is("ARC CASA") || is("ARC LID")) b -= 8;                           // pole top: ARC NEXA, ARC 7, ARC DOME
    if (is("AAKASH")) return /sky/.test(raw) ? 40 : -40;                  // sky-pattern diffuser only when asked
    if (/^downlight_|^spotlight_/.test(t) || /down ?light|spot/.test(raw)) {
      if (/trimless/.test(raw)) b += is("LUMINX TL") ? 30 : is("LUMINX") ? 8 : 0;
      if (/fixed/.test(raw) && (!w || w <= 18) && !/adjust|tilt/.test(raw)) b += /square|\bsq\b/.test(raw) ? (is("QUADRILA SQ") ? 28 : 0) : (is("QUADRILA RD") ? 28 : 0);
      if ((w && w <= 3) || (C && C <= 35) || /jewel/.test(raw)) b += is("TWISPOT") ? 35 : 0;
      if (/linear/.test(raw) && /spot|grill|grille/.test(raw) && !/adjust|tilt/.test(raw)) b += is("PEBBLE") ? 35 : 0;
      if (is("PEBBLE") && /adjust|tilt|swivel/.test(raw)) b -= 40;
      // spot light without "adjustable" → QUADRILA RD (fixed) (Manu, 30 Nov 2026)
      if (/spot/.test(raw) && !/down ?light|adjust|tilt|gimbal|trimless|linear|swivel|aim|rim/.test(raw) && !((req.dims || {}).D || req.cutout) && (!w || w <= 18)) b += is("QUADRILA RD") ? 14 : is("MERIT") ? -4 : 0;     // when a size is given, the nearest size decides
      // adjustable: LUMINX up to 20W, then ECLIPSE, then NEGOZIO BGX1
      if (/adjust|tilt|swivel|aim/.test(raw) && !/2 ?heads?|3 ?heads?|twin|triple|double/.test(raw)) b += (w && w > 20) ? (is("ECLIPSE") ? 16 : is("NEGOZIO BGX1") ? 10 : 0) : (is("LUMINX") ? 6 : 0);
      // text clues from the description: opal diffuser → CORILLO DC; COB / lens → LUMINX
      if (/^downlight_recessed/.test(t) && /\bcob\b|lens|reflector/.test(raw) && !/opal|diffus/.test(raw)) b += is("LUMINX") ? 10 : 0;
      { const d = req.dims || {}, mm = raw.match(/(\d{2,4})\s*[x×*]\s*(\d{2,3})/), L = d.L || (mm ? +mm[1] : 0), W = d.W || (mm ? +mm[2] : 0); if (L && W && L / W >= 2.5 && L <= 450 && /spot/.test(raw) && !/adjust|tilt/.test(raw)) b += is("PEBBLE") ? 35 : 0; }     // PEBBLE = fixed linear spot (not adjustable)     // long narrow recessed spot (e.g. 220x68) → PEBBLE
      if (/panel/.test(raw) && (!w || w < 30) && !/square|\bsq\b|60\s*x|30\s*x|120/.test(raw)) b += is("CORILLO DC") ? 12 : is("SUPREMO ECO") && !is("SUPREMO ECO BL") ? 22 : is("MAGNOR SQ") ? -10 : 0;     // small "panel light" downlight → CORILLO DC (no picture: SUPREMO ECO offered as option b)
      if (/panel/.test(raw) && /square|\bsq\b/.test(raw) && !/30\s*x|120/.test(raw)) b += is("SUPREMO ECO") && !is("SUPREMO ECO BL") ? 45 : is("MAGNOR SQ") ? -20 : 0;     // square panel → SUPREMO ECO 60x60
      if (/stage|entrance|lobby|big trim|large trim/.test(raw) && !ip1) b += is("STEFANO") ? 14 : 0;
      if (/office|corridor|deep|anti.?glare/.test(raw) && (!ip1 || ip1 <= 4)) b += is("LAUREL") ? 22 : 0;     // deep recessed, acrylic diffuser – offices and corridors
      if (/opal|diffus/.test(raw) && (!ip1 || ip1 <= 4)) b += is("MAGNOR") || is("CORILLO DC") ? 8 : is("EXCELLENTO GRANDEUR") ? -6 : 0;
      if (/frost|glass/.test(raw)) b += is("CORILLO CB") ? 12 : 0; else if (is("CORILLO CB")) b -= 8;     // CORILLO CB = centre frosted glass; plain downlights → LAUREL, MAGNOR, CORILLO DC, LUMINX
      if (/slim|panel ?type|ultra.?thin/.test(raw)) b += is("EXCELLENTO GRANDEUR") ? 10 : 0;
      if (/square|\bsq\b/.test(raw) && /twin|double|2 ?heads?|2 ?x/.test(raw)) b += is("MAGNOR SQ2") ? 30 : 0;
      else if (/square|\bsq\b/.test(raw) && !/fixed|adjust/.test(raw)) b += is("MAGNOR SQ1") ? 10 : 0;
      if (ip1 >= 5) b += is("PETRA CB") ? 12 : is("PETRA ECO") ? 6 : is("PETRA DC1") ? 2 : 0;     // IP65 downlights: PETRA CB, then PETRA ECO, then PETRA DC1
      if (/adjust|tilt/.test(raw) && /surface/.test(raw)) b += is("ORBITER SURFACE") ? 30 : 0;
    }
    if ((t === "downlight_surface" || t === "bulkhead") && /balcon|canopy|terrace|outdoor|external|porch|staircase/.test(raw)) b += is("ROOKIE AQUA II") ? 14 : is("SOLACE SOLID") ? 10 : is("SOLACE") ? 8 : is("COMPASS") ? -6 : is("ROOKIE AQUA") ? -6 : 0;     // balcony: ROOKIE AQUA II, then SOLACE SOLID / SOLACE
    if (t === "downlight_surface" || t === "downlight_pendant" || /cylind/.test(raw)) {
      if (/suspend|pendant|hang/.test(raw) && /cylind|round|surface/.test(raw)) b += is("ROOKIE AQUA II") ? 30 : 0;        // suspended cylinder → ROOKIE AQUA II with 1 m / 2 m kit
      else if (/cylind|surface/.test(raw) && !/square|slim|panel/.test(raw)) b += is("ROOKIE AQUA II") ? 12 : is("ROOKIE AQUA") ? -4 : 0;    // ROOKIE AQUA II first – also indoors
      if (/slim|panel/.test(raw) && (!ip1 || ip1 <= 4)) b += /square|\bsq\b/.test(raw) ? (is("EXCELLENTO CLASSIC SQ") ? 20 : 0) : (is("EXCELLENTO CLASSIC RD") ? 20 : 0);
      if (/adjust|tilt|aim/.test(raw)) b += is("ORBITER SURFACE") ? 30 : 0;
    }
    if (/^panel/.test(t) && /round|ø|\bdia\b|circular/.test(raw) && !/\d{2,3}\s*[x×*]\s*\d{2,4}/.test(raw)) b += is("CORILLO DC") ? 45 : 0;     // round panel light → CORILLO DC
    if (/^panel/.test(t) && /panel/.test(raw) && !/round|square|\bsq\b|ø|\d{2,3}\s*[x×*]\s*\d{2,4}/.test(raw) && (!w || w < 30)) b += is("CORILLO DC") ? 20 : 0;     // small panel, no size: CORILLO DC offered too
    if (/^panel/.test(t)) { if (/reflector|louv/.test(raw)) b += is("CIELO 2LF") ? 34 : is("CIELO") ? 20 : 0; }     // reflector panel → CIELO 2LF (30 / 40W)
    if (t === "neon") { const s = /20\s*[x×*]\s*30|30\s*[x×*]\s*20|2030/.test(raw) ? "2030" : /16\s*[x×*]\s*16|1616/.test(raw) ? "1616" : "";
      const sized = is("NEON FLEX 1616") || is("NEON FLEX 2030");
      b += s ? (is("NEON FLEX " + s) ? 40 : is("NEON FLEX") ? -20 : 0) : (sized ? -12 : 0); }     // neon size decides: 12x12 / 12x20 (side bend, RGB), 16x16, 20x30 (48V)
    if (t === "bulkhead" || /bulkhead/.test(raw)) { if (/grill|grid|cage|half|eyelid|hood/.test(raw)) b += is("COMPASS") || is("QUASIMOND") ? 30 : 0; else if (is("COMPASS") || is("QUASIMOND")) b -= 6;
      if (/oval/.test(raw)) b += is("ELLISSE") ? 40 : 0; else if (/stair/.test(raw) || !/pc body|polycarbonate/.test(raw)) b += is("SOLACE SOLID") ? 10 : 0; }
    if (t === "mirror") b += ip1 >= 5 ? (is("GLIDE") ? 30 : -20) : (is("XENITE") ? 10 : 0);
    if (t === "wall" || /wall light/.test(raw)) {
      const sq = /square|cube|\bsq\b/.test(raw), ud = /up.?(and|&|\/)?.?down|up\/down|two.?way|bi.?direction/.test(raw);
      if (/adjust/.test(raw) && ud) b += is("DUPLE DETROID") ? 30 : 0;
      else if (ud) b += sq ? (is("DUPLE CUBE") ? 26 : 0) : (is("DUPLE CARV") ? 26 : 0);
      else if (/down/.test(raw)) b += sq ? (is("PATIO CUBE") ? 22 : 0) : (is("PATIO CARV") ? 22 : 0);
      if (/small|mini/.test(raw) && !ud) b += is("EVOKE") ? 14 : 0;
      if (/^(BILUME|EVOKE)/.test(m) && !/small|mini/.test(raw)) b -= 6;
      if (is("PATIO") || is("DUPLE")) b += 10; else if (is("RECBUL") && !/recbul|big|large|40 ?w/.test(raw)) b -= 8;     // garden / external wall: PATIO CUBE / CARV, DUPLE CUBE / CARV / DETROID
    }
    if (/wall ?wash/.test(raw) && (/outdoor|external|fa[cç]ade|ip6|surface|linear/.test(raw))) b += is("PICASSO SLICK") ? 35 : 0;
    if ((t === "floodlight" || t === "street" || t === "post_top") && /spot ?light|spot heads?|projector/.test(raw) && /pole|mast|arm/.test(raw) && (!w || w <= 60)) b += is("CORVUS PRO") ? 40 : 0;     // spotlight heads on a pole → CORVUS PRO
    if (t === "floodlight" || /flood|projector|spike/.test(raw)) {
      if (/sport|stadium|high ?mast|football|pitch|field|arena/.test(raw) || (req.beam && ![90].includes(req.beam)) || /asym/.test(raw)) b += is("PACIFIC LX") ? 30 : 0;     // several beams → PACIFIC LX
      else if (/padel|court|tennis/.test(raw)) b += is("CIVIC 2T") ? 24 : is("CIVIC T") ? 14 : 0;
      if ((/projector|floor|surface|tree strap|pole clamp|professional|fa[cç]ade/.test(raw) || ip1 >= 6 && /6/.test(String(ip).slice(1))) && (!w || w <= 60)) b += is("CORVUS PRO") ? 30 : is("CORVUS") && !is("CORVUS PRO") ? -10 : 0;    // projector / floor / surface / IP66 → CORVUS PRO
      else if (/spike|planter|garden|tree|shrub|bush/.test(raw)) b += is("CORVUS") && !is("CORVUS PRO") ? 8 : 0;    // spike / garden IP65 → CORVUS
    }
    if (t === "street" && /parking|car ?park/.test(raw)) b += is("FALCON G") ? 10 : is("BOLLAX LB") ? 30 : is("FALCON S") || is("FALCON DC") ? -10 : 0;     // parking: FALCON G, BOLLAX LB column light also good     // parking: FALCON G, BOLLAX LB column light also good
    if (t === "highbay") b += /linear|rect|square/.test(raw) ? (is("CROSSBOW LINE") ? 20 : 0) : (is("CROSSBOW UFO") ? 6 : 0);
    if (t === "linear_pendant" || t === "linear_recessed") { if (req.emergency && req.emergency.required) b += is("CAMEO F 7575") ? 40 : is("CAMEO F") ? -20 : 0; if (ip1 >= 5) b += is("CAMEO F 5070 IP65") ? 20 : 0; }
    // LUMIBROOK SLIM / CON / TP: all three can be proposed – SLIM stays the default (house rule); the others when named
    if (t === "inground" && /square|\bsq\b/.test(raw)) b += is("SPLASH SQ") ? 20 : 0;
    if (t === "bollard" || t === "street" || t === "post_top") {     // height (Manu, 30 Nov 2026): bollards customised up to 1.2 m; 1.2–6 m → column light; above 6 m → street / flood fixture only (pole excluded)
      const Hm = bollardH(req);
      if (Hm && Hm <= 1200 && t === "bollard") b += /Column/i.test(fType(model)) ? -20 : 0;
      else if (Hm && Hm > 1200 && Hm <= 6000) b += /Column/i.test(fType(model)) ? 30 : t === "bollard" ? -30 : 0;
      else if (Hm && Hm > 6000) b += /Column/i.test(fType(model)) ? -30 : 0;
    }
    if (t === "bollard") {     // BOLLAX 360 in stock = budget default; decorative → G / CT / MR; high spec → CON, CON B, U, Z, MR
      const deco = /decor|design|architect|aesthetic/.test(raw), hi = /high.?spec|premium|heavy|die.?cast|aluminium|ik\s?(08|09|10)|ip66|column/.test(raw);
      b += deco ? (is("BOLLAX G") || is("BOLLAX CT") || is("BOLLAX MR") ? 26 : 0) : hi ? (is("BOLLAX CON B") ? 22 : is("BOLLAX CON") ? 26 : is("BOLLAX U") || is("BOLLAX Z") || is("BOLLAX MR") ? 16 : 0) : (is("BOLLAX 360") ? 24 : 0);
    }
    if (/ring|circular|halo/.test(raw) && /pendant|suspend|chandelier|decor/.test(raw)) b += is("VENUS R") ? 30 : 0;
    if (/palm/.test(raw)) b += is("NEBULAX") ? 20 : 0;
    if (t === "floodlight" && is("VENUS R")) return -60;
    if (t === "track") b += /linear|\bbar\b|batten/.test(raw) ? (/^(FLIP|GLADIUS)/.test(m) ? 24 : 0) : (is("ORBITER RB") ? 14 : /^(FLIP|GLADIUS)/.test(m) ? -10 : 0);     // track spot → ORBITER RB; linear track → FLIP / GLADIUS
    if (t === "linear_recessed" && /\b4020\b|53\.?5\s*x\s*20|20\s*mm (deep|height)/.test(raw)) b += is("CAMEO R 4020") ? 40 : 0;
    if (t === "boundary_wall" || /boundary|parapet|top corner/.test(raw)) b += is("CONGAZO") ? 20 : 0;
    return b;
  }
  function houseBonus(req, model) {
    const m = N(model), raw = String(req.raw || "").toLowerCase(), t = req.fixture_type, w = req.watt ? req.watt.v : null;
    const ip = ipDigits(req.ip), ip2 = ip ? Number(String(ip).slice(-1)) : 0, H = req.dims.H, L = req.dims.L;
    const is = f => m.startsWith(N(f));
    const ring = /\bring\b|circular|round (linear|pendant|suspended)|halo|annular/.test(raw);     // ring-type pendant → VENUS R (Lighting Design, 22 Nov 2026)
    if (/RGB/.test(m)) return /\brgbw?\b|colou?r.?chang|dmx|tunable/.test(raw) ? 20 : -40;     // RGB versions only when the client asks for colour
    if (is("VENUS R")) return ring ? (ip2 >= 5 || /head|outdoor|external/.test(raw) ? 20 : 40) : -20;
    if (is("NEBULAX")) return ring && (ip2 >= 5 || /head|outdoor|external/.test(raw)) ? 45 : -20;     // outdoor / multi-head ring → NEBULAX
    if (is("HANDRAIL LIGHT")) return /hand ?rail/.test(raw) ? 50 : -30;
    if (is("NATURA REED")) return /reed/.test(raw) ? 40 : -30;
    if (is("BOLLAX CB")) return /pole/.test(raw) && /\d\s*[x*]\s*\d|head/.test(raw) ? 25 : 0;
    const wet = ip2 >= 4 && Number(String(ip).slice(0, 1)) >= 5 || /toilet|bath|wash|wet|shower|wudu|ablution/.test(raw);
    const ip1 = ip ? Number(String(ip)[0]) : 0;
    // Lighting Design rules, 24 Nov 2026
    if (/projector/.test(raw) && (!w || w <= 60)) return is("CORVUS PRO") ? 40 : /^(CIVIC|PACIFIC)/.test(m) ? -20 : 0;     // projector → CORVUS PRO (up to 60W)
    if (/wall/.test(raw) && /recess/.test(raw) && !/wash|downlight|spot/.test(raw) && (!w || w <= 12) && ip1 >= 5) return is("ASCEND") ? 40 : is("SPLASH") ? -20 : 0;     // small wall-recessed IP65 → ASCEND (12W body from quotes)
    if (/^(downlight|spotlight)_recessed$/.test(t) && !wet && (!ip1 || ip1 <= 4)) {
      if (/wall ?wash/.test(raw)) return is("NEGOZIO WASHER") ? 40 : 0;
      const heads = /triple|\b3\s*x\s*\d|\b3\s*heads?|three|twin|double|\b2\s*x\s*\d|\b2\s*heads?|two/.test(raw);
      const lin = /linear/.test(raw) || (() => { const mm = raw.match(/(\d{2,4})\s*[x×*]\s*(\d{2,3})/); return mm && +mm[1] / +mm[2] >= 2.5 && +mm[1] <= 450; })();
      if (/adjust|tilt|swivel|aim|direction|rotat/.test(raw) && !heads) return /^(LUMINX|ECLIPSE)/.test(m) ? 20 : -30;     // (a long narrow adjustable spot is a PEBBLE)     // adjustable → only LUMINX, LUMINX TL, ECLIPSE
      if (!heads) {
        const ok = ["LUMINX", "CORILLO DC", "CORILLO CB", "QUADRILA RD", "MAGNOR", "LAUREL", "STEFANO", "MERIT", "ECLIPSE"];
        if (!ok.some(is)) return -15;
        if (/diffus|opal|frost|prismatic/.test(raw)) return is("CORILLO CB") ? 14 : 0;     // diffuser asked → CORILLO CB
        if (w && w <= 7) return is("QUADRILA RD") ? 24 : 6;
        return 6;
      }
    }
    switch (t) {
      case "strip": return is("STRIPOSE") ? 12 : 0;
      case "neon": return is("NEON FLEX") ? 6 : 0;
      case "linear_weatherproof": return /vandal|ik10|anti.?vandal/.test(raw) ? (is("LUMIBROOK VP") ? 12 : 0) : is("LUMIBROOK SLIM") ? 20 : 0;
      case "panel_600x600": return ip1 >= 5 ? (is("SUPREMO PRIME") ? 25 : is("SUPREMO ECO") ? -20 : 0) : is("SUPREMO ECO") && !is("SUPREMO ECO BL") ? 14 : is("SUPREMO PRIME") ? -10 : 0;     // IP20–IP44 → ECO, above IP44 → PRIME
      case "bulkhead": return is("SOLACE SOLID") ? 10 : 0;
      case "downlight_surface":
        if ((!ip1 || ip1 <= 4) && (/square|\bsq\b|30\s*x\s*30|300\s*x\s*300/.test(raw) || (req.dims.L && req.dims.W && req.dims.L === req.dims.W))) return is("EXCELLENTO CLASSIC SQ") ? 55 : 0;     // IP20 body – shown as IP20 (Lighting Design: always EXCELLENTO CLASSIC SQ for small square surface)
        if ((!ip1 || ip1 <= 4) && (/round|circular|\bø|\bdia/.test(raw) || req.dims.D) && (!w || w <= 30)) return is("EXCELLENTO CLASSIC RD") ? 24 : 0;
        if (ip && Number(String(ip)[0]) >= 6 && w && w > 25) return is("SOLACE SOLID") ? 20 : 0;
        if (ip && Number(String(ip)[0]) >= 6) return is("ROOKIE AQUA II") ? 16 : 0;
        return 0;
      case "floodlight":
        // client writes "flood light" → our flood lights, not CORVUS (Lighting Design, 23 Nov 2026)
        if (/flood/.test(raw) && !/spike|projector|tree|gobo/.test(raw)) { if (is("CORVUS")) return -25; if (w && w >= 200) return is("PACIFIC LX") ? 8 : is("CIVIC F") ? 6 : 0; return is("CIVIC F") ? 14 : 0; }
        // spike / planter / garden: CORVUS or CORVUS PRO · projector lights on façades / outdoor: CORVUS PRO (Lighting Design, 23 Nov 2026)
        if (/projector|fa[cç]ade|building|column|canopy proj|gobo/.test(raw)) return is("CORVUS PRO") ? 28 : is("CORVUS") ? 5 : 0;
        if (/spike|planter|garden|tree|shrub|bush|landscape/.test(raw)) return is("CORVUS") ? 26 : 0;     // CORVUS and CORVUS PRO both used – fit and past quotes decide
        if ((w && w <= 60) || /spot ?light/.test(raw)) return is("CORVUS PRO") ? 26 : is("CORVUS") ? 10 : 0;
        if (w && w >= 200) return is("PACIFIC LX") ? 8 : is("CIVIC F") ? 6 : 0;
        return is("CIVIC F") ? 10 : 0;
      case "street": return is("FALCON G") ? 10 : is("PELICAN D") ? 4 : 0;
      case "highbay": return is("CROSSBOW UFO") ? 10 : 0;
      case "track": return is("ORBITER RB") ? 12 : 0;
      case "linear_recessed": return is("CAMEO R 5335") ? 10 : 0;
      case "linear_pendant": return is("CAMEO F 5075") ? 10 : is("CAMEO F 5070") ? 4 : 0;
      case "inground": return (/linear|\bl\s?1000|\bl\s?500/.test(raw) || (L && L >= 300)) ? (is("SPLASH L") ? 24 : -12) : is("SPLASH RD") && !is("SPLASH RD TILTABLE") ? 8 : 0;
      case "step_ramp": return is("ASCEND") ? 40 : 0;
      case "spotlight_recessed": {
        const heads = /triple|\b3\s*x\s*\d|\b3\s*heads?|three/.test(raw) ? 3 : /twin|double|\b2\s*x\s*\d|\b2\s*heads?|two/.test(raw) ? 2 : /multiple|gimbal/.test(raw) ? 1 : 0;
        if (heads >= 2) return is("NEGOZIO BGX" + heads) ? 26 : is("NEGOZIO") ? 6 : -30;      // a twin/triple fitting is never a single spot
        if (heads) return is("NEGOZIO") ? 12 : 0;
        return is("LUMINX") ? 4 : 0;
      }
      case "downlight_recessed": if (w && w <= 7 && !wet) return is("QUADRILA RD") ? 24 : 0;
        return wet ? (is("PETRA CB") ? 10 : is("PETRA") ? 6 : 0) : 0;
      case "bollard": return 0;     // replaced by the product guide (BOLLAX 360 default, decorative / high-spec families) – 30 Nov 2026
      case "magnetic_track": return is("MAGLINE") ? 8 : 0;
    }
    return 0;
  }


  /* ---------- house description defaults (Manu, Nov 2026): driver, warranty, remote IP box, emergency kit ---------- */
  // which fittings take the 5W Tridonic 3 h kit (Lighting Design, 22 Nov 2026)
  function emKit(c, req) {
    const m = N(c.model), t = req.fixture_type, w = Number(c.w) || 0, is = f => m.startsWith(N(f));
    if (["strip", "neon", "floodlight", "highbay", "street", "solar_street"].includes(t) || /Strip|Neon|Flood|Highbay|Street/i.test(c.type || "")) return "no";
    if (is("LUMIBROOK") || t === "linear_weatherproof" || /Downlight/i.test(c.type || "") || /^downlight_/.test(t) || is("CAMEO F 7575") || (is("SOLACE SOLID") && w >= 20)) return "integral";
    if (/surface|wall|bulkhead/i.test(`${req.mounting} ${t} ${c.type}`)) return "remote";
    return "tbc";
  }
  function houseSpec(c, req) {
    const m = N(c.model), t = req.fixture_type, w = Number(c.w) || 0, dali = /dali/i.test(req.control || "");
    const is = f => m.startsWith(N(f));
    const notes = [];
    let driver = "Tridonic / Standard";
    if (t === "street" || t === "solar_street" || is("FALCON") || is("PELICAN")) driver = "Inventronics / Standard";
    else if (t === "floodlight" && !is("CORVUS")) driver = "Inventronics / Moso";
    else if (t === "highbay") driver = w <= 200 ? "Lifud" : "Inventronics";
    else if (t === "linear_weatherproof" || is("LUMIBROOK")) driver = [20, 30, 40].includes(Math.round(w)) ? "Tridonic / Philips" : "Tridonic / Standard";
    else if (t === "strip" || t === "neon") driver = "Meanwell 24V (1 driver per 5 m)";
    if (t === "inground" || is("CORVUS") || is("SPLASH") || is("PICASSO")) { driver = "Tridonic / Standard"; notes.push("With Remote IP Box"); }
    if (dali) driver = driver.replace(" (1 driver per 5 m)", "") + (/dt.?8/i.test(req.control) ? " – DALI DT8" : " – DALI dimmable") + (/meanwell/i.test(driver) ? " (1 driver per 5 m)" : "");
    const warranty = c.wty || "";   // from the Hansagreen product list (Lighting Design, 22 Nov 2026)
    const subs = [], L = req.dims && req.dims.L, susp = /suspen|pendant|hanging/i.test(`${req.mounting} ${req.raw}`), surf = /surface/i.test(`${req.mounting} ${req.raw}`);
    // Manu 25 Nov: do not mention "separate driver"
    //     if (/^downlight_|spotlight|gimbal/.test(t) || /Downlight|Spotlight|Gimbal/i.test(c.type || "")) driver += " (separate driver)";
    // street / pole lights (Manu, 26 Nov 2026): always "Excluding pole"; NEMA socket, shorting cap and dimming only when the client asks
    let scope = "";
    const street = t === "street" || t === "solar_street" || /Street/i.test(c.type || ""), poleTop = t === "post_top" || /Pole Top/i.test(c.type || "");
    const solar = t === "solar_street" || /Solar/i.test(c.type || "");
    if (solar) {     // all-in-one solar street light – wording from our solar quotations (e.g. HGT-QOT-NOV-26-4013)
      const hyb = /hybrid|mains|220\s*v|ac\s*backup/i.test(req.raw || "");
      scope = [hyb ? "HYBRID – switches to 220V mains when the battery is low" : "", "Working strategy (customisable): 100% first 4 hrs, 16.67% remaining 8 hrs", "Controller: MPPT", "Runtime: 12 hrs · Charging time: 6 hrs",
        "Monocrystalline solar panel · LiFePO4 battery" + (is("TECO") && Math.round(w) === 60 ? " · Panel 120Wp · Battery 25.6V, 1152Wh (45Ah)" : " (panel / battery size as per datasheet)"), "Excluding pole"].filter(Boolean).join("\n"); }
    else if (street) { notes.push("10kV surge protection");
      const ask = /nema|shorting\s*cap|photo\s*cell|photocell|zhaga|smart|cms\b|central management|dimm|dali|0-10|1-10/i.test(`${req.raw || ""} ${req.control || ""}`);
      scope = (ask ? "With NEMA socket, shorting cap and dimming" + (is("PELICAN") ? " (Smart Hub approved)" : "") : "Without NEMA socket, shorting cap and dimming") + " · Excluding pole"; }
    else if (poleTop) scope = "Excluding pole";
    else if ((t === "floodlight" || /Flood/i.test(c.type || "")) && /pole|mast|column/i.test(req.raw || "")) scope = "Fixture only – excluding pole";     // floodlights are never quoted with poles
    if (/Bollard/i.test(c.type || "")) { const Hm = bollardH(req); if (Hm && Hm <= 1200) notes.push(`Height customised to ${Math.round(Hm)} mm`); }
    if (/Column/i.test(c.type || "")) { const Hm = bollardH(req); if (Hm && Hm <= 6000) notes.push(`Column height ${Hm >= 1000 ? (Hm / 1000).toFixed(Hm % 1000 ? 1 : 0) + " m" : Math.round(Hm) + " mm"} (customised, up to 6 m)`); }
    if (/^CAMEO/.test(m) || /^linear_(pendant|recessed|surface)/.test(t)) { notes.push("With end caps & diffuser"); if (susp) notes.push("With 1 m suspension kit"); if (L >= 3000) notes.push("With straight joiner(s)"); }
    if (/^panel/.test(t) || /Panel/i.test(c.type || "")) { const sz = ({ "60x60": "600x600", "30x120": "300x1200", "60x120": "600x1200" })[(String(c.type).match(/\d+x\d+/) || ["60x60"])[0]] || "600x600";
      if (/dampa/i.test(req.raw || "")) subs.push(`${sz} Dampa frame`); else if (susp) subs.push("Suspension kit (4 ropes, 4 clips, 1.2 m)"); else if (surf) subs.push(`Surface mounting kit ${sz}`); else if (/gypsum|plaster|hard ?ceiling/i.test(req.raw || "")) subs.push("SS clips for gypsum ceiling"); }
    // strip / neon: profile and driver come as their own rows (b, c) – only the connector stays here (Manu, 30 Nov 2026)
    if (t === "strip") subs.push(/IP6/.test(c.ip || "") || /ip6[5-9]/i.test(req.raw || "") ? "IP65 strip connector" : "IP20 strip connector");
    if (false) subs.push((dali ? "DALI track" : /4.?wire|three.?phase|3.?phase|3.?circuit/i.test(req.raw || "") ? "4-wire track (three phase)" : /2.?wire|single.?phase|1.?circuit/i.test(req.raw || "") ? "2-wire track (single phase)" : "Track 2-wire (single phase) or 4-wire (three phase) – TBC") + " per m + straight / L / T / cross joiners as per layout");   // no 3-wire (Lighting Design, 22 Nov 2026)
    // track / magnetic accessories are added as their own rows (Manu, 29 Nov 2026) – see autoAccessories in quote.js
    if (is("CORVUS")) subs.push("Spike (16 mm small / 25 mm big)");
    if (is("ROOKIE") && susp) subs.push("ROOKIE suspension kit 1 m / 2 m");
    if (/^NEON FLEX 2030/i.test(c.model || "")) driver = "Meanwell 48V (1 driver per 5 m)";     // 20x30 neon runs on 48V
    const kit = emKit(c, req);
    const emergency = !(req.emergency && req.emergency.required) ? "" : kit === "no" ? "Emergency kit not available for this fitting – emergency by separate fitting" : kit === "remote" ? "With 5W Tridonic Emergency Kit in remote box, 3 hrs Battery Backup" : kit === "integral" ? "With 5W Tridonic Emergency Kit, 3 hrs Battery Backup" : "With 5W Tridonic Emergency Kit, 3 hrs Battery Backup (fitting compatibility TBC)";
    return { driver, warranty, notes, emergency, subs, scope };
  }

  /* ---------- requirement normalisation (AI gives a structured object; we sanitise it) ---------- */
  function normReq(r) {
    r = r || {};
    const o = { raw: r.raw || "" };
    o.fixture_type = TYPE_KEYS.includes(r.fixture_type) ? r.fixture_type : inferType(r.fixture_type, r.raw);
    if (o.fixture_type === "strip" && (/fa[cç]ade|side.?bend|top.?bend|3d.?bend/i.test(r.raw || "") || /IP6[78]/i.test(o.ip || r.ip || "") || /ip\s?6[78]/i.test(r.raw || ""))) o.fixture_type = "neon";     // façade / bendable / IP67 strips → our neon flex (Lighting Design, 22–23 Nov 2026)
    if (/surface/i.test(r.raw || "") && /spot ?light|spot\b/i.test(r.raw || "") && !/track|recess/i.test(r.raw || "")) o.fixture_type = "downlight_surface";     // surface spotlight → our surface downlights (ROOKIE AQUA II / SOLACE SOLID for IP65+) – Lighting Design, 23 Nov 2026
    if (o.fixture_type === "linear_recessed" && /landscape|fa[cç]ade|garden|outdoor|external|exterior|paving|ground|floor|plaza|podium|pool/i.test(r.raw || "")) o.fixture_type = "inground";     // recessed linear in landscape / façade → SPLASH L     // façade / bendable strips → our neon flex (side, top or 3D bend)
    if (o.fixture_type === "strip" && !o.ip) o.ip = /outdoor|external|exterior|fa[cç]ade|landscape|garden|pool|wet|bath|shower|kitchen/i.test(r.raw || "") ? "IP65" : "IP20";     // strip IP not given: indoor IP20, outdoor IP65
    if (/batten|weather ?proof|vapou?r ?proof|tri-?proof/i.test(r.raw || "") && ["linear_wall", "wall", "linear_recessed", "linear_pendant", "downlight_pendant", "bulkhead", ""].includes(o.fixture_type)) o.fixture_type = "linear_weatherproof";   // a batten is a LUMIBROOK-type fitting: wall, ceiling or suspended (Manu, 22 Nov)
    o.mounting = String(r.mounting || "").toLowerCase();
    o.watt = has(num(r.watt)) ? { v: num(r.watt), op: ["max", "min", "eq"].includes(r.watt_op) ? r.watt_op : "eq" } : null;
    const lmin = num(r.lumen_min), lmax = num(r.lumen_max), lv = num(r.lumen);
    o.lumen = has(lmin) || has(lmax) || has(lv) ? { min: has(lmin) ? lmin : has(lv) ? lv : null, max: has(lmax) ? lmax : null, v: has(lv) ? lv : has(lmin) ? lmin : lmax } : null;
    o.efficacy_min = has(num(r.efficacy_min)) ? num(r.efficacy_min) : null;
    o.ip = ipDigits(r.ip) ? String(r.ip).toUpperCase().replace(/\s/g, "") : "";
    if (/^IP5\d$/.test(o.ip)) { o.ipAsked = o.ip; o.ip = "IP65"; }     // IP54 / IP5x asked → we go for IP65 (Lighting Design, 23 Nov 2026)
    o.ik = has(num(r.ik)) ? num(r.ik) : null;
    o.cct = (Array.isArray(r.cct) ? r.cct : [r.cct]).map(num).filter(has);
    o.cri_min = has(num(r.cri_min)) ? num(r.cri_min) : null;
    o.ugr_max = has(num(r.ugr_max)) ? num(r.ugr_max) : null;
    o.dims = {}; for (const k of ["L", "W", "H", "D"]) if (has(num(r["dim_" + k]))) o.dims[k] = num(r["dim_" + k]);
    o.cutout = has(num(r.cutout_min)) || has(num(r.cutout)) ? { min: has(num(r.cutout_min)) ? num(r.cutout_min) : num(r.cutout) - 5, max: has(num(r.cutout_max)) ? num(r.cutout_max) : num(r.cutout) + 5 } : null;
    o.beam = has(num(r.beam)) ? num(r.beam) : null;
    o.control = String(r.control || "").trim();
    o.finish = String(r.finish || "").trim();
    const em = r.emergency || {};
    o.emergency = { required: !!em.required, type: em.type || "", duration_h: has(num(em.duration_h)) ? num(em.duration_h) : null, battery: em.battery || "", em_lumen: has(num(em.em_lumen)) ? num(em.em_lumen) : null, self_test: em.self_test === true || em.self_test === false ? em.self_test : null };
    // strips, neon and linear profiles are specified per metre ("9.6W/m, 910lm/m") – read them even when the AI left them out
    const rawTxt = String(r.raw || "").replace(/,/g, "");
    const wm = rawTxt.match(/(\d+(?:\.\d+)?)\s*W\s*\/\s*m(?:tr|eter|etre)?\b/i), lmm = rawTxt.match(/(\d+(?:\.\d+)?)\s*lm\s*\/\s*m(?:tr|eter|etre)?\b/i);
    o.perM = !!(r.per_metre || wm); o.lumenPerM = !!(r.per_metre || lmm);
    if (!o.watt && wm) o.watt = { v: +wm[1], op: "eq" };
    if (!o.lumen && lmm) o.lumen = { min: +lmm[1], max: null, v: +lmm[1] };
    // not made by Hansagreen: never force a luminaire onto these lines
    o.not_in_range = r.not_in_range || (/fib(?:re|er)[\s-]*optic|chandelier|crystal|twinkle|exit\s*sign/i.test(rawTxt) ? "Fibre optic / decorative / exit item – not in Hansagreen range"
      : /under\s*-?water|submersible|swimming\s*pool\s*light|pool\s*(light|lamp|lighting)|\bip\s?68\b.*(pool|fountain|water)|(pool|fountain|water feature).*\bip\s?68\b/i.test(rawTxt) ? "Pool / underwater light – not in Hansagreen range" : "");     // no pool / underwater lights (Manu, 30 Nov 2026)
    o.missing = Array.isArray(r.missing) ? r.missing.filter(Boolean) : [];
    o.conflicts = Array.isArray(r.conflicts) ? r.conflicts.filter(Boolean) : [];
    return o;
  }

  /* ---------- emergency classification ---------- */
  function emergencyClass(req) {
    const e = req.emergency || {}; if (!e.required) return { cls: "normal", label: "Normal lighting" };
    const t = String(e.type || "").toLowerCase();
    if (/central|cbs|essential|inverter/.test(t)) return { cls: "central", label: "Central battery / essential supply" };
    if (/separate|dedicated|standalone|exit/.test(t)) return { cls: "separate", label: "Separate emergency fitting" };
    const parts = [/non.?maint/.test(t) ? "Non-maintained" : /maint/.test(t) ? "Maintained" : "Emergency (mode not stated)"];
    if (e.self_test || /self.?test/.test(t)) parts.push("self-test");
    if (e.duration_h) parts.push(`${e.duration_h} h`);
    return { cls: /non.?maint/.test(t) ? "nm" : /maint/.test(t) ? "m" : "em", label: parts.join(", ") };
  }

  /* ---------- wattage choice inside a family ---------- */
  /* cuttable linear profiles: offered length is the specified length rounded UP to the next 100 mm */
  const CUTTABLE = /^CAMEO\b/i, CUT_STEP = 100;
  /* Cameo is quoted per metre: 15–40 W/m at up to 100 lm/W. Lumens decide – raise W/m until the lumens are reached. */
  const CAMEO_MIN = 15, CAMEO_MAX = 50, CAMEO_EFF = 100;     // CAMEO F / R: 15–50 W/m (Manu, 29 Nov 2026)
  /* client wattage + lumens: raise the wattage to reach the lumens when the increase is up to 40 % (otherwise another fixture / deviation) */
  const RAISE_CAP = 1.4;
  const isCuttable = model => CUTTABLE.test(String(model || ""));
  const cutLen = L => Math.ceil((L - 0.5) / CUT_STEP) * CUT_STEP;
  const memWpm = m => m.size && m.size.L && m.size.L !== 1000 && !/\/\s*m/i.test(m.p) ? m.w / (m.size.L / 1000) : m.w;
  const FLEX_W = ["bollard", "step_ramp", "inground", "wall"];     // small outdoor fittings: drivers can be set well below the body's rated wattage
  function cameoWatt(fam, req) {
    const L = req.dims && req.dims.L, lenM = L ? L / 1000 : null, cut = L ? cutLen(L) : null;
    const wpm = req.watt ? (req.perM || !lenM ? req.watt.v : req.watt.v / lenM) : null;
    const lpm = req.lumen && req.lumen.v ? (req.lumenPerM || !lenM ? req.lumen.v : req.lumen.v / lenM) : null;
    const ref = fam.members.find(m => m.eff) || fam.members[0];
    const eMax = Math.min(CAMEO_EFF, ref.eff ? ref.eff[1] : CAMEO_EFF);
    const cap = Math.max(CAMEO_MAX, ...fam.members.map(memWpm));
    let t = wpm, raised = null, basis = wpm ? "watt" : "default";
    if (lpm) { const need = lpm / eMax; if (!t || need > t + 0.01) { if (t) raised = { from: +t.toFixed(1), to: Math.ceil(need - 0.01), lm: lpm, perM: true }; t = need; basis = "lumens"; } }
    if (!t) { const m0 = fam.members[0]; return { mem: m0, w: memWpm(m0), custom: false, ok: true, basis: "default", perM: true, cut }; }
    t = Math.max(CAMEO_MIN, Math.ceil(t - 0.01));
    const ok = t <= cap, w = ok ? t : cap;
    const mem = fam.members.find(m => memWpm(m) >= w - 0.01) || fam.members[fam.members.length - 1];
    if (raised) raised.to = w;
    return { mem, w, custom: Math.abs(memWpm(mem) - w) > 0.01, ok, need: ok ? null : t, basis, perM: true, cut, wTotal: cut ? Math.round(w * cut / 100) / 10 : null,
      reqW: wpm != null ? +wpm.toFixed(1) : null, reqLm: lpm != null ? Math.round(lpm) : null, raised };
  }
  function chooseWatt(fam, req) {
    if (isCuttable(fam.model)) return cameoWatt(fam, req);
    let target = null, basis = "";
    const effMid = m => m.eff ? (m.eff[0] + m.eff[1]) / 2 : null;
    if (req.lumen && req.lumen.v) {
      const ref = fam.members.find(m => m.eff) || fam.members[0];
      const e = effMid(ref); if (e) { target = req.lumen.v / e; basis = "lumens"; }
    }
    let raised = null;
    if (req.watt && req.watt.op === "eq") {
      // client states wattage AND lumens: if that wattage cannot deliver the lumens at our efficacy,
      // raise the wattage to reach the lumens (and move to the next body size if needed) – the lumens are what matter
      const ref = fam.members.find(x => x.eff) || fam.members[0];
      const tMax = ref.eff && req.lumen && req.lumen.v ? req.lumen.v / ref.eff[1] : target;              // smallest wattage that reaches the lumens at our rated efficacy
      if (tMax !== null && tMax > req.watt.v + 0.01) {     // raise as far as the family allows (Lighting Design, 22 Nov 2026) – beyond that another family wins
        const t = Math.ceil(tMax - 0.01); raised = { from: req.watt.v, to: t, lm: req.lumen.v }; target = t; basis = "lumens";
      } else { target = req.watt.v; basis = "watt"; }
    }
    else if (req.watt && req.watt.op === "min" && target !== null && target < req.watt.v) target = req.watt.v;
    if (target === null && req.watt) { target = req.watt.v; basis = "watt"; }
    if (target === null) return { mem: fam.members[0], w: fam.members[0].w, custom: false, ok: true, basis: "default", perM: fam.perM };
    if (req.watt && req.watt.op === "max" && target > req.watt.v) target = req.watt.v;
    // strips / neon flex come in fixed W/m only (DATABOOK + product list) – never customise, take the nearest one that does the job (Lighting Design, 23 Nov 2026)
    if (fam.perM && !isCuttable(fam.model)) {
      const std = [...new Set([...fam.members.map(x => x.w), ...fam.members.flatMap(x => x.lws || [])])].sort((a, b) => a - b);
      let w = basis === "lumens" ? std.find(s => s >= target - 0.01) : null;
      if (w == null) w = std.reduce((b, s) => Math.abs(s - target) < Math.abs(b - target) || (Math.abs(s - target) === Math.abs(b - target) && s > b) ? s : b, std[0]);
      const ex = fam.members.find(x => Math.abs(x.w - w) < 0.01), last = fam.members[fam.members.length - 1];
      const mem = ex || { ...last, w, p: `${w}W/m`, c: `${fam.model} ${w}W/m (code TBC)` };     // product-list wattage: no DATABOOK code
      return { mem, w, custom: false, ok: target <= std[std.length - 1] + 0.01, basis, need: target, perM: true, fixed: true };
    }
    if (FIXED_W.test(fam.model)) {     // magnetic track lights: product-list wattages only
      const mem = fam.members.reduce((b, x) => Math.abs(x.w - target) < Math.abs(b.w - target) || (Math.abs(x.w - target) === Math.abs(b.w - target) && x.w > b.w) ? x : b, fam.members[0]);
      return { mem, w: mem.w, custom: false, ok: Math.abs(mem.w - target) <= Math.max(2, target * 0.25), basis, need: target, perM: false, fixed: true };
    }
    {     // body we use for lower wattages (Manu, 29 Nov): EXCELLENTO CLASSIC → 24W body (Tridonic, 5 years); ROOKIE AQUA II → 30W body (15W body takes no Tridonic driver)
      let X = FAMX[fam.model];
      // ROOKIE AQUA II (Manu, 30 Nov): the 15W body takes no Tridonic driver (Hansagreen driver = only 3 years) → on/off up to 20W on the 20W body (down to 6W);
      // DALI does not fit the 20W body → 30W body (down to 6W); 21–30W → 30W body; 40 / 50 / 60 / 100W as normal
      if (X && fam.model === "ROOKIE AQUA II") X = { ...X, body: /dali/i.test(`${req.control || ""} ${req.raw || ""}`) || target > 20 ? 30 : 20 };
      if (X && X.body && target <= X.body + 0.01 && (!X.min || target >= X.min - 0.01)) {
        const body = fam.members.find(m => Math.abs(m.w - X.body) < 0.01) || fam.members.find(m => m.w >= X.body);
        if (body) { const w = Math.max(1, Math.round(target)); return withBodyX({ mem: body, w, custom: w !== body.w, ok: true, basis, perM: false, bodyRule: X.body }); }
      }
      if (X && X.min && target < fam.wMin && target >= X.min - 0.01) { const w = Math.max(1, Math.round(target)); return withBodyX({ mem: fam.members[0], w, custom: w !== fam.members[0].w, ok: true, basis, perM: false }); }
    }
    const fits = m => !req.cutout || (m.size.C && m.size.C >= req.cutout.min - 3 && m.size.C <= req.cutout.max + 3);
    const exact = fam.members.find(m => Math.abs(m.w - target) <= Math.max(1, target * 0.06) && fits(m));
    const bodyFor = w => fam.members.find(x => x.w >= w - 0.001 && fits(x)) || fam.members.find(x => x.w >= w - 0.001);
    function withBodyX(r) { return raised ? { ...r, raised } : r; }
    const withBody = r => { if (raised) { const b0 = bodyFor(raised.from); r.raised = { ...raised, bodyUp: !!(b0 && r.mem && b0.c !== r.mem.c && b0.sz !== r.mem.sz), bodyFrom: b0 ? b0.sz : "", bodyTo: r.mem ? r.mem.sz : "" }; } return r; };
    // LUMIBROOK: stay on the length the client asked for and drive that body up to its limit
    // (4 ft → 72 W, 5 ft → 80 W) instead of jumping to a longer body (Lighting Design, 24 Nov 2026)
    const LB = { 1200: 72, 1500: 80 }, rawT = req.raw || "";
    const wantL = req.forceLen || ((req.dims && req.dims.L >= 1000 && req.dims.L <= 1350) || /\b4\s*-?\s*f(ee)?t\b|\b4\s*feet\b|1200\s*mm/i.test(rawT) ? 1200
      : (req.dims && req.dims.L > 1350 && req.dims.L <= 1650) || /\b5\s*-?\s*f(ee)?t\b|\b5\s*feet\b|1500\s*mm/i.test(rawT) ? 1500 : 0);
    if (/^LUMIBROOK/i.test(fam.model) && wantL && LB[wantL]) {
      const bL = fam.members.filter(x => new RegExp("L\\s*" + wantL).test(x.sz || x.s || "")), top = bL[bL.length - 1];
      if (top && target > top.w + 0.01) {
        const w = Math.min(Math.ceil(target - 0.01), LB[wantL]);
        return withBody({ mem: top, w, custom: true, ok: target <= LB[wantL] + 0.01, basis, need: target, perM: false, stretch: LB[wantL], lenCap: wantL });
      }
    }
    if (exact && (!raised || Math.abs(exact.w - target) < 0.01)) return withBody({ mem: exact, w: exact.w, custom: false, ok: true, basis, perM: fam.perM });
    const house = fam.members.find(m => m.w >= target - 0.001 && fits(m)) || fam.members.find(m => m.w >= target - 0.001);
    // body stretch: a 4 ft LUMIBROOK can be driven up to 72 W (80 W special only) – Lighting Design, 22 Nov 2026
    if (!house && /^LUMIBROOK/i.test(fam.model) && target <= 72 && !(req.dims && req.dims.L > 1350)) {
      const b4 = fam.members.filter(x => /L\s*1200/i.test(x.sz || x.s || "")).pop();
      if (b4) return withBody({ mem: b4, w: Math.ceil(target - 0.01), custom: true, ok: true, basis, perM: false, stretch: 72 });
    }
    // product list (Lighting Design, 22 Nov 2026) names higher wattages than the DATABOOK – drive the largest DATABOOK body to it (DATABOOK code kept)
    if (!house && fam.wMaxList && target <= fam.wMaxList) return withBody({ mem: fam.members[fam.members.length - 1], w: fam.perM ? Math.round(target * 10) / 10 : Math.ceil(target - 0.01), custom: true, ok: true, basis, perM: fam.perM, listW: fam.wMaxList });
    if (!house && fam.wMaxList > fam.wMax) return withBody({ mem: fam.members[fam.members.length - 1], w: fam.wMaxList, custom: true, ok: false, basis, need: target, perM: fam.perM, listW: fam.wMaxList });
    if (!house) return withBody({ mem: fam.members[fam.members.length - 1], w: fam.wMax, custom: false, ok: false, basis, need: target, perM: fam.perM });       // above family max
    const w = fam.perM ? Math.round(target * 10) / 10 : Math.max(1, Math.round(target));
    const low = target < fam.wMin * (FLEX_W.includes(req.fixture_type) ? 0.25 : 0.4);
    if (low) return withBody({ mem: fam.members[0], w: fam.members[0].w, custom: false, ok: false, low, basis, perM: fam.perM });     // far below the range: offer the smallest real body, never a made-up 3W on a 10W body
    return withBody({ mem: house, w, custom: w !== house.w, ok: !low, low, basis, perM: fam.perM });
  }
  const lumensOf = (mem, w) => mem.eff ? [w * mem.eff[0], w * mem.eff[1]] : null;


  /* ---------- fixture type the AI left out or named differently (batten, tube, tri-proof …) ---------- */
  const TYPE_WORDS = [
    [/batten|tube light|t5|t8|weather ?proof|vapou?r ?proof|tri-?proof|water ?proof linear|ip6[5-9] linear/i, "linear_weatherproof"], [/vandal/i, "linear_vandal"],
    [/high ?bay|ufo/i, "highbay"], [/street|road light|(parking|car ?park).{0,20}pole|pole.{0,12}(light|lamp)(?!.*flood)/i, "street"], [/flood|projector|spike|planter/i, "floodlight"], [/bollard/i, "bollard"], [/in-?ground|uplight.*floor|buried/i, "inground"],
    [/handrail|hand rail/i, "step_ramp"], [/step|ramp/i, "step_ramp"], [/canopy|petrol|fuel/i, "canopy"], [/bulkhead/i, "bulkhead"], [/fa[cç]ade/i, "facade"], [/magnetic/i, "magnetic_track"], [/track/i, "track"],
    [/neon/i, "neon"], [/strip|tape|rope/i, "strip"], [/mirror/i, "mirror"], [/tunnel/i, "tunnel"], [/post ?top|garden pole/i, "post_top"],
    [/20 ?x ?120\b|200 ?x ?1200/i, "panel_200x1200"], [/15 ?x ?120\b|150 ?x ?1200/i, "panel_150x1200"], [/30 ?x ?120|300 ?x ?1200/i, "panel_300x1200"], [/60 ?x ?120|600 ?x ?1200/i, "panel_600x1200"], [/60 ?x ?60|600 ?x ?600|595 ?x ?595|panel/i, "panel_600x600"],
    [/spot|gimbal/i, "spotlight_recessed"], [/recess\w*.*down ?light|down ?light.*recess/i, "downlight_recessed"], [/pendant/i, "downlight_pendant"],
    [/surface\w*.*down ?light|down ?light.*surface/i, "downlight_surface"], [/down ?light/i, "downlight_recessed"],
    [/linear.*(recess|slot)|(recess|slot).*linear|profile/i, "linear_recessed"], [/linear.*(suspend|pendant)/i, "linear_pendant"], [/\bring\b|circular|halo/i, "linear_pendant"], [/linear.*wall|wall.*linear/i, "linear_wall"], [/wall/i, "wall"]];
  function inferType(given, raw) {
    const s = `${given || ""} ${raw || ""}`;
    for (const [re, t] of TYPE_WORDS) if (re.test(given || "")) return t;   // the AI's own word first (e.g. "batten")
    for (const [re, t] of TYPE_WORDS) if (re.test(s)) return t;
    return "";
  }
  /* ---------- candidate ranking ---------- */
  // never leave a lighting line empty: when its own fixture type has nothing, propose the nearest product of another type, clearly marked
  // customised wattage: the model number is the nearest DATABOOK code BELOW the new wattage on the same body
  // (SUPREMO ECO 43W → LPL-6060-40, shown as "LPL-6060-40 (43W)"; LUMIBROOK SLIM 4ft 72W → LBK-SLM-4F-50 (72W)) – Lighting Design, 24 Nov 2026
  function codeFor(fam, pick) {
    if (!pick.custom || pick.perM || !pick.mem) return pick.mem && pick.mem.c;
    const same = fam.members.filter(m => (m.sz || "") === (pick.mem.sz || "") && m.w <= pick.w + 0.001 && !/TBC/i.test(m.c || ""));
    const b = same.sort((a, b) => b.w - a.w)[0];
    return (b || pick.mem).c;
  }
  // the client names our own product (e.g. "HANSA GREEN MAGNOR 24W") → propose exactly that product (Manu, 26 Nov 2026)
  const COMMON = new Set(["ECLIPSE", "MERIT", "GLIDE", "PEBBLE", "EVOKE", "ASCEND", "STELLAR", "FLIP 1", "FLIP 2", "SPLASH RD", "SPLASH SQ", "SOLACE", "TUNNEL PRO", "SILVER LINE", "NEON FLEX", "COMPASS H", "ARC 7", "PATIO CUBE", "CIVIC T", "CIVIC F", "CORVUS", "XENITE", "ZENO", "TECO", "AAKASH", "CIELO 2LF", "GLADIUS 1", "GLADIUS 2", "STRIPOSE"]);
  function namedFamily(req) {
    if (!FAM) return null; const raw = " " + String(req.raw || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ") + " ", hansa = /HANSA ?GREEN|HANSAGREEN/.test(raw);
    const names = FAM.map(f => f.model).filter(Boolean).sort((a, b) => b.length - a.length);
    for (const n of names) { const k = " " + n.toUpperCase().replace(/[^A-Z0-9]+/g, " ") + " "; if (k.trim().length < 4 || !raw.includes(k)) continue; if (COMMON.has(n.toUpperCase()) && !hansa) continue; return [n]; }
    // only the first word given ("MAGNOR 24W") → every family of that name (MAGNOR RD / SQ1 / SQ2)
    const COMMON1 = new Set(["ARC", "FLIP", "SPLASH", "CIVIC", "PATIO", "DUPLE", "SILVER", "NEON", "TRI", "COMPASS", "TUNNEL", "CELESTIUM", "BOLLAX", "CAMEO", "SOLACE", "GLADIUS", "ROOKIE", "EXCELLENTO", "SUPREMO", "CROSSBOW", "NEGOZIO", "PETRA", "CORILLO", "QUADRILA", "LUMIBROOK", "FALCON", "DOTLUXE"]);
    const base = new Map(); names.forEach(n => { const b = n.toUpperCase().split(/[^A-Z0-9]+/)[0]; if (b.length >= 5) (base.get(b) || base.set(b, []).get(b)).push(n); });
    for (const [b, ns] of base) { if (!raw.includes(" " + b + " ")) continue; if ((COMMON.has(b) || COMMON1.has(b)) && !hansa && ns.length > 1) { /* generic word or wide range: needs the brand */ }
      if (COMMON1.has(b) && (ns.length > 1 || !hansa)) continue;     // a wide range (SPLASH, PETRA …) needs the full product name; a plain word (tunnel …) is not a product name
      if (COMMON.has(b) && !hansa) continue; return ns.slice().sort((x, y) => (/ RD$/.test(y) ? 1 : 0) - (/ RD$/.test(x) ? 1 : 0) || x.length - y.length); }
    return null;
  }
  function rank(req, history, limit = 6) {
    const named = namedFamily(req);
    if (named) {
      // the wattage written next to our product name wins over anything else read from the line ("MAGNOR 24W")
      const up = String(req.raw || "").toUpperCase(), pos = Math.max(...named.map(n => up.indexOf(n.toUpperCase().split(" ")[0])));
      const wm = pos >= 0 ? up.slice(pos, pos + 60).match(/(\d+(?:\.\d+)?)\s*W\b/) : null, nameW = wm ? +wm[1] : null;
      const req2 = { ...req, watt: nameW ? { v: nameW, op: "eq" } : req.watt, lumen: nameW ? null : req.lumen, dims: {}, not_in_range: false };
      let hit = [];
      for (const k of [req.fixture_type, ...TYPE_KEYS]) { if (!k) continue; const r = rankCore({ ...req2, fixture_type: k }, history, 60).filter(c => named.includes(c.model)); r.forEach(c => { if (!hit.some(h => h.code === c.code)) hit.push(c); }); if (hit.length && k === req.fixture_type) break; }
      {     // every named family at the named wattage, even when the line's other values do not fit
        for (const n of named) { if (hit.some(h => h.model === n && (!nameW || h.w === nameW))) continue; const fam = FAM.find(f => f.model === n); if (!fam) continue; try { const pick = chooseWatt(fam, req2);
          hit.push({ id: String(pick.mem.c).replace(/\W+/g, "") + (pick.custom ? "-" + pick.w : ""), type: fam.type, model: fam.model, code: pick.mem.c, w: pick.w, custom: pick.custom, wOk: pick.ok, wMax: fam.wMax,
            eff: pick.mem.e, ip: pick.mem.ip, size: pick.mem.sz, img: pick.mem.i, lumens: pick.mem.eff ? [pick.w * pick.mem.eff[0], pick.w * pick.mem.eff[1]] : null, tier: 0, score: 0, tech: 0, why: [], dev: [] }); } catch (e) {} }
      }
      const wT = nameW || req.watt, dW = c => wT ? Math.abs((c.w || 0) - wT) : 0, ord = c => named.indexOf(c.model);
      hit.sort((a, b) => dW(a) - dW(b) || ord(a) - ord(b) || (b.score || 0) - (a.score || 0));     // the named wattage first, then the plain family (RD before SQ)
      if (hit.length) { const rest = rankCore(req, history, limit).filter(c => !named.includes(c.model));
        return [...hit.slice(0, 3).map((c, i) => ({ ...c, score: (c.score || 0) + 200 - i, why: ["client named this Hansagreen product", ...(c.why || [])] })), ...rest].slice(0, limit); }
    }
    const own = rankCore(req, history, limit);
    // offer the next body length as an option in the list when the asked length cannot reach the wattage (e.g. 4 ft 72 W → also 5 ft 80 W)
    try {
      const c0 = own[0];
      if (c0 && /^LUMIBROOK/i.test(c0.model) && c0.lenCap === 1200 && !req.forceLen) {
        const alt = rankCore({ ...req, forceLen: 1500, dims: { ...(req.dims || {}), L: 1500 } }, history, 3).find(x => x.model === c0.model);
        if (alt && alt.code !== c0.code) own.splice(1, 0, { ...alt, id: (alt.id || alt.code) + "-5ft", score: c0.score - 1, why: [...(alt.why || []), "option: next body length (5 ft)"] });
      }
    } catch (e) {}
    if (own.length || req.not_in_range || emergencyClass(req).cls === "separate" || !(req.watt || req.lumen || req.fixture_type)) return own;
    const near = [];
    for (const k of TYPE_KEYS) { if (k === req.fixture_type) continue; for (const c of rankCore({ ...req, fixture_type: k }, history, 2)) near.push({ ...c, nearest: k }); }
    const seen = new Set();
    return near.sort((a, b) => b.tech - a.tech).filter(c => !seen.has(c.model) && seen.add(c.model)).slice(0, Math.min(limit, 4))
      .map(c => ({ ...c, score: c.tech - 15, dev: [...(c.dev || []), `nearest available – no ${String(req.fixture_type || "matching").replace(/_/g, " ")} family; proposed ${c.type}`], why: [...(c.why || []), "nearest available product"] }));
  }
  function rankCore(req, history, limit = 6) {
    const tdef = TYPES[req.fixture_type];
    if (!tdef || emergencyClass(req).cls === "separate" || req.not_in_range) return [];      // unclassified, dedicated emergency fitting or not a Hansagreen product: nothing to propose
    const out = [];
    for (const fam of FAM) {
      let tier = tdef ? (tdef.primary.includes(fam.type) ? 2 : tdef.alt.includes(fam.type) ? 1 : 0) : 0;
      if (!tier && tdef) continue;
      const spotDown = tier === 1 && /Recessed (Downlight|Spotlight)/.test(fam.type) && /^(downlight_recessed|spotlight_recessed)$/.test(req.fixture_type || "");     // spots and downlights: choose from both to make the spec (Lighting Design, 23 Nov 2026)
      let score = tier === 2 ? 50 : spotDown ? 45 : tier === 1 ? 30 : 10;
      const why = [], dev = [];
      if (req.mounting) { const mt = MOUNT_OF_TYPE(fam.type); const ok = (MOUNT_EQUIV[mt] || [mt]).includes(req.mounting) || (MOUNT_EQUIV[req.mounting] || []).includes(mt); if (ok) score += 6; else { score -= 12; dev.push("mounting"); } }
      const pick = chooseWatt(fam, req);
      const U = pick.perM ? "W/m" : "W";
      if (!pick.ok) { score -= 25; dev.push(pick.low ? `asked wattage is far below the ${fam.model} range – smallest ${fam.wMin}${U} offered` : `needs ~${Math.round(pick.need || 0)}${U}, family max ${isCuttable(fam.model) ? Math.max(CAMEO_MAX, fam.wMax) : Math.max(fam.wMax, fam.wMaxList || 0)}${U}${fam.wMaxList > fam.wMax ? " (product list)" : ""}`); } else score += 15;
      if (pick.ok && pick.custom && pick.w < pick.mem.w * 0.7) { score -= 8; dev.push(`customised down from ${pick.mem.w}W`); }
      if (pick.ok && !pick.custom && pick.basis !== "default") score += 3;
      const lm = lumensOf(pick.mem, pick.w);
      const needLm = pick.reqLm != null ? pick.reqLm : req.lumen ? (req.lumen.min ?? req.lumen.v) : null;
      if (needLm && !lm) { score -= 10; dev.push("lumen output not confirmed"); }
      if (needLm && lm) { if (lm[1] < needLm * 0.95) { score -= 15; dev.push("lumens below"); } else { score += 8; why.push(`${fmtLm(lm)}${pick.perM ? "/m" : ""}`); } }
      if (pick.raised && pick.perM) why.push(`raised to ${pick.w}W/m for the lumens`);
      if (req.watt && req.watt.op === "max" && pick.w > req.watt.v + 0.01) { score -= 10; dev.push("wattage above max"); }
      const rip = ipDigits(req.ip);
      if (rip) { if (ipOK(pick.mem.ipd, rip)) { score += 12; why.push(pick.mem.ip); } else { const od = pick.mem.ipd || [0, 0], rd = ipDigits(req.ip) || [0, 0]; score -= 2 + 6 * Math.max(0, rd[0] - od[0]) + 6 * Math.max(0, rd[1] - od[1]); dev.push(`${pick.mem.ip || "IP n/a"} < ${req.ip}`); } }     // nearer IP is the better fallback
      const lmMet = req.lumen && req.lumen.v && lm && lm[1] >= req.lumen.v * 0.95;
      if (req.efficacy_min && pick.mem.eff) { if (pick.mem.eff[1] >= req.efficacy_min) score += 6; else if (lmMet && pick.ok) { score -= 2; why.push(`lm/W below the client's ${req.efficacy_min} – lumens met at ${pick.w}W`); } else { score -= 8; dev.push("efficacy below"); } }
      const sz = pick.mem.size;
      if (req.cutout && sz.C) { const c = sz.C; if (c >= req.cutout.min - 3 && c <= req.cutout.max + 3) { score += 8; why.push(`cut-out Ø${c}`); } else { score -= 6; dev.push(`cut-out ${c} mm`); } }
      const roundDL = /Downlight|Spotlight|Gimbal|Inground/i.test(fam.type);
      let dimMiss = false;
      for (const k of Object.keys(req.dims || {})) {
        if (k === "L" && isCuttable(fam.model)) { score += 4; why.push(`cut to L${cutLen(req.dims.L)}`); continue; }
        if (k === "D" && roundDL && !req.cutout) {      // downlight "Ø89": nearest outer diameter wins
          const opts = [sz.D].filter(Boolean); if (!opts.length) continue;     // a bare Ø is the fitting diameter, not the cut-out (Lighting Design, 24 Nov 2026)
          const d = Math.min(...opts.map(v => Math.abs(v - req.dims.D) / req.dims.D));
          if (d <= 0.1) { score += 10; why.push(`Ø${opts.find(v => Math.abs(v - req.dims.D) / req.dims.D === d)} ≈ Ø${req.dims.D}`); } else if (d <= 0.2) score += 5; else if (d > 0.35) { dimMiss = true; score -= 10 + Math.min(8, Math.round(d * 4)); dev.push(`size Ø${opts.join("/Ø")} vs Ø${req.dims.D}`); }
          continue;
        }
        const v = sz[k] || (k === "D" ? sz.D : null); if (v) { const d = Math.abs(v - req.dims[k]) / req.dims[k]; score += d <= 0.1 ? 4 : d <= 0.25 ? 1 : -4; if (d > 0.25) dimMiss = true; }
      }
      const hk = histKey(req), h = (history || []).filter(x => x.key === hk || (x.type === req.fixture_type && x.ip === req.ip));
      const famCodes = new Set(fam.members.map(m => N(m.c)));
      const appr = h.filter(x => /^(accept|select|corrected)$/.test(x.decision) && famCodes.has(N(x.code))).length, rej = h.filter(x => x.decision === "reject" && famCodes.has(N(x.code))).length;
      if (appr) { score += Math.min(20, 8 * appr); why.push(`approved ${appr}× before`); }
      if (rej) { score -= Math.min(30, 12 * rej); dev.push(`rejected ${rej}× before`); }
      const rb = refBonus(fam, req, pick.w); if (rb) { score += rb; why.push(`used in ${REF.label}`); }
      { const rh = ruleHit(fam, req); if (rh) { score += 30; why.push("team rule" + (rh.note ? ": " + String(rh.note).slice(0, 60) : "")); } }
      if (ADQSET && ADQSET.has(String(fam.model).toUpperCase())) { score += 20; why.push("ADQCC approved"); }     // ADQCC tender: an ADQCC product of the right type wins (all ADQCC products are outdoor fittings; Manu, 25 Nov 2026)
      const qs = quoteSupport(fam, req, pick.w);
      const tech = score;                                   // technical fit before history
      let hb = 0;
      // what Hansagreen actually quotes – recent quotations (this / last month) and design's own quotations weigh more
      // past quotations no longer push the choice (Manu, 26 Nov 2026: propose from DATABOOK, datasheets, brochures, product list and website – quotations are only the format)
      if (qs && USE_QH) { hb = Math.min(18, 2 + Math.round(3 * Math.log2(qs.quotes + 1)) + Math.round(2 * Math.log2(qs.recent + 1)) + (qs.own ? 2 : 0)) + (qs.close ? 4 : 0); score += hb; why.push(`quoted ${qs.n}× in ${qs.quotes} past quotation${qs.quotes > 1 ? "s" : ""}${qs.recent ? `, ${qs.recent} this/last month` : ""}${qs.close ? ` (${qs.close} at this rating)` : ""}`); }
      // products outside the DATABOOK: a website product quoted in 3+ quotations counts as verified; otherwise amber and never ahead of an equal DATABOOK product
      const tested = qs && qs.quotes >= 3;
      let src = pick.mem.src || "";
      if (src === "web" && tested) src = "";
      else if (src === "quote" && tested) dev.push("quoted regularly – model code still TBC");
      else if (src === "quote" || src === "web") { dev.push(src === "web" ? "not in DATABOOK – website product, confirm code / datasheet" : "not in DATABOOK – specs from past quotations, code TBC"); score = tech - 3; hb = 0; }
      const ab = areaBonus(req, fam.type), gb = guideBonus(req, fam.model) + ab, house = houseBonus(req, fam.model) + gb;
      if (ab < 0) why.push("product is for another area (indoor / outdoor / landscape / street)"); if (house > 0) why.push(gb > 0 ? "Hansagreen product guide: first choice for this kind of line" : "house standard for this kind of line");
      const fitIssue = dev.filter(d => !/DATABOOK|model code still TBC|customised/.test(d)).length > 0 || dimMiss || !!(req.cutout && sz.C && !(sz.C >= req.cutout.min - 3 && sz.C <= req.cutout.max + 3));
      out.push({ tech, hb, house, fitIssue, qh: qs || null, src, lenCap: pick.lenCap || null, perM: !!pick.perM, cut: pick.cut || null, wTotal: pick.wTotal || null, reqW: pick.reqW ?? null, reqLm: pick.reqLm ?? null,
        id: N(pick.mem.c) + (pick.custom ? "-" + pick.w : ""), type: fam.type, model: fam.model, code: codeFor(fam, pick), w: pick.w, custom: pick.custom, wOk: pick.ok, wMax: isCuttable(fam.model) ? Math.max(CAMEO_MAX, fam.wMax) : Math.max(fam.wMax, fam.wMaxList || 0),
        eff: pick.mem.e, ip: pick.mem.ip, size: pick.mem.sz, img: pick.mem.i, wty: WTY_OVR[fam.model] || pick.mem.wty || (fam.members.find(x => x.wty) || {}).wty || "", lumens: lm, tier, score, why, dev, raised: pick.raised || null });
    }
    // past quotations break ties between equally good products – they never beat a clearly better technical fit
    // IP is a must when it can be met: if any candidate reaches the asked IP, the ones below it drop back (Lighting Design, 23 Nov 2026)
    const rIP = ipDigits(req.ip);
    if (rIP && (req.ipAsked || (rIP[0] >= 5 && rIP[0] * 10 + rIP[1] <= 65)) && out.some(c => ipOK(ipDigits(c.ip), rIP))) for (const c of out) if (!ipOK(ipDigits(c.ip), rIP)) { c.score -= 45; c.tech -= 45; }
    // indoor IP asked (IP20 … IP44) → propose IP20 or IP44, never an IP65 fitting (Lighting Design, 23 Nov 2026)
    const lowIP = c => { const d = ipDigits(c.ip); return d && Number(String(d)[0]) <= 4; };
    if (rIP && Number(String(rIP)[0]) <= 4 && out.some(c => lowIP(c) && ipOK(ipDigits(c.ip), rIP))) for (const c of out) if (!lowIP(c)) { c.score -= 45; c.tech -= 45; }
    const topTech = Math.max(...out.map(c => c.tech));
    for (const c of out) if (c.fitIssue && topTech - c.tech > 4 && c.hb > 2) c.score = c.tech + 2;   // only a product with a real fit problem loses its history bonus
    for (const c of out) c.score += c.house || 0;     // house standards apply on top – deviations still show amber
    out.sort((a, b) => b.score - a.score);
    const seen = new Set(); return out.filter(c => (seen.has(c.model + c.type) ? false : seen.add(c.model + c.type))).slice(0, limit);
  }
  function histKey(req) { const lm = req.lumen?.v ? Math.round(req.lumen.v / 500) * 500 : req.watt?.v ? "W" + Math.round(req.watt.v / 5) * 5 : ""; return [req.fixture_type, req.ip, lm].join("|"); }

  /* ---------- datasheet evidence ---------- */
  function dsLookup(datasheets, cand) {
    const out = {};
    for (const ds of datasheets || []) {
      const match = (ds.models || []).some(m => N(m) === N(cand.model) || N(cand.code).startsWith(N(m).replace(/XXXXK$/, "")) && N(m).length > 3);
      if (!match) continue;
      for (const [k, v] of Object.entries(ds.params || {})) if (v && has(v.value) && !out[k]) out[k] = { ...v, source: ds.file, model: cand.model };
    }
    return out;
  }

  /* ---------- compliance matrix ---------- */
  const R = (param, req, off, result, evidence) => ({ param, req: req ?? "Not specified", off: off ?? "—", result, evidence: evidence || "" });
  function compliance(req, cand, opts = {}) {
    const rows = [], ds = dsLookup(opts.datasheets, cand), cat = "DATABOOK catalogue";
    const dsEv = k => ds[k] ? `Datasheet ${ds[k].source}${ds[k].page ? ", p." + ds[k].page : ""}` : "";
    // fixture type & mounting
    const tdef = TYPES[req.fixture_type];
    const chipReq = String(req.raw || "").match(/\b(cree|lumileds?|osram|nichia|samsung|seoul|citizen)\b/i);
    if (chipReq) rows.push(R("LED chip", chipReq[1], "Bridgelux (standard) – TBC", "To Confirm", "Bridgelux is standard; another chip only when confirmed"));
    const colourReq = String(req.raw || "").match(/\b(rgbw|rgb|tunable white|tunable|colour changing|color changing|dmx)\b/i);
    if (colourReq) { const okC = /facade|inground|spike|bollard|neon|strip|step|wall_washer|garden/.test(req.fixture_type || "") || /Façade|Inground|Neon|Strip|Bollard/i.test(cand.type || "");
      rows.push(R("Colour / control", colourReq[1].toUpperCase(), okC ? colourReq[1].toUpperCase() + " version" : "Not available in this family", okC ? "Complied" : "Deviation", okC ? "RGB / RGBW / tunable white available for façade, landscape, neon and strip lights (house rule)" : "RGB / tunable white only for façade, landscape, neon and strip lights")); }
    if (cand.nearest) rows.push(R("Fixture type", String(req.fixture_type || "as described").replace(/_/g, " "), cand.type, "Deviation", "Nearest available Hansagreen product – confirm with the client"));
    if (cand.src === "web") rows.push(R("Model code / datasheet", "Catalogue product", "Website product", "To Confirm", "Not in the DATABOOK – listed on hansagreen.com; confirm the model code and datasheet"));
    if (cand.src !== "quote" && /code TBC/i.test(cand.code || "")) rows.push(R("Model code / datasheet", "Catalogue product", "In the Hansagreen product list", "To Confirm", "Not in the DATABOOK – confirm the model code with the datasheet"));
    if (cand.src === "quote") rows.push(R("Model code / datasheet", "Catalogue product", "Specs from past quotations", "To Confirm", "Not in the DATABOOK – quoted before by Hansagreen; confirm the model code and datasheet"));
    rows.push(req.fixture_type ? R("Fixture type", req.fixture_type.replace(/_/g, " "), cand.type, tdef && tdef.primary.includes(cand.type) ? "Complied" : tdef && tdef.alt.includes(cand.type) ? "Deviation" : "Deviation", cat) : R("Fixture type", null, cand.type, "Not Applicable"));
    if (req.mounting) { const mt = MOUNT_OF_TYPE(cand.type); const ok = (MOUNT_EQUIV[mt] || [mt]).includes(req.mounting) || (MOUNT_EQUIV[req.mounting] || []).includes(mt); rows.push(R("Mounting", req.mounting, mt || "—", mt ? (ok ? "Complied" : "Deviation") : "To Confirm", cat)); }
    else rows.push(R("Mounting", null, MOUNT_OF_TYPE(cand.type), "Not Applicable"));
    // wattage
    const U = cand.perM ? "W/m" : "W";
    const wTxt = `${cand.w}${U}${cand.custom ? " (customised)" : ""}${cand.wTotal ? ` = ${cand.wTotal}W at L${cand.cut} mm` : ""}`;
    if (req.watt) {
      const v = cand.reqW != null ? cand.reqW : req.watt.v, op = req.watt.op;
      const ok = op === "max" ? cand.w <= v + 0.01 : op === "min" ? cand.w >= v - 0.01 : Math.abs(cand.w - v) <= Math.max(1, v * 0.1);
      const up = cand.raised && cand.wOk && op === "eq";
      rows.push(R("Wattage", `${op === "max" ? "≤ " : op === "min" ? "≥ " : ""}${v}${U}`, wTxt, cand.wOk ? (ok || up ? "Complied" : "Deviation") : "Deviation",
        up ? `Wattage raised from ${cand.raised.from}${U} to ${cand.w}${U} to achieve the specified ${Math.round(cand.raised.lm).toLocaleString("en-US")} lm${cand.perM ? "/m" : ""}${cand.raised.bodyUp ? ` – next body size (${cand.raised.bodyTo})` : ""}` : cand.custom ? `${cat} – customised within family range (max ${cand.wMax}${U})` : cat));
    } else rows.push(R("Wattage", null, wTxt, "Not Applicable", cat));
    if (!cand.wOk) rows[rows.length - 1].evidence = `Required output needs more than the family maximum (${cand.wMax}W)`;
    // lumens & efficacy
    const lmTxt = cand.lumens ? `${fmtLm(cand.lumens)}${cand.perM ? "/m" : ""} (calc.)` : "—";
    if (req.lumen) {
      const need = cand.reqLm != null ? cand.reqLm : req.lumen.min ?? req.lumen.v;
      const res = !cand.lumens ? "To Confirm" : cand.lumens[1] >= need * 0.95 && (req.lumen.max == null || cand.lumens[0] <= req.lumen.max * 1.15) ? "Complied" : "Deviation";
      rows.push(R("Lumen output", cand.reqLm != null ? `${cand.reqLm.toLocaleString("en-US")} lm/m` : req.lumen.min && req.lumen.max && req.lumen.min !== req.lumen.max ? `${Math.round(req.lumen.min).toLocaleString("en-US")}–${Math.round(req.lumen.max).toLocaleString("en-US")} lm` : `${Math.round(req.lumen.v).toLocaleString("en-US")} lm${req.lumenPerM && cand.perM ? "/m" : ""}`, lmTxt, res, "Power × catalogue efficacy (not photometric data)"));
    } else rows.push(R("Lumen output", null, lmTxt, "Not Applicable", "Power × catalogue efficacy"));
    const ef = effRange(cand.eff);
    const lmOK = req.lumen && req.lumen.v && cand.lumens && cand.lumens[1] >= (cand.reqLm ?? req.lumen.v) * 0.95;
    if (req.efficacy_min && ef && ef[1] < req.efficacy_min && lmOK && cand.wOk) rows.push(R("Efficacy", `≥ ${req.efficacy_min} lm/W`, cand.eff, "Not Applicable", `Below the client's lm/W – the specified lumens are met by raising the wattage to ${cand.w}W (house rule)`));
    else if (req.efficacy_min) rows.push(R("Efficacy", `≥ ${req.efficacy_min} lm/W`, cand.eff || "—", !ef ? "To Confirm" : ef[1] >= req.efficacy_min ? (ef[0] >= req.efficacy_min ? "Complied" : "To Confirm") : "Deviation", cat));
    else rows.push(R("Efficacy", null, cand.eff || "—", "Not Applicable", cat));
    // IP / IK
    const rip = ipDigits(req.ip), oip = ipDigits(cand.ip);
    rows.push(rip ? R("IP rating", req.ipAsked ? `${req.ipAsked} (IP65 offered – house rule)` : req.ip, cand.ip || "—", !oip ? "To Confirm" : ipOK(oip, rip) ? "Complied" : "Deviation", cat) : R("IP rating", null, cand.ip || "—", "Not Applicable", cat));
    if (req.ik != null) rows.push(ds.ik ? R("IK rating", `IK${String(req.ik).padStart(2, "0")}`, `IK${ds.ik.value}`, num(ds.ik.value) >= req.ik ? "Complied" : "Deviation", dsEv("ik")) : R("IK rating", `IK${String(req.ik).padStart(2, "0")}`, "Not in catalogue", "To Confirm", "No datasheet value"));
    // CCT
    if (req.cct.length) { const ok = req.cct.every(c => CCT_AVAILABLE.includes(c)); rows.push(R("CCT", req.cct.map(c => c + "K").join(" / "), ok ? req.cct.map(c => c + "K").join(" / ") : "3000K / 4000K / 6500K", ok ? "Complied" : "Deviation", ok ? "Standard 3000K / 4000K / 6500K; 2700K / 5000K / 6000K on request (house rule)" : "Standard CCT options 3000K / 4000K / 6500K; 2700K / 5000K / 6000K on request")); }
    else rows.push(R("CCT", null, "3000K / 4000K / 6500K (TBC)", "Not Applicable"));
    // CRI / UGR / beam
    const viaDs = (label, reqTxt, key, test, unit = "") => ds[key] ? R(label, reqTxt, `${ds[key].value}${unit}`, test(num(ds[key].value)) ? "Complied" : "Deviation", dsEv(key)) : R(label, reqTxt, "Not in catalogue", "To Confirm", "No datasheet value");
    if (req.cri_min != null && !ds.cri && req.cri_min <= 90) rows.push(R("CRI", `≥ Ra${req.cri_min}`, req.cri_min > 80 ? "CRI ≥90" : "CRI ≥80", "Complied", "Hansagreen house standard – CRI ≥80 or ≥90 offered (Lighting Design, 22 Nov 2026)"));
    else if (req.cri_min != null) rows.push(viaDs("CRI", `≥ Ra${req.cri_min}`, "cri", v => v >= req.cri_min)); else rows.push(R("CRI", null, ds.cri ? `Ra${ds.cri.value}` : "—", "Not Applicable", dsEv("cri")));
    if (req.ugr_max != null) rows.push(viaDs("UGR", `≤ ${req.ugr_max}`, "ugr", v => v <= req.ugr_max)); else rows.push(R("UGR", null, ds.ugr ? ds.ugr.value : "—", "Not Applicable", dsEv("ugr")));
    const webB = ((root.HG_WEB || {})[String(cand.model || "").toUpperCase()] || {}).beams || [];
    if (req.beam != null && webB.length) { const nb = webB.reduce((b, x) => Math.abs(x - req.beam) < Math.abs(b - req.beam) ? x : b, webB[0]);
      rows.push(R("Beam angle", `${req.beam}°`, `${nb}° (nearest on product page)`, Math.abs(nb - req.beam) <= Math.max(5, req.beam * 0.15) ? "Complied" : "Deviation", "Hansagreen product page")); }
    else if (req.beam != null) rows.push(viaDs("Beam angle", `${req.beam}°`, "beam", v => Math.abs(v - req.beam) <= Math.max(5, req.beam * 0.15), "°"));
    // dimensions / cut-out
    const sz = parseSize(cand.size);
    const dk = Object.keys(req.dims || {});
    const cut = isCuttable(cand.model) && req.dims && req.dims.L ? cutLen(req.dims.L) : null;
    if (cut) {
      const others = dk.filter(k => k !== "L").map(k => [k, req.dims[k], sz[k]]).filter(x => x[2]);
      const res = others.every(([, r, o]) => Math.abs(o - r) / r <= 0.1) ? "Complied" : "Deviation";
      rows.push(R("Dimensions", dk.map(k => `${k}${req.dims[k]}`).join(" x ") + " mm", `L${cut} mm (cut to length)${sz.W ? `, W${sz.W}` : ""}${sz.H ? `, H${sz.H}` : ""}`, res,
        `Cuttable in ${CUT_STEP} mm steps – specified L${req.dims.L} mm rounded up to L${cut} mm`));
    } else if (dk.length) {
      // round downlights: "Ø89" is met by the nearest of body diameter and cut-out
      const round = /Downlight|Spotlight|Gimbal|Inground/i.test(cand.type) && !req.cutout;
      const diffs = dk.map(k => [k, req.dims[k], k === "D" && round && sz.C && Math.abs(sz.C - req.dims.D) < Math.abs((sz.D || 1e9) - req.dims.D) ? sz.C : sz[k]]).filter(x => x[2]);
      const res = !diffs.length ? "To Confirm" : diffs.every(([, r, o]) => Math.abs(o - r) / r <= 0.1) ? "Complied" : "Deviation";
      rows.push(R("Dimensions", dk.map(k => `${k}${req.dims[k]}`).join(" x ") + " mm", cand.size || "—", res, cat));
    } else rows.push(R("Dimensions", null, cand.size || "—", "Not Applicable", cat));
    if (req.cutout) rows.push(R("Cut-out", `Ø${Math.round(req.cutout.min)}–${Math.round(req.cutout.max)} mm`, sz.C ? `Ø${sz.C}${sz.C2 ? "x" + sz.C2 : ""} mm` : "Not in catalogue", !sz.C ? "To Confirm" : sz.C >= req.cutout.min - 3 && sz.C <= req.cutout.max + 3 ? "Complied" : "Deviation", sz.C ? cat : "No cut-out in catalogue"));
    // control
    if (req.control) {
      const c = req.control.toLowerCase();
      const v110 = /\b1\s*[-–]?\s*10\s*v/.test(c), v010 = /\b0\s*[-–]?\s*10\s*v/.test(c);
      const off = /dali/.test(c) ? (/dt.?8/.test(c) ? "DALI DT8" : "DALI Dimmable") : v010 ? "0-10V Dimmable" : v110 ? "1-10V Dimmable" : /phase|leading|trailing/.test(c) ? "Phase Dimmable" : /triac/.test(c) ? "Triac Dimmable" : /on.?off|non.?dim|switch/.test(c) ? "On/Off" : "";
      rows.push(R("Driver / control", req.control, off || "Not in standard options", off ? (/dali.?2|d4i|casambi|zigbee|bluetooth/.test(c) ? "To Confirm" : "Complied") : "To Confirm", "Standard driver options: On/Off, Phase, Triac, 0-10V, 1-10V, DALI, DALI DT8 (Lighting Design, 22 Nov 2026)"));
    } else rows.push(R("Driver / control", null, "On/Off", "Not Applicable"));
    // emergency
    const e = req.emergency, ec = emergencyClass(req);
    if (e.required) {
      if (ec.cls === "separate") rows.push(R("Emergency", ec.label, "Not in our product range", "Excluded", "Dedicated emergency fittings are not in the DATABOOK"));
      else if (ec.cls === "central") { rows.push(R("Emergency", ec.label, "Mains luminaire on central supply", "To Confirm", "Driver compatibility with the central system to be confirmed")); }
      else {
        const kitDs = ds.em_compatible, kit = emKit(cand, req), HR = "Hansagreen house rule – Lighting Design, 22 Nov 2026";
        if (kitDs) rows.push(R("Emergency kit", ec.label, "EM kit compatible", /yes|true|compatible/i.test(String(kitDs.value)) ? "Complied" : "Deviation", dsEv("em_compatible")));
        else if (kit === "no") rows.push(R("Emergency kit", ec.label, "Not available for this fitting", "Deviation", HR + ": no emergency kit for strip, flood, high bay and street lights – separate emergency fitting"));
        else if (kit === "integral" || kit === "remote") rows.push(R("Emergency kit", ec.label, kit === "remote" ? "5W Tridonic kit in remote box, 3 h" : "5W Tridonic kit, 3 h", "Complied", HR));
        else rows.push(R("Emergency kit", ec.label, "5W Tridonic kit, 3 h", "To Confirm", "Kit compatibility with this fitting not confirmed"));
        rows.push(R("Emergency duration", e.duration_h ? `${e.duration_h} h` : "Not specified", ds.em_duration ? `${ds.em_duration.value} h` : "3 h (standard kit)", e.duration_h ? (num(ds.em_duration?.value ?? 3) >= e.duration_h ? "Complied" : "Deviation") : "Not Applicable", ds.em_duration ? dsEv("em_duration") : "Company standard 3-hour kit"));
        rows.push(R("Maintained / non-maintained", /non.?maint/i.test(e.type) ? "Non-maintained" : /maint/i.test(e.type) ? "Maintained" : "Not specified", ds.em_mode ? ds.em_mode.value : "Not verified", /maint/i.test(e.type) ? (ds.em_mode ? (N(ds.em_mode.value).includes(N(/non.?maint/i.test(e.type) ? "NON" : "MAINT")) ? "Complied" : "To Confirm") : "To Confirm") : "Not Applicable", dsEv("em_mode")));
        rows.push(R("Self-test", e.self_test ? "Required" : "Not specified", "Self-test kit", e.self_test ? "Complied" : "Not Applicable", "Company standard kit is self-test"));
        if (e.battery) rows.push(R("Battery type", e.battery, ds.em_battery ? ds.em_battery.value : "Not verified", ds.em_battery ? (N(ds.em_battery.value).includes(N(e.battery).slice(0, 4)) ? "Complied" : "Deviation") : "To Confirm", dsEv("em_battery")));
        if (e.em_lumen) rows.push(R("Emergency lumen output", `≥ ${e.em_lumen} lm`, ds.em_lumen ? `${ds.em_lumen.value} lm` : "Not verified", ds.em_lumen ? (num(ds.em_lumen.value) >= e.em_lumen ? "Complied" : "Deviation") : "To Confirm", dsEv("em_lumen")));
      }
    }
    return rows;
  }

  /* overall status: never Complied without evidence for every stated parameter */
  function overall(rows) {
    const stated = rows.filter(r => r.result !== "Not Applicable");
    if (stated.some(r => r.result === "Excluded")) return "Excluded";
    if (stated.some(r => r.result === "Deviation")) return "Deviation";
    if (stated.some(r => r.result === "To Confirm")) return "To Confirm";
    return "Complied";
  }

  /* professional explanation built from the evidence (the AI rationale is added separately) */
  const lc = p => /^(IP|IK|CRI|UGR|CCT)\b/.test(p) ? p : p.charAt(0).toLowerCase() + p.slice(1);
  function explain(req, cand, rows, rationale) {
    const ok = rows.filter(r => r.result === "Complied").map(r => lc(r.param));
    const dev = rows.filter(r => r.result === "Deviation").map(r => `${lc(r.param)} (${r.off} vs ${r.req})`);
    const tbc = rows.filter(r => r.result === "To Confirm").map(r => lc(r.param));
    let s = `Proposed Hansagreen ${cand.model} (${cand.code.replace(/XXXXK$/, "")}${cand.custom ? `, customised ${cand.w}W` : ""})`;
    s += ok.length ? ` because it satisfies the ${ok.slice(0, 6).join(", ")}${ok.length > 6 ? " and other stated parameters" : ""}.` : ".";
    if (rationale) s += " " + String(rationale).trim().replace(/\s+/g, " ").replace(/([^.])$/, "$1.");
    if (dev.length) s += ` Deviation: ${dev.join("; ")}.`;
    if (tbc.length) s += ` Not verified in the catalogue or datasheets: ${tbc.join(", ")} – technical confirmation required.`;
    return s;
  }

  function remarks(rows, cand) {
    const parts = []; if (cand.lumens) parts.push(fmtLm(cand.lumens) + ".");
    // point by point, short – colleagues only read what to check (Manu, 26 Nov 2026)
    rows.filter(r => r.result === "Deviation").forEach(r => parts.push(`• Deviation – ${r.param}: ${r.off} vs ${r.req}`));
    const tbc = rows.filter(r => r.result === "To Confirm").map(r => r.param); if (tbc.length) parts.push("• To confirm: " + tbc.join(", "));
    return parts.join("\n");
  }

  /* ---------- mismatch audit: catches what colleagues reported (strip line → neon, wrong size, lumens far off …) ---------- */
  const KW = [
    [/neon/i, ["Neon Flex LED Strip Light"], "neon flex"],
    [/\bstrip\b|\btape\b/i, ["LED Strip Light", "COB Strip Light"], "strip light"],
    [/fib(?:re|er)[\s-]*optic|chandelier/i, [], "fibre optic / chandelier (not in range)"],
    [/in-?ground|burial|\buplight/i, ["LED Inground Light"], "in-ground light"],
    [/bollard/i, ["LED Bollard Light", "LED Column Light"], "bollard"],
    [/street\s*light/i, ["LED Street Light", "LED Solar Street Light"], "street light"],
    [/high\s*-?bay/i, ["LED Highbay Light", "LED Linear Highbay Light"], "high bay"],
    [/flood|projector|spike/i, ["LED Flood Light", "LED Façade Light", "LED Linear Façade Light"], "floodlight / projector"],
    [/panel/i, ["LED 60x60 Panel Light", "LED 30x120 Panel Light", "LED 60x120 Panel Light", "LED 15x120 Panel Light", "LED 20x120 Panel Light"], "panel"],
    [/down\s*-?light|\bDL\b/i, ["LED Recessed Downlight", "LED Surface Downlight", "LED Pendant Downlight", "LED Recessed Spotlight", "LED Gimbal Light"], "downlight"],
    [/bulkhead/i, ["LED Bulkhead Light", "LED Wall Light"], "bulkhead"],
    [/batten|weather\s*proof|vapou?r\s*proof|water\s*proof\s*linear/i, ["LED Weatherproof Light", "LED Vandal Proof Light"], "batten / weatherproof"],
    [/mirror/i, ["LED Mirror Light"], "mirror light"],
    [/\btrack\b/i, ["LED Track Mounted Light", "LED Magnetic Track Mounted Light"], "track light"],
    [/step\s*light|stair\s*light|ramp/i, ["LED Ramp Light", "LED Inground Light", "LED Wall Light"], "step light"],
    [/pole\s*top|post\s*top/i, ["LED Pole Top Light"], "post-top light"],
  ];
  /* item: { req, cand (selected candidate), model, product_type, raw } → [{ cat, text }] */
  function audit(req, cand, raw) {
    const out = []; raw = String(raw || (req && req.raw) || "");
    if (!req) return out;
    const kw = KW.find(k => k[0].test(raw));
    if (req.not_in_range && cand) out.push({ cat: "range", text: `${req.not_in_range}, but ${cand.model} is proposed – mark as not in range.` });
    if (!cand) return out;
    const neonOK = /neon/i.test(cand.type) && /strip|tape/i.test(raw) && (/ip\s?6[78]|fa[cç]ade|side.?bend|top.?bend|3d.?bend/i.test(raw) || /IP6[78]/.test(req.ip || ""));
    if (kw && kw[1].length && !kw[1].includes(cand.type) && !neonOK) out.push({ cat: "type", text: `The line is a ${kw[2]}, but a ${cand.type.replace(/^LED /, "").toLowerCase()} (${cand.model}) is proposed.` });
    if (kw && !kw[1].length) out.push({ cat: "range", text: `The line is a ${kw[2]} – a luminaire should not be forced onto it.` });
    if (/W\s*\/\s*m|lm\s*\/\s*m/i.test(raw) && !req.watt && !req.lumen) out.push({ cat: "permetre", text: "Per-metre values (W/m, lm/m) in the description were not read." });
    const need = cand.reqLm != null ? cand.reqLm : req.lumen ? req.lumen.v : null;
    if (need && cand.lumens) {
      if (cand.lumens[1] < need * 0.9) out.push({ cat: "lumens", text: `Lumens ${fmtLm(cand.lumens)}${cand.perM ? "/m" : ""} are ${Math.round((1 - cand.lumens[1] / need) * 100)}% below the ${Math.round(need).toLocaleString("en-US")} lm${cand.perM ? "/m" : ""} asked.` });
      else if (cand.lumens[0] > need * 1.35) out.push({ cat: "lumens", text: `Lumens ${fmtLm(cand.lumens)}${cand.perM ? "/m" : ""} are far above the ${Math.round(need).toLocaleString("en-US")} lm asked (oversized).` });
    }
    const wNeed = cand.reqW != null ? cand.reqW : req.watt && req.watt.op === "eq" ? req.watt.v : null;
    if (wNeed && !cand.raised && Math.abs(cand.w - wNeed) / wNeed > 0.3) out.push({ cat: "watt", text: `Proposed ${cand.w}${cand.perM ? "W/m" : "W"} vs ${wNeed}${cand.perM ? "W/m" : "W"} asked.` });
    if (!cand.wOk) out.push({ cat: "watt", text: (cand.dev || []).find(d => /below the|needs ~/.test(d)) || "Wattage outside the family range." });
    const sz = parseSize(cand.size);
    if (req.dims && req.dims.D && /Downlight|Spotlight|Gimbal|Inground/i.test(cand.type)) {
      const opts = [sz.D, sz.C].filter(Boolean);
      if (opts.length && Math.min(...opts.map(v => Math.abs(v - req.dims.D) / req.dims.D)) > 0.3) out.push({ cat: "size", text: `Size Ø${opts.join(" / cut-out Ø")} mm vs Ø${req.dims.D} mm asked – look for a nearer diameter.` });
    }
    if (req.cutout && sz.C && (sz.C < req.cutout.min - 10 || sz.C > req.cutout.max + 10)) out.push({ cat: "size", text: `Cut-out Ø${sz.C} mm vs Ø${Math.round((req.cutout.min + req.cutout.max) / 2)} mm asked.` });
    if (req.dims && req.dims.L && !isCuttable(cand.model) && !cand.perM && sz.L && Math.abs(sz.L - req.dims.L) / req.dims.L > 0.3) out.push({ cat: "size", text: `Length L${sz.L} mm vs L${req.dims.L} mm asked.` });
    const rip = ipDigits(req.ip), oip = ipDigits(cand.ip);
    if (rip && oip && !ipOK(oip, rip)) out.push({ cat: "ip", text: `${cand.ip} offered, ${req.ip} asked.` });
    return out;
  }
  const AUDIT_LABEL = { type: "Wrong fixture type", image: "Image / code mismatch", lumens: "Lumens off", watt: "Wattage off", size: "Size / cut-out off", ip: "IP lower", permetre: "Per-metre values missed", range: "Not in range", code: "Model code", other: "Other" };
  function issueCat(text) {
    const t = String(text || "").toLowerCase();
    return /neon|strip|downlight|panel|bollard|flood|wrong (product|fixture|type)|\btype\b/.test(t) ? "type" : /photo|image|picture|pic\b/.test(t) ? "image" : /lumen|\blm\b/.test(t) ? "lumens" : /watt|\bw\b/.test(t) ? "watt"
      : /size|cut.?out|diameter|ø|length|dimension/.test(t) ? "size" : /\bip\s?\d|ip rating/.test(t) ? "ip" : /code|model no/.test(t) ? "code" : /not in (our )?range|fibre|chandelier/.test(t) ? "range" : "other";
  }

  root.HGMatch = { houseEff, setRules, getRules: () => RULES, ipBand, setAdq, getAdq: () => ADQSET, setRef, getRef: () => REF, emKit, houseSpec, houseBonus, audit, AUDIT_LABEL, issueCat, qAge, initQuotes, quoteSupport, quoteLines, quoteInfo, TYPES, TYPE_KEYS, isCuttable, cutLen, CCT_AVAILABLE, CONTROLS, init, normReq, rank, compliance, overall, explain, remarks, emergencyClass, findByCode, parseSize, effRange, ipDigits, histKey, chooseWatt, fmtLm, dsLookup,
    get families() { return FAM; } };
})(typeof window !== "undefined" ? window : globalThis);

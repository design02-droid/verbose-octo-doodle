/* master check (27 Nov 2026): editors may count as owners – only Manu's own account is the master */
/* option / accessory rows (1a, 1b, 7b profile, 7c driver – Manu, 27 Nov 2026): an empty one is left out of every download */
window.HGlive = it => !(it && it.sub && !it.model);
window.HGisMaster = async function (u) {
  /* desktop app: master is decided by email (masterEmails in the server config), and the server enforces it on every write */
  try { u = u || await window.claude?.use("user"); return !!(u && u.isMaster && await u.isMaster()); } catch (e) { return false; }
};
/* Hansagreen BOQ Analyzer – pure logic (no DOM). Shared by the page and the offline tests. */
(function (root) {
  const UFT = [[0, .36], [0.6, .36], [0.8, .43], [1.0, .48], [1.25, .53], [1.5, .57], [2.0, .62], [2.5, .66], [3.0, .68], [4.0, .72], [5.0, .74]];
  const MF = 0.8;

  function uf(k) { let v = UFT[0][1]; for (const [kk, u] of UFT) if (k >= kk) v = u; return v; }

  // "50W" / "45W (customised)" -> 50 ; "134-144 lm/W" -> 139
  function num(s) { const m = String(s || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : NaN; }
  // "2x8W" -> 16 (twin-head wall lights), otherwise the first number
  function pw(s) { const m = String(s || "").match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*W/i); return m ? +m[1] * +m[2] : num(s); }
  function effMid(s) {
    const m = String(s || "").match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/);
    if (m) return (parseFloat(m[1]) + parseFloat(m[2])) / 2;
    return num(s);
  }
  function itemLumens(it) {
    const w = pw(it.power), e = effMid(it.efficacy);
    return (w > 0 && e > 0) ? Math.round(w * e) : NaN;
  }
  function kindOf(it) {
    const t = (String(it.product_type || "") + " " + String(it.model || "")).toUpperCase();
    if (/PANEL|60X60|600X600/.test(t)) return "PNL";
    if (/DOWNLIGHT|SPOT/.test(t)) return "DL";
    if (/BULKHEAD/.test(t)) return "BLK";
    return "LIN";
  }

  // One room: lumen method + grid layout (same method as the Mater Dei schedule)
  function calcRoom(room, item) {
    const A = +room.area, L0 = +room.L || Math.sqrt(A * 2), W0 = +room.W || Math.sqrt(A / 2), hm = +room.hm || 3, lux = +room.lux || 0;
    if (!(A > 0) || !(lux > 0) || !item) return null;
    const flux = itemLumens(item); if (!(flux > 0)) return null;
    const L = Math.sqrt(A * L0 / W0), W = A / L;
    const K = +(L * W / (hm * (L + W))).toFixed(2);
    const kind = kindOf(item);
    const u = +(uf(K) * (kind === "PNL" ? 0.95 : 1)).toFixed(2);
    const n = Math.max(1, Math.ceil(lux * A / (flux * u * MF)));
    const shr = { LIN: 1.5, PNL: 1.25, DL: 1.2, BLK: 1.5 }[kind], cap = { LIN: 4, PNL: 2.8, DL: 2.5, BLK: 4 }[kind];
    const smax = Math.max(shr * hm, cap);
    let best = null;
    for (let nx = 1; nx <= 40; nx++) for (let ny = 1; ny <= 20; ny++) {
      if (nx * ny < n || L / nx > smax || W / ny > smax) continue;
      if (kind === "LIN" && nx > 1 && L / nx < 2.0) continue;
      const key = [nx * ny, Math.abs(L / nx - W / ny)];
      if (!best || key[0] < best[0][0] || (key[0] === best[0][0] && key[1] < best[0][1])) best = [key, nx, ny];
    }
    const nx = best ? best[1] : Math.max(1, Math.ceil(L / smax)), ny = best ? best[2] : Math.max(1, Math.ceil(W / smax));
    const qty = nx * ny;
    const em = room.em === "pack" ? Math.min(qty, Math.max(1, Math.ceil(A / 26))) : 0;
    return { L: +L.toFixed(1), W: +W.toFixed(1), K, UF: u, flux, n, nx, ny, qty, em, normal: qty - em };
  }

  // Totals per BOQ item sn (normal fittings to fitting_sn, emergency to em_sn or fitting_sn)
  function totals(rooms, items) {
    const bySn = Object.fromEntries((items || []).map(i => [String(i.sn), i]));
    const t = {};
    for (const r of rooms || []) {
      const it = bySn[String(r.fitting_sn)]; const c = calcRoom(r, it); r._calc = c;
      if (!c) continue;
      const fs = String(r.fitting_sn), es = String(r.em_sn || "");
      if (es && bySn[es]) { t[fs] = (t[fs] || 0) + c.normal; t[es] = (t[es] || 0) + c.em; }
      else t[fs] = (t[fs] || 0) + c.qty;
    }
    return t;
  }

  // Split long text into chunks at line breaks
  function chunk(text, size) {
    const out = []; let cur = "";
    for (const line of String(text).split("\n")) {
      if (cur.length + line.length + 1 > size && cur) { out.push(cur); cur = ""; }
      cur += line + "\n";
    }
    if (cur.trim()) out.push(cur);
    return out;
  }

  function classify(name, text, hasImages) {
    const n = name.toLowerCase();
    if (/\.(dwg|dxf|rvt|ifc|skp)$/.test(n)) return "skip";
    if (/\.(xlsx|xls|csv)$/.test(n)) return "boq";
    if (/schedule|boq|bill of quant|estimate|pricing|price/.test(n)) return "boq";
    if (hasImages && !text) return /plan|layout|level|drawing|elev|section|floor/.test(n) ? "drawing" : "boq";
    if (/plan|layout|drawing|elevation|section/.test(n)) return "drawing";
    return "spec";
  }


  // ---------- deterministic catalogue validation ----------
  const N = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const strip = x => N(x).replace(/(3000|4000|6500|XXXX)K$/, "");
  function findIn(cat, it) {
    const code = strip(it.model_no);
    if (code) {
      // several products can share a code (SPL-PR-xx-RD): prefer the one with the same model / type
      const ex = cat.filter(c => strip(c.c) === code);
      let hit = ex.length > 1 ? (ex.find(c => N(c.m) === N(it.model)) || ex.find(c => N(c.t) === N(it.product_type)) || ex[0]) : ex[0];
      if (!hit) hit = cat.find(c => code.startsWith(strip(c.c)) || strip(c.c).startsWith(code));
      if (hit) return hit;
    }
    const m = N(it.model);
    return m ? cat.find(c => N(c.m) === m) : null;
  }
  const fmtEff = e => String(e || "").replace(/\s*lm\/W/i, "").replace(/-/, "–") + " lm/W";
  function prettySize(s) { return String(s || "").replace(/x/g, " x ").replace(/\s+/g, " ").replace(/mm$/i, " mm").trim(); }
  function lumRange(w, eff) {
    const m = String(eff || "").match(/(\d+)\s*[-–]\s*(\d+)/); if (!m || !(w > 0)) return null;
    return [Math.round(w * +m[1] / 10) * 10, Math.round(w * +m[2] / 10) * 10];
  }
  // Returns {checks:[{level:"ok"|"fix"|"warn", text}], lumens:[min,max]|null}; may correct fields of `it` in place.
  function validateItem(it, cat) {
    const checks = [];
    const isProd = it.status !== "Excluded" && it.model && !/not in our/i.test(it.model);
    if (!isProd) return { checks, lumens: null };
    const hit = findIn(cat, it);
    if (!hit) { checks.push({ level: "warn", text: `Model "${it.model_no || it.model}" not found in the catalogue – check the product.` }); return { checks, lumens: null }; }
    const fam = cat.filter(c => N(c.m) === N(hit.m) && c.t === hit.t);
    const watts = fam.map(c => pw(c.p)).filter(x => x > 0).sort((a, b) => a - b);
    const maxW = watts[watts.length - 1], minW = watts[0];
    let w = pw(it.power);
    if (!(w > 0)) { w = num(hit.p); it.power = hit.p; checks.push({ level: "fix", text: `Power set to ${hit.p} from catalogue.` }); }
    if (w > maxW * 1.001) checks.push({ level: "warn", text: `${w}W is above the ${hit.m} family maximum (${maxW}W) – choose a bigger family.` });
    // housing = smallest family member with power >= requested
    const house = fam.filter(c => pw(c.p) >= w - 0.001).sort((a, b) => pw(a.p) - pw(b.p))[0] || hit;
    const custom = !watts.includes(w);
    if (custom && !/customi[sz]ed/i.test(it.power)) { it.power = `${w}W (customised)`; checks.push({ level: "fix", text: "Marked wattage as customised." }); }
    if (!custom && /customi[sz]ed/i.test(it.power)) { it.power = `${w}W`; }
    const eff = fmtEff(house.e);
    if (N(it.efficacy) !== N(eff)) { if (it.efficacy) checks.push({ level: "fix", text: `Efficacy corrected to ${eff} (catalogue).` }); it.efficacy = eff; }
    const ip = (house.ip || "").replace(/\s/g, "");
    if (ip && N(it.ip) !== N(ip)) { if (it.ip) checks.push({ level: "fix", text: `IP corrected to ${ip} (catalogue).` }); it.ip = ip; }
    const sz = prettySize(house.sz);
    if (sz && N(it.size) !== N(sz)) { if (it.size) checks.push({ level: "fix", text: "Size taken from catalogue." }); it.size = sz; }
    if (N(it.model_no) !== N(house.c) && !N(it.model_no).startsWith(strip(house.c))) { it.model_no = house.c.replace(/XXXXK$/, it.cct && /^\d{4}K$/.test(it.cct.trim()) ? it.cct.trim() : "XXXXK"); checks.push({ level: "fix", text: `Model No. set to ${it.model_no}.` }); }
    if (custom) it.model_no = it.model_no.replace(/\s*\(.*\)$/, "") + ` (${w}W)`;
    const lum = lumRange(w, eff);
    // requirement checks
    const req = String(it.requirement || "");
    const reqIP = (req.match(/IP\s?(\d)(\d)/i) || []);
    const offIP = (ip.match(/IP(\d)(\d)/i) || []);
    if (reqIP[0] && offIP[0] && (+offIP[1] < +reqIP[1] || +offIP[2] < +reqIP[2])) {
      checks.push({ level: "warn", text: `Offered ${ip} is lower than required IP${reqIP[1]}${reqIP[2]}.` });
      if (it.status === "Complied") it.status = "Deviation";
      if (!/IP/i.test(it.remarks || "")) it.remarks = `${(it.remarks || "").trim()} ${ip} vs IP${reqIP[1]}${reqIP[2]} required.`.trim();
    }
    const reqLm = req.replace(/,/g, "").match(/(\d{3,6})\s*(?:[-–]\s*(\d{3,6}))?\s*lm(?!\/)/i);
    if (reqLm && lum) {
      const need = +reqLm[1];
      if (lum[1] < need * 0.95) {
        checks.push({ level: "warn", text: `Output ${lum[0].toLocaleString()}–${lum[1].toLocaleString()} lm is below the required ${need.toLocaleString()} lm.` });
        if (it.status === "Complied") it.status = "Deviation";
      }
    }
    if (!checks.some(c => c.level === "warn")) checks.unshift({ level: "ok", text: "Verified against catalogue." });
    return { checks, lumens: lum };
  }

  root.HGEngine = { uf, num, pw, effMid, itemLumens, kindOf, calcRoom, totals, chunk, classify, MF, UFT, validateItem, findIn, lumRange };
})(typeof window !== "undefined" ? window : globalThis);

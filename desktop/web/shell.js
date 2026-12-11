/* Workspace shell: navigation, home dashboard, workflow stepper, catalogue browser.
   Loaded after app.js; uses its globals (projects, datasheets, history, DATA, result, isExample, sample). */
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const VIEWS = ["home", "proposal", "projects", "plans", "catalogue", "quotes", "issues", "datasheets"];
  let current = "home", demo = false;

  /* ---------- routing ---------- */
  function go(v, opts = {}) {
    if (!VIEWS.includes(v)) v = "home";
    current = v;
    VIEWS.forEach(x => { $("v-" + x).hidden = x !== v; });
    document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("on", a.dataset.view === v));
    const el = $("v-" + v);
    $("viewTitle").textContent = el.dataset.title; $("crumb").textContent = "Hansagreen LED · " + el.dataset.crumb;
    $("topNew").hidden = v === "proposal";
    document.body.classList.remove("navopen");
    try { window.history.replaceState(null, "", "#" + v); } catch (e) {}
    if (!opts.keepScroll) window.scrollTo({ top: 0 });
    if (v === "home") renderHome();
    if (v === "catalogue") renderCat(true);
    if (v === "quotes") renderQH(true);
    if (v === "issues" && window.renderIssues) window.renderIssues();
    if (v === "proposal") syncSteps();
  }
  document.querySelectorAll(".nav a").forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.view); });
  document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) { e.preventDefault(); go(g.dataset.go); } });
  $("burger").onclick = () => document.body.classList.add("navopen");
  $("scrim").onclick = () => document.body.classList.remove("navopen");

  const newProposal = () => { if (demo) closeDemo(); go("proposal"); setTimeout(() => $("drop").focus({ preventScroll: true }), 50); };
  $("topNew").onclick = newProposal; $("heroNew").onclick = newProposal;

  /* ---------- demo proposal (example data) ---------- */
  $("heroDemo").onclick = () => {
    if (result) { go("proposal"); return; }          // a real proposal is open – show it instead
    demo = true; $("demoNote").hidden = false;
    ["secProp", "secPrev"].forEach(i => $(i).hidden = false); $("secQuote").hidden = false;
    try { render(); showPageView(true); } catch (e) {}
    go("proposal"); setTimeout(() => $("secQuote").scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  function closeDemo() {
    demo = false; $("demoNote").hidden = true;
    if (!result) ["secProp", "secPrev", "secQuote", "secQt", "engBar"].forEach(i => $(i).hidden = true);
    syncSteps();
  }
  $("demoExit").onclick = () => { closeDemo(); window.scrollTo({ top: 0, behavior: "smooth" }); };

  /* ---------- workflow stepper ---------- */
  const STEP = ["secUp", "secFix", "secQuote", "secPrev", "secQt"];
  function syncSteps() {
    const vis = STEP.map(id => id === "secUp" || !$(id).hidden);
    const last = vis.lastIndexOf(true);
    document.querySelectorAll("#wsteps button").forEach((b, i) => {
      b.disabled = !vis[i]; b.classList.toggle("done", vis[i] && i < last); b.classList.toggle("cur", i === last);
    });
    try {
      if (typeof fixtures !== "undefined" && fixtures.length) $("wsFix").textContent = `${fixtures.length} lines consolidated`;
      if (result && result.items) {
        const c = result.items.filter(i => i.status === "Complied").length;
        const g = result.items.filter(i => window.HGQuote && HGQuote.light(i) === "green").length; $("wsRev").textContent = `${result.items.length} lines · ${g} complied`;
      }
    } catch (e) {}
  }
  document.querySelectorAll("#wsteps button").forEach(b => b.onclick = () => { let el = $(b.dataset.step); if (el && !el.hidden) el.scrollIntoView({ behavior: "smooth", block: "start" }); });

  // app.js reveals sections as the pipeline advances → jump to the workspace and the newest step
  const watched = ["secFix", "secQuote", "secPrev", "secQt"];
  const mo = new MutationObserver(muts => {
    let opened = null;
    muts.forEach(m => { if (!m.target.hidden && m.oldValue !== null) opened = m.target; });
    if (opened && !demo) {
      if (current !== "proposal") { go("proposal", { keepScroll: true }); setTimeout(() => { const tgt = !$("secQuote").hidden ? $("secQuote") : opened; tgt.scrollIntoView({ behavior: "smooth", block: "start" }); }, 120); }
      $("demoNote").hidden = true;
    }
    syncSteps();
  });
  watched.forEach(id => mo.observe($(id), { attributes: true, attributeFilter: ["hidden"], attributeOldValue: true }));

  /* ---------- home ---------- */
  const SI = {
    proj: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    lines: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    chk: '<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"/><path d="M8 12l3 3 5-6"/>',
    clk: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    ds: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7M9 8h3"/>',
    fb: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
  };
  const stat = (ic, v, t) => `<div class="stat"><div class="ic"><svg viewBox="0 0 24 24">${SI[ic]}</svg></div><div><b>${v}</b><span>${t}</span></div></div>`;
  function renderHome() {
    const P = (typeof projects !== "undefined" && projects) || [];
    let lines = 0, comp = 0, tot = 0;
    P.forEach(p => { lines += +p.lines || 0; const c = p.counts || {}; comp += c.Complied || 0; Object.values(c).forEach(n => tot += n || 0); });
    const D = (typeof datasheets !== "undefined" && datasheets) || [], Hh = (typeof history !== "undefined" && Array.isArray(history)) ? history : [];
    $("stats").innerHTML = stat("proj", P.length, "Projects") + stat("lines", lines.toLocaleString("en-GB"), "Lines proposed")
      + stat("chk", tot ? Math.round(comp / tot * 100) + "%" : "–", "Lines complied") + stat("ds", (typeof DATA !== "undefined" && DATA ? DATA.catalogue.length : "–"), "Catalogue models") + stat("fb", (typeof DATA !== "undefined" && DATA && window.HG_WEB ? new Set(Object.values(HG_WEB)).size : "–"), "Products on hansagreen.com");
    // time spent per BOQ: average across projects, and each project against it (green = quicker than average)
    const T = P.filter(p => p.timeMin), avgT = T.length ? Math.round(T.reduce((x, p) => x + p.timeMin, 0) / T.length) : null;
    const perLine = T.length ? T.reduce((x, p) => x + p.timeMin, 0) / Math.max(1, T.reduce((x, p) => x + (+p.lines || 0), 0)) : null;
    const fmtT = m => m == null ? "–" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min";
    $("stats").innerHTML += stat("clk", fmtT(avgT), "Average time per BOQ") + (perLine ? stat("clk", (perLine * 60).toFixed(0) + " s", "Time per line") : "");
    // projects made before time tracking: estimate from the first and last save of the project (marked ≈ … est.)
    const estMin = p => { const a = Date.parse(p.created || ""), b = Date.parse(p.updated || ""); if (!a || !b || b < a) return null; return Math.max(1, Math.round((b - a) / 60000)); };
    const timeCell = p => { if (!p.timeMin) { const e = estMin(p); return e == null ? '<span class="sub">–</span>' : `<span class="tpill est" title="Estimated from the first and last save – exact time is recorded for new projects">≈ ${e > 240 ? "4 h+" : fmtT(e)}</span><div class="sub">estimate</div>`; } const exp = perLine ? perLine * (+p.lines || 1) : avgT; const good = exp ? p.timeMin <= exp * 1.1 : true;
      return `<span class="tpill ${good ? "good" : "slow"}" title="${good ? "Quicker than our average for this size" : "Slower than our average for this size"}">${fmtT(p.timeMin)}</span>${p.firstMin ? `<div class="sub">first proposal in ${fmtT(p.firstMin)}</div>` : ""}`; };
    const rec = [...P].sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0)).slice(0, 6);
    $("recentWrap").innerHTML = rec.length ? `<div class="tablewrap"><table class="recent"><thead><tr><th>No.</th><th>Project</th><th>Customer</th><th>Lines</th><th>Time spent</th><th>Status</th></tr></thead><tbody>${rec.map(p => {
      const c = p.counts || {};
      return `<tr class="rowlink" tabindex="0" data-hopen="${esc(p.no)}" title="Open this project"><td class="c"><b>${esc(p.no)}</b></td><td><b>${esc(p.name)}</b>${p.type === "plan" ? ' <span class="pill s-Plan">Plan count</span>' : ""}<div class="sub">${p.created ? new Date(p.created).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : ""}</div></td><td>${esc(p.customer || "—")}</td><td class="c">${esc(p.lines)}</td><td>${timeCell(p)}</td>
        <td>${["Complied", "Deviation", "To Confirm"].filter(k => c[k]).map(k => `<span class="pill s-${k.replace(" ", "")}">${c[k]}</span>`).join(" ")}</td></tr>`;
    }).join("")}</tbody></table></div>`
      : `<div class="empty">No projects yet. Your first proposal will be saved here as project #1.<br><br><button class="btn small" data-go="proposal">Start a proposal</button></div>`;
    $("recentWrap").querySelectorAll("[data-hopen]").forEach(b => b.onkeydown = e => { if (e.key === "Enter") b.click(); });
    $("recentWrap").querySelectorAll("[data-hopen]").forEach(b => b.onclick = () => {
      const p = P.find(x => String(x.no) === b.dataset.hopen); if (!p) return;
      if (demo) closeDemo(); if (p.type === "plan") { openProject(JSON.parse(JSON.stringify(p))); return; } openProject(JSON.parse(JSON.stringify(p))); go("proposal", { keepScroll: true });
      setTimeout(() => $("secQuote").scrollIntoView({ behavior: "smooth", block: "start" }), 80);
    });
  }

  /* ---------- side badges, backup card, AI status ---------- */
  function syncSide() {
    const P = (typeof projects !== "undefined" && projects) || [];
    $("navProj").textContent = P.length;
    const due = !$("backupDue").hidden;
    $("sideBackup").classList.toggle("warn", due);
    $("sideBackupTxt").textContent = due ? "Weekly backup due – open Projects to download." : ($("backupInfo").textContent || (P.length ? "" : "No projects yet"));
    $("regCount").hidden = true;
  }
  // wrap app.js renderers so the shell stays in sync (top-level function bindings are global)
  const wrap = (name, after) => { const f = window[name]; if (typeof f !== "function") return; window[name] = function () { const r = f.apply(this, arguments); try { after(); } catch (e) {} return r; }; };
  wrap("renderProjects", () => { syncSide(); if (current === "home") renderHome(); });
  wrap("renderDsLib", () => { syncSide(); if (current === "home") renderHome(); });
  wrap("render", syncSteps);
  $("sideBackup").style.cursor = "pointer"; $("sideBackup").onclick = () => go("projects");

  function aiStatus() {
    const ok = typeof sample !== "undefined" && !!sample, chip = $("aiChip");
    chip.className = "chip ai " + (ok ? "ok" : "off");
    chip.querySelector("span").textContent = ok ? "AI connected" : "Sign in with your Microsoft account";
  }
  [1200, 3000, 6000].forEach(t => setTimeout(() => { aiStatus(); syncSide(); if (current === "home") renderHome(); }, t));

  /* ---------- theme ---------- */
  const TH = ["auto", "light", "dark"];
  let th = "auto"; try { th = localStorage.getItem("hg-theme") || "auto"; } catch (e) {}
  const applyTheme = () => { if (th === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = th; $("themeBtn").textContent = "Theme: " + th; };
  $("themeBtn").onclick = () => { th = TH[(TH.indexOf(th) + 1) % 3]; try { localStorage.setItem("hg-theme", th); } catch (e) {} applyTheme(); };
  applyTheme();


  /* ---------- past quotations (learned from sent quotations) ---------- */
  const FT_LABEL = k => k ? k.replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase()) : "Other";
  let qhShown = 60, qhInit = false;
  function qhData() { return window.HG_QUOTES && HG_QUOTES.lines ? HG_QUOTES : null; }
  function renderQH(reset) {
    const Q = qhData();
    if (!Q) { $("qhBody").innerHTML = `<tr><td colspan="9" class="empty">Loading quotation history…</td></tr>`; setTimeout(() => current === "quotes" && renderQH(reset), 600); return; }
    if (!qhInit) {
      qhInit = true;
      const fts = [...new Set(Q.lines.map(l => l.f).filter(Boolean))].sort();
      $("qhType").innerHTML = `<option value="">All types</option>` + fts.map(f => `<option value="${f}">${esc(FT_LABEL(f))}</option>`).join("");
      ["qhSearch", "qhType", "qhKind", "qhWho"].forEach(id => $(id).addEventListener("input", () => renderQH(true)));
      $("qhMore").onclick = () => { qhShown += 120; renderQH(false); };
      const by = {}; Q.lines.forEach(l => { if (l.acc || !l.f || l.f === "exit") return; (by[l.f] = by[l.f] || {}); const m = l.m; by[l.f][m] = (by[l.f][m] || 0) + 1; });
      const top = Object.entries(by).map(([f, o]) => [f, Object.entries(o).sort((a, b) => b[1] - a[1]), Object.values(o).reduce((a, b) => a + b, 0)]).sort((a, b) => b[2] - a[2]).slice(0, 12);
      $("qhTop").innerHTML = top.map(([f, ms]) => `<div class="qhcard"><h4>${esc(FT_LABEL(f))}</h4>${ms.slice(0, 3).map(([m, n]) => `<div><b>${esc(m)}</b><span>${n}×</span></div>`).join("")}</div>`).join("");
      const mv = Object.values(Q.quotes || {}); $("qhNote").textContent = `${mv.length} sent quotations (${mv.filter(v => v[2] === "own").length} design, ${mv.filter(v => v[2] === "team").length} estimation team; ${mv.filter(v => v[3] === "KSA").length} KSA) · ${Q.lines.length} quoted lines (no prices). The matcher uses this history to prefer the products you normally quote.`;
    }
    if (reset) qhShown = 60;
    const qs = $("qhSearch").value.trim().toLowerCase(), ft = $("qhType").value, kind = $("qhKind").value, who = $("qhWho").value;
    const meta = Q.quotes || {};
    const rows = Q.lines.filter(l => {
      if (kind === "" && l.acc) return false; if (kind === "acc" && !l.acc) return false; if (kind === "alt" && !(l.alt || l.opt)) return false;
      if (ft && l.f !== ft) return false;
      const mt = meta[l.q] || []; if (who && mt[2] !== who && mt[3] !== who) return false;
      if (!qs) return true;
      const hay = [l.q, (meta[l.q] || [])[0], l.t, l.r, l.m, l.w, l.cct, l.ip, l.ctl, l.sz, (l.x || []).join(" ")].join(" ").toLowerCase();
      return qs.split(/\s+/).every(w => hay.includes(w));
    }).reverse();
    $("qhCount").textContent = `${rows.length} line${rows.length === 1 ? "" : "s"}`;
    $("qhBody").innerHTML = rows.slice(0, qhShown).map(l => `<tr><td class="mono">${esc(l.q)}${(meta[l.q] || [])[3] === "KSA" ? `<span class="tag">KSA</span>` : ""}${(meta[l.q] || [])[2] === "team" ? `<span class="tag acc">team</span>` : ""}</td><td>${esc((meta[l.q] || [])[0] || "")}</td><td>${l.r ? `<b>${esc(l.r)}</b> ` : ""}${esc(l.t || "")}</td><td><b>${esc(l.m)}</b>${l.alt ? `<span class="tag">alternative</span>` : ""}${l.opt ? `<span class="tag">option</span>` : ""}${l.acc ? `<span class="tag acc">sub-item</span>` : ""}${l.adq ? `<span class="tag acc">ADQCC</span>` : ""}${(l.x || []).length ? `<div class="sub">${esc(l.x.slice(0, 2).join(" · "))}</div>` : ""}${l.em ? `<div class="sub">${esc(l.em)}</div>` : ""}</td><td>${esc(l.w || "")}</td><td>${esc(l.cct || "")}</td><td>${esc(l.ip || "")}</td><td>${esc(l.ctl || "")}</td><td>${esc(l.qty || "")}</td></tr>`).join("") || `<tr><td colspan="9" class="empty">No lines match.</td></tr>`;
    $("qhMore").hidden = rows.length <= qhShown;
  }
  const qBadge = () => { const Q = qhData(); if (Q) $("navQ").textContent = Object.keys(Q.quotes || {}).length; else setTimeout(qBadge, 700); }; qBadge();

  /* ---------- catalogue browser: one card per product, as on hansagreen.com ---------- */
  let cLimit = 36, cInit = false, groups = [];
  const nw = s => parseFloat(String(s).replace(/[^\d.]/g, "")) || 0;
  function buildGroups() {
    const map = new Map();
    DATA.catalogue.forEach(c => {
      const url = (window.HG_WEB && HG_WEB[c.c]) || "";
      const key = url || ("db:" + c.t + "|" + c.m);
      if (!map.has(key)) map.set(key, { key, url, name: url && window.HG_WEB_NAME ? HG_WEB_NAME[url] : c.m, t: c.t, m: c.m, members: [] });
      map.get(key).members.push(c);
    });
    groups = [...map.values()].map(g => {
      const ps = [...new Set(g.members.map(c => c.p))].sort((x, y) => nw(x) - nw(y));
      const ips = [...new Set(g.members.map(c => c.ip).filter(Boolean))], efs = [...new Set(g.members.map(c => c.e).filter(Boolean))];
      const szs = [...new Set(g.members.map(c => c.sz).filter(Boolean))];
      const img = g.members.map(c => DATA.thumbs[c.i]).find(Boolean);
      const certs = [...new Set(g.members.flatMap(c => window.HGQuote ? HGQuote.certsOf(c.m) : []))];
      return { ...g, ps, ips, efs, szs, img, certs, web: g.members.some(c => c.src === "web"), hay: (g.name + " " + g.members.map(c => `${c.t} ${c.m} ${c.c} ${c.p} ${c.ls || ""}`).join(" ")).toLowerCase() };
    }).sort((a, b) => a.t.localeCompare(b.t) || a.name.localeCompare(b.name));
  }
  function initCat() {
    if (cInit || typeof DATA === "undefined" || !DATA) return false;
    buildGroups();
    const types = [...new Set(DATA.catalogue.map(c => c.t))].sort();
    const ips = [...new Set(DATA.catalogue.map(c => c.ip).filter(Boolean))].sort();
    $("cType").innerHTML += types.map(t => `<option>${esc(t)}</option>`).join("");
    $("cIp").innerHTML += ips.map(t => `<option>${esc(t)}</option>`).join("");
    $("navCat").textContent = groups.length;
    $("tickCat").textContent = `${groups.length} products · ${DATA.catalogue.length} models`;
    cInit = true; return true;
  }
  function renderCat(reset) {
    if (!initCat() && !cInit) { $("cGrid").innerHTML = `<div class="empty">Loading catalogue…</div>`; setTimeout(() => current === "catalogue" && renderCat(reset), 600); return; }
    if (reset) cLimit = 36;
    const q = $("cSearch").value.trim().toLowerCase(), t = $("cType").value, ip = $("cIp").value, ce = $("cCert").value, so = $("cSrc").value;
    const list = groups.filter(g => (!t || g.members.some(c => c.t === t)) && (!ip || g.ips.includes(ip)) && (!ce || g.certs.includes(ce))
      && (!so || (so === "web" ? !!g.url : !g.url)) && (!q || g.hay.includes(q)));
    const onWeb = groups.filter(g => g.url).length;
    $("cCount").textContent = `${list.length} of ${groups.length} products · ${list.reduce((n, g) => n + g.members.length, 0)} models`;
    $("cNote").innerHTML = `<b>${onWeb}</b> products match a product page on hansagreen.com, plus <b>${groups.length - onWeb}</b> DATABOOK products not yet on the website. The website lists ADQCC and DarkSky versions as separate entries, so its own count is higher.`;
    $("cGrid").innerHTML = list.slice(0, cLimit).map(g => `<article class="pcard"><div class="pi">${g.img ? `<img loading="lazy" alt="" src="data:image/jpeg;base64,${g.img}">` : `<span class="ph">${esc(g.name.slice(0, 2))}</span>`}</div>
        <div class="pb"><span class="pt">${esc(g.t)}</span><span class="pm">${esc(g.name)}</span>
        ${g.certs.length ? `<div class="certs">${g.certs.map(k => `<span class="cert cert-${k}" title="${HGQuote.CERT_SRC}">${k}</span>`).join("")}</div>` : ""}
        <div class="specs">${g.ps.map(p => `<span>${esc(p)}</span>`).join("")}</div>
        <div class="sub">${esc([g.ips.join(" / "), g.efs.join(" / "), g.szs.length === 1 ? g.szs[0] : (g.szs.length ? g.szs.length + " sizes" : "")].filter(Boolean).join(" · "))}</div>
        <details class="codes"><summary>${g.members.length} model${g.members.length > 1 ? "s" : ""}</summary>${g.members.map(c => `<div><span class="mono">${esc(c.c)}</span> · ${esc(c.p)}${c.src === "web" ? ` <em title="Added from the product page on hansagreen.com">web</em>` : ""}</div>`).join("")}</details>
        ${g.url ? `<a class="web" target="_blank" rel="noopener" href="${esc(g.url)}">Product page on hansagreen.com ↗</a>` : `<span class="web off">DATABOOK only – not on the website yet</span>`}</div></article>`).join("") || `<div class="empty">No products match these filters.</div>`;
    $("cMore").hidden = list.length <= cLimit;
  }
  ["cSearch"].forEach(id => $(id).oninput = () => renderCat(true));
  ["cType", "cIp", "cCert", "cSrc"].forEach(id => $(id).onchange = () => renderCat(true));
  $("cMore").onclick = () => { cLimit += 36; renderCat(false); };
  setTimeout(initCat, 1500);

  window.addEventListener("hashchange", () => { const h = (location.hash || "").slice(1); if (VIEWS.includes(h) && h !== current) go(h); });

  /* ---------- start ---------- */
  const start = (location.hash || "").slice(1);
  go(VIEWS.includes(start) ? start : "home");
})();
/* Master vs team (Lighting Design, 24 Nov 2026): the owner's account is the master – it alone can change the platform,
   restore backups, add datasheets and remove team rules. Colleagues on the shared link use the same platform and data. */
(async function role() {
  try {
    const u = await (window.claude && window.claude.use && window.claude.use("user")); if (!u) return;
    const owner = await window.HGisMaster(u);
    document.body.classList.toggle("is-team", !owner);
    const host = document.getElementById("aiChip"); if (!host || document.getElementById("roleChip")) return;
    const c = document.createElement("span"); c.id = "roleChip"; c.className = "rolechip" + (owner ? " owner" : "");
    c.textContent = owner ? "★ Master account" : "Team member"; c.title = owner ? "You own this platform – only this account can change it." : "You use the team platform – rules, products and projects come from the master account.";
    host.parentNode.insertBefore(c, host);
  } catch (e) {}
})();

/* analyzer picker on the BOQ Analyzer and Plan Analyzer pages (Lighting Design, 24 Nov 2026) */
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-mp]"); if (!b) return; const a = document.querySelector(`.nav a[data-view="${b.dataset.mp}"]`); if (a) a.click(); });

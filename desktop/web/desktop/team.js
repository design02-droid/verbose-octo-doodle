/* Team features for the desktop app (new, outside the original app logic):
   signed-in account + sign out, team panel (who is online and what they do), activity feed, notifications bell,
   notification settings, editing guard (banner + line locks), master-data update banner, admin page (master only).
   Reads the page only through the DOM and the app's existing globals; it never changes matching or quotation code. */
(function () {
  const B = window.hgBridge; if (!B) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ok = r => { if (!r || !r.ok) throw (r && r.error) || {}; return r.value; };
  const initials = n => String(n || "?").split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  const first = n => String(n || "").split(/\s+/)[0] || n;
  const ago = t => { const s = (Date.now() - Date.parse(t || 0)) / 1000; if (!t || isNaN(s)) return "never";
    if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago";
    return new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }); };
  const when = t => new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  let me = null, presence = [], online = false, prefs = {}, defaults = {}, events = [];
  const TYPES = {
    project_created: "New project saved", project_saved: "Project saved", consolidated: "BOQ consolidated", proposal: "Proposal finished",
    exported: "Quotation / file exported", line_changed: "Line changed", line_comment: "Comment on a line", line_lock: "Line locked / unlocked",
    joined_project: "Someone opened a project you are editing", master_changed: "Master data updated", signin: "Signed in", signout: "Signed out"
  };

  /* ================= side bar: account + team panel ================= */
  const foot = document.querySelector(".sidefoot");
  const acct = document.createElement("div"); acct.className = "hg-acct"; acct.id = "hgAcct";
  const teamBox = document.createElement("div"); teamBox.className = "hg-team"; teamBox.id = "hgTeam";
  if (foot) { foot.prepend(acct); foot.prepend(teamBox); }

  function renderAcct() {
    if (!me) { acct.innerHTML = ""; return; }
    acct.innerHTML = `<div class="hg-av" title="${esc(me.email)}">${esc(initials(me.name))}<i class="${online ? "on" : "off"}"></i></div>
      <div class="hg-who"><b>${esc(me.name)}</b><span>${me.isMaster ? "★ Master account" : esc(me.email)}</span>
      <span class="hg-conn ${online ? "on" : "off"}">${online ? "Connected to the company server" : "Offline – read-only, showing the last copy"}</span></div>
      <button class="hg-out" id="hgSignOut" type="button" title="Sign out of your Microsoft account in this app">Sign out</button>`;
    $("hgSignOut").onclick = async () => { if (!confirm("Sign out of the Hansagreen BOQ Analyzer?")) return; try { window.HGsaveNow && window.HGsaveNow(); } catch (e) {} setTimeout(() => B.signOut(), 600); };
  }
  function doing(u) {
    const a = u.activity || {}; const bits = [];
    if (a.projectNo) bits.push(`Project #${a.projectNo}${a.projectName ? " " + a.projectName : ""}`); else if (a.projectName) bits.push(a.projectName);
    else if (a.view) bits.push(a.view);
    if (a.action) bits.push(a.action);
    return bits.join(" – ");
  }
  function renderTeam() {
    const others = presence.slice().sort((a, b) => (b.online - a.online) || String(a.name).localeCompare(String(b.name)));
    const n = others.filter(u => u.online).length;
    teamBox.innerHTML = `<details open><summary><b>Team</b><span class="hg-cnt">${n} online</span></summary><ul>${others.map(u => `<li class="${u.online ? "on" : "off"}" title="${esc(u.email)}">
      <i class="hg-dot"></i><div><b>${esc(u.name)}${me && u.id === me.id ? " (you)" : ""}</b><span>${u.online ? esc(doing(u) || "online") : "last seen " + esc(ago(u.lastSeen))}</span></div></li>`).join("") || '<li class="off"><div><span>Nobody else yet</span></div></li>'}</ul></details>`;
  }

  /* ================= top bar: bell ================= */
  const tact = document.querySelector(".tact");
  const bell = document.createElement("div"); bell.className = "hg-bellwrap";
  bell.innerHTML = `<button class="hg-bell" id="hgBell" type="button" aria-label="Notifications"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/></svg><b id="hgUnread" hidden>0</b></button><div class="hg-pop" id="hgPop" hidden></div>`;
  if (tact) tact.prepend(bell);
  let notes = []; let lastRead = +(localStorage.getItem("hg-lastRead") || 0);
  const wants = t => (t in prefs ? !!prefs[t] : !!defaults[t]);
  function addNote(ev) { notes.unshift(ev); notes = notes.slice(0, 60); renderBell(); }
  function renderBell() {
    const unread = notes.filter(n => Date.parse(n.at) > lastRead).length;
    $("hgUnread").hidden = !unread; $("hgUnread").textContent = unread > 99 ? "99+" : unread;
    $("hgPop").innerHTML = `<div class="hg-pophead"><b>Notifications</b><a href="#activity" data-hgview="activity">Activity feed →</a></div>` +
      (notes.length ? notes.slice(0, 25).map(n => `<button class="hg-note ${Date.parse(n.at) > lastRead ? "new" : ""}" data-pno="${esc(n.projectNo || "")}"><b>${esc(n.actorName || "")}</b> ${esc(n.text)}<span>${esc(ago(n.at))}</span></button>`).join("") : `<p class="status">Nothing new.</p>`);
  }
  $("hgBell").onclick = e => { e.stopPropagation(); const p = $("hgPop"); p.hidden = !p.hidden; if (!p.hidden) { lastRead = Date.now(); localStorage.setItem("hg-lastRead", lastRead); setTimeout(renderBell, 1500); } };
  document.addEventListener("click", e => { if (!e.target.closest(".hg-bellwrap")) $("hgPop").hidden = true; const n = e.target.closest(".hg-note"); if (n && n.dataset.pno) openProjectNo(n.dataset.pno); });

  /* ================= extra views: activity, settings, admin ================= */
  const nav = document.querySelector(".nav");
  const ICON = { act: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', adm: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/>' };
  if (nav) nav.insertAdjacentHTML("beforeend", `<div class="navlbl">Team</div>
    <a href="#activity" data-hgview="activity"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.act}</svg><span>Activity feed</span></a>
    <a href="#settings" data-hgview="settings"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.set}</svg><span>Settings</span></a>
    <a href="#admin" data-hgview="admin" class="hg-masteronly" hidden><svg viewBox="0 0 24 24" aria-hidden="true">${ICON.adm}</svg><span>Admin</span></a>`);
  const mainc = document.querySelector(".mainc");
  mainc.insertAdjacentHTML("beforeend", `
  <main class="view hg-view" id="v-activity" data-title="Activity feed" data-crumb="Team" hidden>
    <section class="card sec"><div class="sechead"><span class="n">⚡</span><h2>What the team is doing</h2><p>Live list of what everyone does: new projects, consolidations, proposals, exports, line changes and comments, and master-data changes. Click an entry to open its project. Kept for 90 days.</p></div>
      <div class="hg-filters"><div class="field"><label for="hgFUser">Person</label><select id="hgFUser"><option value="">Everyone</option></select></div>
        <div class="field"><label for="hgFProj">Project (number or name)</label><input id="hgFProj" placeholder="e.g. 42 or CITY WALK"></div>
        <div class="field"><label for="hgFFrom">From</label><input type="date" id="hgFFrom"></div><div class="field"><label for="hgFTo">To</label><input type="date" id="hgFTo"></div></div>
      <ul class="hg-feed" id="hgFeed"></ul><button class="btn ghost small" id="hgMore" type="button" hidden>Show older</button></section>
  </main>
  <main class="view hg-view" id="v-settings" data-title="Settings" data-crumb="Team" hidden>
    <section class="card sec"><div class="sechead"><span class="n">🔔</span><h2>Notifications</h2><p>Choose what pops up as a Windows notification and counts on the bell. The activity feed always shows everything.</p></div>
      <div class="hg-prefs" id="hgPrefs"></div><p class="status" id="hgPrefsSt"></p></section>
    <section class="card sec"><div class="sechead"><span class="n">ⓘ</span><h2>About this app</h2></div><p class="status" id="hgAbout"></p></section>
  </main>
  <main class="view hg-view" id="v-admin" data-title="Admin" data-crumb="Team · master account" hidden>
    <section class="card sec"><div class="sechead"><span class="n">👥</span><h2>Users</h2><p>Everyone who has signed in, who is online now, their AI use this month and the projects they made.</p></div>
      <div class="tablewrap"><table class="hg-tab"><thead><tr><th></th><th>Name</th><th>Email</th><th>Role</th><th>Last seen</th><th>AI calls</th><th>AI tokens (in / out)</th><th>AI cost (est.)</th><th>Projects made</th></tr></thead><tbody id="hgUsers"></tbody></table></div>
      <p class="status" id="hgLimit"></p></section>
    <section class="card sec"><div class="sechead"><span class="n">📚</span><h2>Master data versions</h2><p>The catalogue (DATABOOK), past quotations, product pictures and the web links come from the company server. Publishing a new file sends it to every colleague straight away. Only master accounts can do this – the server checks it too.</p></div>
      <div class="tablewrap"><table class="hg-tab"><thead><tr><th>File</th><th>Version</th><th>Published</th><th>By</th><th>Size</th><th></th></tr></thead><tbody id="hgMaster"></tbody></table></div>
      <input type="file" id="hgMasterFile" accept=".json" hidden><p class="status" id="hgMasterSt"></p></section>
  </main>`);
  let hgView = null;
  function showHg(v) {
    hgView = v;
    document.querySelectorAll("main.view").forEach(m => { m.hidden = m.id !== "v-" + v; });
    document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("on", a.dataset.hgview === v));
    const el = $("v-" + v); $("viewTitle").textContent = el.dataset.title; $("crumb").textContent = "Hansagreen LED · " + el.dataset.crumb;
    document.body.classList.remove("navopen"); try { history.replaceState(null, "", "#" + v); } catch (e) {} window.scrollTo({ top: 0 });
    if (v === "activity") loadFeed(true); if (v === "settings") renderPrefs(); if (v === "admin") loadAdmin();
  }
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-hgview]"); if (a) { e.preventDefault(); $("hgPop").hidden = true; showHg(a.dataset.hgview); return; }
    const s = e.target.closest(".nav a[data-view], [data-go]"); if (s && hgView) { hgView = null; document.querySelectorAll(".hg-view").forEach(m => m.hidden = true); document.querySelectorAll(".nav a[data-hgview]").forEach(x => x.classList.remove("on")); }
  }, true);
  const goView = v => { const a = document.querySelector(`.nav a[data-view="${v}"]`); if (a) a.click(); };
  function openProjectNo(no) {
    const P = (typeof projects !== "undefined" && projects) || []; const p = P.find(x => String(x.no) === String(no));
    if (!p) { alert(`Project #${no} is not in the register (it may have been renumbered or deleted).`); return; }
    if (p.type !== "plan") goView("proposal");
    try { openProject(JSON.parse(JSON.stringify(p))); } catch (e) { console.warn(e); }
  }

  /* ---------- activity feed ---------- */
  let feedOldest = null;
  function feedItem(ev) {
    return `<li data-pno="${esc(ev.projectNo || "")}" class="${ev.projectNo ? "link" : ""}"><span class="hg-av sm">${esc(initials(ev.actorName))}</span>
      <div><b>${esc(ev.actorName || "Someone")}</b> ${esc(ev.text)}<span class="hg-when">${esc(when(ev.at))} · ${esc(TYPES[ev.type] || ev.type)}</span></div></li>`;
  }
  const feedFilter = () => ({ user: $("hgFUser").value, project: $("hgFProj").value.trim(), from: $("hgFFrom").value, to: $("hgFTo").value });
  function matches(ev, f) {
    if (f.user && ev.actorId !== f.user) return false;
    if (f.project && !(`${ev.projectNo || ""} ${ev.projectName || ""}`.toLowerCase().includes(f.project.toLowerCase().replace(/^#/, "")))) return false;
    if (f.from && ev.at.slice(0, 10) < f.from) return false; if (f.to && ev.at.slice(0, 10) > f.to) return false;
    return true;
  }
  async function loadFeed(reset) {
    const f = feedFilter();
    if (reset) { $("hgFeed").innerHTML = `<li class="status">Loading…</li>`; feedOldest = null; }
    try {
      const r = ok(await B.events({ ...f, limit: 100, before: reset ? "" : feedOldest || "" }));
      const list = r.events || [];
      if (reset) { $("hgFeed").innerHTML = ""; }
      $("hgFeed").insertAdjacentHTML("beforeend", list.map(feedItem).join("") || (reset ? `<li class="status">No activity for this filter.</li>` : ""));
      if (list.length) feedOldest = list[list.length - 1].at;
      $("hgMore").hidden = list.length < 100;
    } catch (e) { $("hgFeed").innerHTML = `<li class="status">The activity feed needs the company server (${esc(e.message || e.code || "offline")}).</li>`; }
  }
  ["hgFUser", "hgFProj", "hgFFrom", "hgFTo"].forEach(id => $(id).addEventListener("change", () => loadFeed(true)));
  $("hgFProj").addEventListener("input", () => { clearTimeout(loadFeed.t); loadFeed.t = setTimeout(() => loadFeed(true), 400); });
  $("hgMore").onclick = () => loadFeed(false);
  $("hgFeed").onclick = e => { const li = e.target.closest("li[data-pno]"); if (li && li.dataset.pno) openProjectNo(li.dataset.pno); };
  function fillUserFilter() {
    const sel = $("hgFUser"), cur = sel.value;
    sel.innerHTML = `<option value="">Everyone</option>` + presence.slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join("");
    sel.value = cur;
  }

  /* ---------- settings ---------- */
  async function renderPrefs() {
    try { const r = ok(await B.prefs()); prefs = r.prefs || {}; defaults = r.defaults || {}; } catch (e) {}
    $("hgPrefs").innerHTML = Object.entries(TYPES).map(([k, label]) => `<label class="hg-pref"><input type="checkbox" data-pref="${k}" ${wants(k) ? "checked" : ""}> ${esc(label)}</label>`).join("");
    $("hgPrefs").querySelectorAll("[data-pref]").forEach(c => c.onchange = async () => {
      prefs = { ...prefs, [c.dataset.pref]: c.checked };
      try { ok(await B.setPrefs(prefs)); $("hgPrefsSt").textContent = "Saved."; } catch (e) { $("hgPrefsSt").textContent = "Could not save – the server is offline."; }
    });
    try { const c = ok(await B.config()); $("hgAbout").textContent = `Version ${c.version} · company server ${c.server} · signed in as ${me ? me.name + " (" + me.email + ")" : "–"}${me && me.isMaster ? " · master account" : ""}`; } catch (e) {}
  }

  /* ---------- admin (master only; the server refuses the data to anyone else) ---------- */
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB";
  async function loadAdmin() {
    $("hgUsers").innerHTML = `<tr><td colspan="9" class="status">Loading…</td></tr>`;
    try {
      const r = ok(await B.adminOverview());
      $("hgUsers").innerHTML = r.users.map(u => `<tr><td><i class="hg-dot ${u.online ? "on" : ""}"></i></td><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td>${u.isMaster ? "★ Master" : "Team"}</td>
        <td>${u.online ? "online now" : esc(ago(u.lastSeen))}</td><td class="c">${u.ai.calls}</td><td>${u.ai.input.toLocaleString("en-GB")} / ${u.ai.output.toLocaleString("en-GB")}</td><td>$${u.ai.cost.toFixed(2)}</td><td class="c">${u.projects}</td></tr>`).join("");
      $("hgLimit").textContent = `${r.month}: team AI cost $${r.totalCost.toFixed(2)}` + (r.monthlyLimitUsd ? ` of the $${r.monthlyLimitUsd} monthly limit` : " (no monthly limit set)") + (r.perUserLimitUsd ? ` · per person limit $${r.perUserLimitUsd}` : "");
      $("hgMaster").innerHTML = r.master.map(m => `<tr><td><b>${esc(m.file)}</b></td><td class="c">v${m.version}</td><td>${esc(when(m.updated))}</td><td>${esc(m.updatedByName || "")}</td><td>${kb(m.size)}</td>
        <td><button class="btn ghost small" data-pub="${esc(m.file)}">Publish new ${esc(m.file)}</button></td></tr>`).join("");
      $("hgMaster").querySelectorAll("[data-pub]").forEach(b => b.onclick = () => { $("hgMasterFile").dataset.file = b.dataset.pub; $("hgMasterFile").click(); });
    } catch (e) { $("hgUsers").innerHTML = `<tr><td colspan="9" class="status">${esc(e.code === "permission_denied" ? "Only master accounts can open the admin page." : "The server cannot be reached.")}</td></tr>`; }
  }
  $("hgMasterFile").onchange = async e => {
    const f = e.target.files[0], file = e.target.dataset.file; e.target.value = ""; if (!f) return;
    if (f.name.toLowerCase() !== file) { if (!confirm(`You chose "${f.name}". Publish it as ${file} for the whole team?`)) return; }
    else if (!confirm(`Publish this ${file} to every colleague now?`)) return;
    $("hgMasterSt").textContent = "Publishing…";
    try { const r = ok(await B.uploadMaster(file, new Uint8Array(await f.arrayBuffer()))); $("hgMasterSt").textContent = `Published ${file} v${r.version}. Every app gets it now.`; loadAdmin(); }
    catch (err) { $("hgMasterSt").textContent = "Not published: " + (err.message || err.code); }
  };

  /* ================= activity: what am I doing (sent with heartbeats) ================= */
  let editLine = null, editAt = 0, lastExport = null;
  const viewName = () => { const v = [...document.querySelectorAll("main.view")].find(m => !m.hidden); return v ? v.dataset.title : ""; };
  const myProjectNo = () => { const el = $("projNo"); const m = el && !el.hidden && el.textContent.match(/#\s*(\d+)/); return m ? +m[1] : null; };
  function rowInfo(el) {
    const tr = el && el.closest && el.closest("#qBody tr"); if (!tr) return null;
    const c = tr.querySelector("[data-cm],[data-lock],[data-rvsel],[data-runline],[data-imgpick],[data-addsub],[data-delsub],[data-mkrule]"); if (!c) return null;
    const key = ["cm", "lock", "rvsel", "runline", "imgpick", "addsub", "delsub", "mkrule"].find(k => c.dataset[k] != null);
    const idx = parseInt(String(c.dataset[key]).split("|")[0], 10); const ref = (tr.querySelector(".qref") || {}).textContent || String(idx + 1);
    return { idx, ref: ref.trim() };
  }
  document.addEventListener("focusin", e => { const r = rowInfo(e.target); if (r) { editLine = r; editAt = Date.now(); } }, true);
  document.addEventListener("input", e => { const r = rowInfo(e.target); if (r) { editLine = r; editAt = Date.now(); } }, true);
  document.addEventListener("change", e => { const r = rowInfo(e.target); if (r) { editLine = r; editAt = Date.now(); } }, true);
  function activity() {
    const projectNo = myProjectNo(), projectName = (($("project") || {}).value || "").trim();
    let action = "", line = null;
    if ($("stop") && !$("stop").hidden) action = "consolidating";
    else if ($("stop2") && !$("stop2").hidden) action = "proposing";
    else if (lastExport && Date.now() - lastExport.t < 15000) action = lastExport.what;
    else if (editLine && Date.now() - editAt < 30000 && projectNo) { action = "editing line " + editLine.ref; line = editLine.idx; }
    else if (projectNo && !$("v-proposal").hidden) action = "reviewing";
    return { view: viewName(), projectNo, projectName: projectNo || action ? projectName : "", action, line };
  }
  let lastAct = "";
  setInterval(() => { const a = activity(), s = JSON.stringify(a); if (s !== lastAct) { lastAct = s; B.setActivity(a); } guard(); }, 1500);

  /* ================= events I report (the server adds who and when) ================= */
  const post = ev => B.postEvent({ projectNo: myProjectNo(), projectName: (($("project") || {}).value || "").trim(), ...ev }).catch(() => {});
  /* every text the line showed, including one replaced in the same tick (app.js sets "Consolidated …" and then "Ready." right after) */
  function watchText(id, fn) { const el = $(id); if (!el) return; new MutationObserver(recs => { const seen = new Set();
    recs.forEach(r => { if (r.type === "characterData") seen.add(r.oldValue || ""); r.removedNodes.forEach(n => seen.add(n.textContent || "")); r.addedNodes.forEach(n => seen.add(n.textContent || "")); });
    seen.add(el.textContent); seen.forEach(t => t && fn(t)); }).observe(el, { childList: true, characterData: true, characterDataOldValue: true, subtree: true }); }
  let lastCons = 0, lastProp = 0;
  watchText("status", t => { const m = t.match(/^Consolidated (\d+) fixture types/); if (m && Date.now() - lastCons > 3000) lastCons = Date.now(), post({ type: "consolidated", text: `consolidated a BOQ – ${m[1]} fixture types`, projectNo: null }); });
  watchText("status2", t => { const m = t.match(/^Proposal ready: (\d+) lines/); if (m && Date.now() - lastProp > 3000) lastProp = Date.now(), setTimeout(() => post({ type: "proposal", text: `made a proposal – ${m[1]} lines` }), 300); });
  window.addEventListener("hg-saved", e => {
    const f = String(e.detail.filename || "");
    const what = /_Quotation_/i.test(f) ? "exporting quotation" : /_Proposal\.xlsx$/i.test(f) ? "exporting proposal Excel" : /_Proposal\.html$/i.test(f) ? "exporting client page" : /backup/i.test(f) ? "downloading backup" : "exporting " + f.replace(/\.[^.]+$/, "");
    lastExport = { t: Date.now(), what };
    post({ type: "exported", text: what.replace(/^exporting/, "exported").replace(/^downloading/, "downloaded") + ` (${f})` });
  });

  /* ================= editing guard: banner + line locks ================= */
  const banner = document.createElement("div"); banner.className = "hg-banner"; banner.hidden = true;
  const prop = $("v-proposal"); if (prop) prop.prepend(banner);
  let seenWith = new Set();
  function sameProject() { const no = myProjectNo(); return no ? presence.filter(u => u.online && me && u.id !== me.id && u.activity && +u.activity.projectNo === no) : []; }
  function guard() {
    const others = sameProject();
    banner.hidden = !others.length;
    if (others.length) banner.innerHTML = `<b>${esc(others.map(u => first(u.name)).join(", "))}</b> ${others.length > 1 ? "are" : "is"} also editing this project. Lines they are working on are locked for you; every save keeps the other version as a backup copy.`;
    // someone opened the project I am editing → notify once
    const ids = new Set(others.map(u => u.id));
    for (const u of others) if (!seenWith.has(u.id)) {
      const ev = { type: "joined_project", at: new Date().toISOString(), actorId: u.id, actorName: u.name, projectNo: myProjectNo(), title: "Also editing your project", text: `opened Project #${myProjectNo()} that you are editing` };
      if (wants("joined_project")) { addNote(ev); B.toast({ ...ev, text: `${u.name} opened Project #${myProjectNo()} that you are editing` }); }
    }
    seenWith = ids;
    lockRows(others);
  }
  function lockRows(others) {
    const body = $("qBody"); if (!body) return;
    const busy = new Map(); others.forEach(u => { if (u.activity && u.activity.line != null) busy.set(+u.activity.line, u); });
    body.querySelectorAll("tr").forEach(tr => {
      const r = rowInfo(tr.querySelector("[data-cm],[data-lock],[data-rvsel],[data-runline],[data-imgpick],[data-addsub]") || tr); const u = r && busy.get(r.idx);
      const was = tr.classList.contains("hg-busy"), mine = u && editLine && editLine.idx === r.idx && Date.now() - editAt < 30000;
      if (was) { tr.classList.remove("hg-busy"); tr.querySelectorAll("[data-hg-locked]").forEach(x => { x.disabled = false; delete x.dataset.hgLocked; }); tr.querySelectorAll(".hg-lockmsg").forEach(x => x.remove()); }
      if (!u) return;
      tr.classList.add("hg-busy");
      if (!mine) tr.querySelectorAll("textarea,input,select,button").forEach(x => { if (!x.disabled) { x.disabled = true; x.dataset.hgLocked = "1"; } });   // locked while a colleague edits it
      const td = tr.querySelector(".qact"); if (td) td.insertAdjacentHTML("afterbegin", `<div class="hg-lockmsg">🔒 ${esc(first(u.name))} is editing this line${mine ? " too – agree who changes it" : ""}</div>`);
    });
  }
  const qb = $("qBody"); if (qb) new MutationObserver(() => lockRows(sameProject())).observe(qb, { childList: true });

  /* ================= banners: master data and app updates ================= */
  const topBanner = document.createElement("div"); topBanner.className = "hg-top"; topBanner.hidden = true;
  const rw = document.querySelector(".resumewrap"); if (rw) rw.before(topBanner);
  function showTop(html, btn, fn) { topBanner.innerHTML = `<span>${html}</span>${btn ? `<button class="btn small" id="hgTopBtn">${btn}</button>` : ""}<button class="btn ghost small" id="hgTopX">Later</button>`; topBanner.hidden = false;
    if (btn) $("hgTopBtn").onclick = fn; $("hgTopX").onclick = () => topBanner.hidden = true; }

  /* ================= live messages ================= */
  B.onTeam(m => {
    if (m.type === "presence") { presence = m.users || []; renderTeam(); fillUserFilter(); guard(); }
    if (m.type === "status") { online = m.online; renderAcct(); }
    if (m.type === "event") {
      const ev = m.event; events.unshift(ev);
      if (hgView === "activity" && matches(ev, feedFilter())) { const st = $("hgFeed").querySelector(".status"); if (st) st.remove(); $("hgFeed").insertAdjacentHTML("afterbegin", feedItem(ev)); }
      if (me && ev.actorId !== me.id && wants(ev.type)) addNote(ev);
    }
    if (m.type === "master") showTop(`<b>Master data updated</b>${m.by ? " by " + esc(m.by) : ""} (${esc(m.file)}). Reload to use the new version – your work is saved first.`, "Reload now", () => { try { window.HGsaveNow && window.HGsaveNow(); } catch (e) {} setTimeout(() => location.reload(), 900); });
    if (m.type === "update") showTop(`<b>Version ${esc(m.version)} is ready.</b> Restart the app to use it.`, "Restart now", () => B.restartToUpdate());
    if (m.type === "open-project" && m.projectNo) openProjectNo(m.projectNo);
  });

  /* ================= start ================= */
  (async () => {
    try { me = ok(await B.me()); } catch (e) {}
    try { online = ok(await B.status()).online; } catch (e) {}
    try { presence = ok(await B.presence()) || []; } catch (e) {}
    try { const r = ok(await B.prefs()); prefs = r.prefs || {}; defaults = r.defaults || {}; } catch (e) {}
    document.querySelectorAll(".hg-masteronly").forEach(x => x.hidden = !(me && me.isMaster));
    renderAcct(); renderTeam(); fillUserFilter(); renderBell();
    try { const r = ok(await B.events({ limit: 30 })); (r.events || []).reverse().forEach(ev => { if (me && ev.actorId !== me.id && wants(ev.type)) addNote(ev); }); } catch (e) {}
    const h = (location.hash || "").slice(1); if (["activity", "settings", "admin"].includes(h)) showHg(h);
  })();
  window.addEventListener("hashchange", () => { const h = (location.hash || "").slice(1); if (["activity", "settings", "admin"].includes(h) && h !== hgView) showHg(h); });
})();

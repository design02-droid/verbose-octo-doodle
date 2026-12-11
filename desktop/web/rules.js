/* Questions before sending + team rules (Lighting Design, 24 Nov 2026)
   1. Questions: the platform looks at the proposed lines and asks only the few questions that change products.
      One answer applies to every line of that kind; locked lines are never touched.
   2. Team rules: "Make this a rule" on a corrected line saves "this kind of line → this product family" for everyone,
      so the same correction is made on every future BOQ. */
(function () {
  const $ = id => document.getElementById(id);
  const E = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const R = () => (typeof result !== "undefined" ? result : null);
  const sel = it => (it.cands || []).find(c => c.id === it.sel) || null;
  const live = () => (R() && R().items || []).map((it, i) => ({ it, i })).filter(x => !x.it.locked && x.it.req && sel(x.it));
  const INDOOR = /^(downlight_recessed|downlight_surface|downlight_pendant|spotlight_recessed|panel_|linear_recessed|linear_pendant|linear_wall|track|magnetic_track|mirror)/;

  function questions() {
    const Q = [];
    const lb = live().filter(x => sel(x.it).lenCap === 1200 && sel(x.it).wOk === false);
    if (lb.length) Q.push({ id: "lb4", title: "The client asks for a 4 ft fitting with more watts than the 4 ft body gives (max 72W).", lines: lb,
      opts: [["4ft", "4 ft at 72W (keep the length)"], ["5ft", "5 ft at 80W (more light, longer body)"]], def: "4ft" });
    const noip = live().filter(x => !x.it.req.ip && INDOOR.test(x.it.req.fixture_type || ""));
    if (noip.length) Q.push({ id: "noip", title: "No IP rating given for these indoor lines.", lines: noip,
      opts: [["lo", "Normal indoor – IP20 / IP44"], ["wet", "Wet area – IP65"]], def: "lo" });
    const nocct = live().filter(x => !(x.it.req.cct && x.it.req.cct.length));
    if (nocct.length) Q.push({ id: "nocct", title: "No colour temperature (CCT) given.", lines: nocct,
      opts: [["tbc", "3000K / 4000K / 6500K (TBC)"], ["3000", "3000K"], ["4000", "4000K"], ["6500", "6500K"]], def: "tbc" });
    const raised = live().filter(x => sel(x.it).raised && x.it.req.lumen);
    if (raised.length) Q.push({ id: "lm", title: "The asked wattage cannot give the asked lumens with our efficacy.", lines: raised,
      opts: [["raise", "Raise the wattage to reach the lumens"], ["keep", "Keep the asked wattage and hide the lumens"]], def: "raise" });
    const noctl = live().filter(x => !x.it.req.control);
    if (noctl.length) Q.push({ id: "noctl", title: "No control / dimming given.", lines: noctl,
      opts: [["", "On/Off"], ["DALI", "DALI dimmable"], ["phase cut", "Phase-cut dimmable"]], def: "" });
    const nofin = live().filter(x => !x.it.req.finish);
    if (nofin.length) Q.push({ id: "nofin", title: "No body colour / finish given.", lines: nofin,
      opts: [["", "TBC"], ["white", "White"], ["black", "Black"], ["grey", "Grey"], ["special RAL colour", "Special RAL colour"]], def: "" });
    const conf = live().filter(x => (x.it.req.conflicts || []).length);
    if (conf.length) Q.push({ id: "conf", title: "The BOQ contradicts itself on these lines (title vs description) – the proposal follows the description.", lines: conf,
      opts: [["ok", "OK – follow the description"], ["chk", "I will check and comment on each line"]], def: "ok" });
    const sz = live().filter(x => (x.it.rows || []).some(rw => rw.result === "Deviation" && /size|dimension|cut|diameter|length|height|width/i.test(rw.param)));
    if (sz.length) Q.push({ id: "size", title: "Size does not match the client's size on these lines – the nearest size we make is proposed.", lines: sz,
      opts: [["ok", "OK – nearest size we make"], ["chk", "Not OK – I will comment on each line"]], def: "ok" });
    return Q.slice(0, 10);     // at most 10 questions (Manu, 25 Nov 2026)
  }
  async function answer(q, v) {
    const r = R(); if (!r) return; r.answers = { ...(r.answers || {}), [q.id]: v };
    const st = $("qQsSt"); if (st) st.textContent = `Applying to ${q.lines.length} line(s)…`;
    let k = 0; for (const { it, i } of q.lines) { window.HGprog && HGprog(++k, q.lines.length, "Applying your answer");
      if (q.id === "lb4") {
        const want = v === "5ft" ? /1500/ : /1200/;
        let c = (it.cands || []).find(x => x.model === sel(it).model && want.test(x.size || ""));
        if (!c && v === "5ft") { await rerunLine(i, null, { offline: true }); c = (it.cands || []).find(x => x.model === sel(it).model && want.test(x.size || "")); }
        if (c) { applyCandidate(it, c); it.userPick = c.code; }
        continue;
      }
      if (q.id === "noip") { it.req.ip = v === "wet" ? "IP65" : null; it.req.ipAsked = null; }
      if (q.id === "nocct") it.req.cct = v === "tbc" ? null : [+v];
      if (q.id === "lm" && v === "keep") { it.req.lumen = null; it.req.efficacy_min = null; }
      if (q.id === "conf" || q.id === "size") continue;
      if (q.id === "noctl") it.req.control = v || "";
      if (q.id === "nofin") { it.req.finish = v || ""; if (!v) continue; }
      delete it.userPick;
      await rerunLine(i, null, { offline: true });
      if (q.id === "nocct" && v !== "tbc") it.cct = v + "K";
    }
    try { saveDraft(); saveSoon(); } catch (e) {}
    render();
    window.HGprogDone && HGprogDone(`answer applied to ${q.lines.length} line(s)`);
    if (st) st.textContent = "Done – the answer is applied to those lines. Re-run all lines keeps it.";
  }
  function renderQs() {
    const box = $("qQs"); if (!box) return;
    const r = R(); const demo = typeof isExample !== "undefined" && isExample;
    if (!r || demo) { box.hidden = true; return; }
    const Q = questions(), ans = r.answers || {};
    const open = Q.filter(q => !(q.id in ans));
    box.hidden = !Q.length;
    if (!Q.length) return;
    if (open.length && !r._qsPop && !document.querySelector(".qqpop")) { r._qsPop = 1; setTimeout(() => popQs(), 3600); }
    // all answered → fold away to one line (open to change an answer)
    const wasOpen = box.querySelector("details") ? box.querySelector("details").open : false;
    box.innerHTML = (open.length ? "" : `<details ${wasOpen ? "open" : ""}><summary class="qqhead"><b>Questions answered (${Q.length})</b> <span>open to change an answer</span></summary>`) + (open.length ? `<div class="qqhead"><b>Questions before you send</b> <span>${open.length} open · one answer fixes every line of that kind</span></div>` : "") +
      Q.map(q => `<div class="qq ${q.id in ans ? "done" : ""}"><div class="qqt">${E(q.title)}</div><div class="qql">Lines: ${E(q.lines.map(x => x.it.sn).slice(0, 14).join(", "))}${q.lines.length > 14 ? "…" : ""}</div>
        <div class="qqo">${q.opts.map(([v, l]) => `<button class="qopt ${q.id in ans && ans[q.id] === v ? "on" : ""}" data-q="${q.id}" data-v="${v}">${E(l)}${v === q.def ? " <small>(house rule)</small>" : ""}</button>`).join("")}</div></div>`).join("") +
      `<p class="status" id="qQsSt" role="status"></p>` + (open.length ? "" : "</details>");
    box.querySelectorAll("[data-q]").forEach(b => b.onclick = async () => { const q = Q.find(x => x.id === b.dataset.q); if (!q) return; box.querySelectorAll("button").forEach(x => x.disabled = true); try { await answer(q, b.dataset.v); } finally { box.querySelectorAll("button").forEach(x => x.disabled = false); } });
  }

  // the same questions as a pop-up when the proposal is ready – answer now or later in the panel
  function popQs() {
    const r = R(); if (!r) return; const Q = questions(), ans = r.answers || {}, open = Q.filter(q => !(q.id in ans)); if (!open.length) return;
    const w = document.createElement("div"); w.className = "qqpop";
    const draw = () => { const a = R().answers || {}; const left = Q.filter(q => !(q.id in a));
      w.innerHTML = `<div class="box" role="dialog" aria-label="Questions before you send"><div class="hd"><b>Claude has ${left.length || "no more"} question${left.length === 1 ? "" : "s"} about this BOQ</b>${left.length ? `<button class="btn small" data-def>Use house rules for the rest</button>` : `<button class="btn small" data-x>Start working</button>`}</div>
        <p class="sub" style="margin:0 0 10px">Answer these first – one answer fixes every line of that kind. The team starts work after this.</p>` +
        Q.map(q => `<div class="qq ${q.id in a ? "done" : ""}"><div class="qqt">${E(q.title)}</div><div class="qql">Lines: ${E(q.lines.map(x => x.it.sn).slice(0, 14).join(", "))}${q.lines.length > 14 ? "…" : ""}</div>
          <div class="qqo">${q.opts.map(([v, l]) => `<button class="qopt ${q.id in a && a[q.id] === v ? "on" : ""}" data-q="${q.id}" data-v="${E(v)}">${E(l)}${v === q.def ? " <small>(house rule)</small>" : ""}</button>`).join("")}</div></div>`).join("") + `<p class="status" id="qPopSt"></p></div>`;
      const x = w.querySelector("[data-x]"); if (x) x.onclick = () => w.remove();
      const d = w.querySelector("[data-def]"); if (d) d.onclick = async () => { w.querySelectorAll("button").forEach(b => b.disabled = true); for (const q of Q.filter(q => !(q.id in (R().answers || {})))) { try { await answer(q, q.def); } catch (e) { console.warn(e); } } draw(); };
      w.querySelectorAll("[data-q]").forEach(b => b.onclick = async () => { const q = Q.find(x => x.id === b.dataset.q); w.querySelectorAll("button").forEach(x => x.disabled = true);
        const st = w.querySelector("#qPopSt"); if (st) st.textContent = `Applying to ${q.lines.length} line(s)…`; try { await answer(q, b.dataset.v); } catch (e) { console.warn(e); } draw(); }); };
    // answer first, then start working (Manu, 25 Nov 2026) – no closing by clicking outside
    draw(); document.body.appendChild(w);
  }

  /* ---------- team rules ---------- */
  let rules = [], isOwner = false, sub = false;
  async function loadRules() {
    if (sub || typeof db === "undefined" || !db) return; sub = true;
    try { const u = await window.claude?.use("user"); isOwner = await window.HGisMaster(u); } catch (e) {}
    db.collection("rules").limit(500).onSnapshot(snap => { rules = snap.docs.map(d => ({ id: d.id, ...d.data() })); HGMatch.setRules(rules); renderRules(); }, () => {});
  }
  window.HGmakeRule = async function (idx) {
    const it = R() && R().items[idx]; const c = it && sel(it); if (!c || !it.req) return;
    const last = (it.issues || []).slice(-1)[0];
    const rec = { t: it.req.fixture_type, ip: HGMatch.ipBand(it.req.ip), m: c.model, note: last ? String(last.text).slice(0, 140) : "", example: String(it.requirement || "").slice(0, 160), by: (typeof uid !== "undefined" && uid) || "", at: new Date().toISOString() };
    const key = ("r-" + rec.t + "-" + rec.ip + "-" + rec.m).replace(/[^\w-]+/g, "_");
    if (typeof db !== "undefined" && db) { try { await db.doc("rules/" + key).set(rec); } catch (e) { alert("Could not save the rule: " + (e.message || e)); return; } }
    rules = rules.filter(r => r.id !== key).concat([{ id: key, ...rec }]); HGMatch.setRules(rules);
    it.ruleMade = true; try { saveDraft(); } catch (e) {} render();
  };
  function renderRules() {
    const box = $("qRules"); if (!box) return;
    const r = R(); if (!r || !rules.length) { box.hidden = true; return; }
    box.hidden = false;
    const T = t => String(t || "").replace(/_/g, " ");
    box.innerHTML = `<details><summary><b>Team rules (${rules.length})</b> <span>made from corrections – used for every BOQ</span></summary>` +
      rules.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map(x => `<div class="rrow"><span>${E(T(x.t))} · ${x.ip === "hi" ? "IP54+ asked" : "IP20–IP44"} → <b>${E(x.m)}</b>${x.note ? ` <i>“${E(x.note)}”</i>` : ""} <small>${E(String(x.at || "").slice(0, 10))}</small></span>${isOwner ? `<button class="btn ghost small" data-delrule="${E(x.id)}">Remove</button>` : ""}</div>`).join("") + `</details>`;
    box.querySelectorAll("[data-delrule]").forEach(b => b.onclick = async () => { try { await db.doc("rules/" + b.dataset.delrule).delete(); } catch (e) {} });
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (typeof window.render === "function" && !window.render.__rules) {
      const r0 = window.render; window.render = function () { const out = r0.apply(this, arguments); try { loadRules(); renderQs(); renderRules(); } catch (e) { console.warn(e); } return out; }; window.render.__rules = 1;
    }
  });
})();

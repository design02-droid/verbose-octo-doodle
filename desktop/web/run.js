/* Run ring for every run + animated welcome card + colour themes (Lighting Design, 25 Nov 2026)
   - HGrun.start / step / done: one ring at the bottom right that fills clockwise, shows the running time and
     turns into a tick when finished. Used by Consolidate, Proceed, line runs, re-run all / flagged, answers and the Plan Analyzer.
   - Welcome card when Consolidate is pressed (5–6 s, animated).
   - Theme picker: mode (auto / light / dark) + palette (Sage, Forest, Beige, Blue, Slate, Terracotta). */
(function () {
  const $ = id => document.getElementById(id);
  const E = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const C = 2 * Math.PI * 18;
  let el = null, t0 = 0, tick = 0, hideT = 0, depth = 0, last = { done: 0, total: 0, label: "" }, disp = 0, finMsg = null, rmode = "run";
  const fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function box() {
    if (el) return el; el = document.createElement("div"); el.id = "hgRun"; el.className = "hgrun"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); el.hidden = true;
    el.innerHTML = `<svg viewBox="0 0 44 44" width="46" height="46" aria-hidden="true"><circle cx="22" cy="22" r="18" class="trk"/><circle cx="22" cy="22" r="18" class="bar" style="stroke-dasharray:${C};stroke-dashoffset:${C}"/><path d="M14 22.5l5.5 5.5L30.5 17" class="tick"/></svg><div><b></b><span></span></div>`;
    document.body.appendChild(el); el.onclick = () => { if (rmode === "fin") el.hidden = true; }; return el;
  }
  // the % moves on its own: it climbs 1 % at a time towards the current step and never jumps (Manu, 26 Nov 2026)
  function frame() {
    const b = box(), { done, total, label } = last, n = total > 0 ? total : 1;
    const floor = Math.min(100, (done / n) * 100), ceil = Math.min(99, ((Math.min(done, n - 1) + 0.92) / n) * 100);
    if (rmode === "finishing") disp = Math.min(100, disp + Math.max(1, (100 - disp) * 0.18));
    else if (disp < floor) disp = Math.min(floor, disp + Math.max(1, (floor - disp) * 0.25));
    else if (disp < ceil) disp = Math.min(ceil, disp + Math.max(0.12, (ceil - disp) * 0.025));
    const p = Math.floor(disp), k = total > 0 ? Math.min(total, rmode === "finishing" ? total : done + 1) : 0;
    b.querySelector(".bar").style.strokeDashoffset = C * (1 - disp / 100);
    if (rmode === "finishing" && disp >= 100) { finish(); return; }
    b.querySelector("b").textContent = label;
    b.querySelector("span").textContent = `${total > 0 ? `${k} of ${total} · ` : ""}${p}% · running ${fmt(Date.now() - t0)}`;
  }
  function finish() {
    clearInterval(tick); rmode = "fin"; const b = box(); b.className = "hgrun fin";
    b.querySelector(".bar").style.strokeDashoffset = 0; b.querySelector("b").textContent = "Finished";
    b.querySelector("span").textContent = `${finMsg || "done"} · 100% · ${fmt(Date.now() - t0)}`;
    clearTimeout(hideT); hideT = setTimeout(() => { b.hidden = true; }, 15000);
  }
  function begin(label, total) { clearTimeout(hideT); t0 = Date.now(); disp = 0; rmode = "run"; last = { done: 0, total: total || 0, label: label || "Working" };
    const b = box(); b.hidden = false; b.className = "hgrun run"; clearInterval(tick); tick = setInterval(frame, 120); frame(); }
  const HGrun = {
    start(label, total) { depth++; if (depth > 1 && rmode !== "fin") { last.label = label || last.label; return; } depth = 1; begin(label, total); },
    step(done, total, label) { if (!depth || rmode === "fin") { depth = 1; begin(label, total); } last = { done, total, label: label || last.label }; },
    done(msg, force) { if (depth > 1 && !force) { depth--; return; } depth = 0; if (rmode === "fin") return; finMsg = msg; if (!tick) { finish(); return; } rmode = "finishing"; },
    fail(msg) { depth = 0; clearInterval(tick); tick = 0; rmode = "fin"; const b = box(); b.hidden = false; b.className = "hgrun err";
      b.querySelector("b").textContent = "Stopped"; b.querySelector("span").textContent = `${msg || ""} · ${fmt(Date.now() - t0)}`;
      clearTimeout(hideT); hideT = setTimeout(() => { b.hidden = true; }, 15000); }
  };
  window.HGrun = HGrun;
  // the older section rings now drive the one run ring
  window.HGprog = (d, t, l) => HGrun.step(d, t, l);
  window.HGprogDone = m => HGrun.done(m, true);

  /* ---------- wrap the runs ---------- */
  const STEP_N = { read: 1, digest: 2, boq: 3, match: 4, rooms: 5 };
  const STEP_L = { read: "Reading the files", digest: "Reading specifications", boq: "Consolidating light fixtures", match: "Comparing with the DATABOOK", rooms: "Estimating quantities" };
  function wrapAsync(name, label, fin) {
    const f = window[name]; if (typeof f !== "function" || f.__run) return;
    const w = async function () { HGrun.start(typeof label === "function" ? label.apply(this, arguments) : label); let ok = false;
      try { const r = await f.apply(this, arguments); ok = true; return r; }
      finally { if (ok) HGrun.done(typeof fin === "function" ? fin() : fin); else HGrun.fail("see the message on the page"); } };
    w.__run = true; window[name] = w; return w;
  }
  function init() {
    wrapAsync("runPipeline", "Consolidating the BOQ", () => `${(typeof boqLines !== "undefined" && boqLines.length) || 0} fixture types consolidated`);
    if (typeof window.stepUI === "function" && !window.stepUI.__run) { const s0 = window.stepUI; window.stepUI = function (active) { const r = s0.apply(this, arguments); if (active && STEP_N[active]) HGrun.step(STEP_N[active] - 1, 5, STEP_L[active]); return r; }; window.stepUI.__run = true; }
    const pr = wrapAsync("runPropose", "Proposing Hansagreen products", () => `${(typeof result !== "undefined" && result && result.items.length) || 0} lines proposed`);
    if (pr && $("proceed")) $("proceed").onclick = () => window.runPropose();
    wrapAsync("rerunLine", function (i, note) { return note ? "Applying your comment" : "Re-running the line"; }, "line updated");
  }
  document.addEventListener("DOMContentLoaded", () => setTimeout(init, 0));
  if (document.readyState !== "loading") setTimeout(init, 0);

  /* ---------- welcome card (animated, ~6 s) ---------- */
  window.hgIntroCard = function () {
    document.querySelectorAll(".hgintro").forEach(x => x.remove());
    const w = document.createElement("div"); w.className = "hgintro"; w.setAttribute("role", "status");
    w.innerHTML = `<div class="hgi-card"><div class="hgi-icon" aria-hidden="true"><svg viewBox="0 0 48 48" width="48" height="48"><circle cx="24" cy="20" r="11" class="g"/><path d="M19 33h10M20 37h8M24 9v-4M11 20H7M41 20h-4M14.5 10.5l-2.8-2.8M33.5 10.5l2.8-2.8" class="l"/></svg></div>
      <div class="hgi-txt"><h3>Coffee time ☕ – Claude's got this BOQ</h3>
      <p class="hgi-p1">Messy BOQ in, clean Hansagreen proposal out. Claude is untangling the fixtures and matching them to our DATABOOK.</p>
      <p class="hgi-p2">You just check the lines and answer the questions – hours of BOQ pain, done in minutes.</p>
      <div class="hgi-sig">Hansagreen LED · Lighting Design × Claude</div></div>
      <button class="hgi-x" aria-label="Close">×</button><div class="hgi-bar"><i></i></div></div>`;
    document.body.appendChild(w);
    const close = () => { w.classList.add("out"); setTimeout(() => w.remove(), 500); };
    w.querySelector(".hgi-x").onclick = close; setTimeout(close, 10000);
  };

  /* ---------- colour themes ---------- */
  const PALS = [["sage", "Sage", "#577267", "#C1B1A0"], ["forest", "Forest green", "#1F5E2E", "#93BC42"], ["beige", "Beige", "#8A6E4B", "#D8C3A5"], ["blue", "Blue", "#2F5D8A", "#8FB3D9"], ["slate", "Slate", "#3F4A56", "#A3ADB8"], ["terra", "Terracotta", "#A0522D", "#E3B58F"]];
  const MODES = [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]];
  let pal = "sage", mode = "auto"; try { pal = localStorage.getItem("hg-pal") || "sage"; mode = localStorage.getItem("hg-theme") || "auto"; } catch (e) {}
  function apply() { const d = document.documentElement; if (pal === "sage") d.removeAttribute("data-pal"); else d.dataset.pal = pal; if (mode === "auto") d.removeAttribute("data-theme"); else d.dataset.theme = mode;
    const b = $("themeBtn"); if (b) b.innerHTML = `<i class="sw" style="background:${(PALS.find(p => p[0] === pal) || PALS[0])[2]}"></i> Theme: ${E((PALS.find(p => p[0] === pal) || PALS[0])[1])} · ${E(mode)}`; }
  function picker() {
    let m = document.querySelector(".thpick"); if (m) { m.remove(); return; }
    m = document.createElement("div"); m.className = "thpick";
    const draw = () => { m.innerHTML = `<div class="thh">Colour</div><div class="thsw">${PALS.map(([k, n, c1, c2]) => `<button data-pal="${k}" class="${k === pal ? "on" : ""}" title="${E(n)}"><i style="background:linear-gradient(135deg,${c1} 55%,${c2} 55%)"></i><span>${E(n)}</span></button>`).join("")}</div>
      <div class="thh">Mode</div><div class="thm">${MODES.map(([k, n]) => `<button data-mode="${k}" class="${k === mode ? "on" : ""}">${n}</button>`).join("")}</div>`;
      const dim = fn => { const o = document.createElement("div"); o.className = "hgdim"; document.body.appendChild(o); setTimeout(fn, 260); setTimeout(() => o.remove(), 800); };
      m.querySelectorAll("[data-pal]").forEach(b => b.onclick = () => dim(() => { pal = b.dataset.pal; try { localStorage.setItem("hg-pal", pal); } catch (e) {} apply(); draw(); }));
      m.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => dim(() => { mode = b.dataset.mode; try { localStorage.setItem("hg-theme", mode); } catch (e) {} apply(); draw(); })); };
    draw(); const b = $("themeBtn"); b.parentNode.insertBefore(m, b);
    setTimeout(() => document.addEventListener("click", function off(e) { if (e.target.isConnected && !m.contains(e.target) && e.target !== b && !b.contains(e.target)) { m.remove(); document.removeEventListener("click", off); } }), 0);
  }
  function initTheme() { const b = $("themeBtn"); if (!b) return; const nb = b.cloneNode(true); b.parentNode.replaceChild(nb, b); nb.onclick = e => { e.stopPropagation(); picker(); }; apply(); }
  document.addEventListener("DOMContentLoaded", () => setTimeout(initTheme, 50));
  if (document.readyState !== "loading") setTimeout(initTheme, 50);
  apply();
})();

try { localStorage.removeItem("hg-view"); } catch (e) {}

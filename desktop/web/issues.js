/* Issue log: mismatches found by the checker and issues reported by colleagues, across all projects.
   Shared through the project register database (collection "issues"). Loaded after quote.js and shell.js;
   uses app.js globals (db, downloads, esc) and HGMatch. */
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const LBL = () => HGMatch.AUDIT_LABEL;
  // what the platform does about each kind of problem – shown next to recurring problems
  const RULE = {
    type: "Fixture type follows the BOQ wording (a strip line never gets neon flex; a downlight stays a downlight). Re-run the line; if it keeps coming back, send the summary to Claude to tighten the rule.",
    image: "The picture comes from the model code. When picture and product disagree the code is wrong – re-run the line or pick the product again.",
    lumens: "Wattage is raised by up to 40 % to reach the client's lumens (Cameo: 15–40 W/m at up to 100 lm/W). Bigger gaps need another fixture.",
    watt: "Wattage is customised inside the family range; far outside it another family is needed.",
    size: "Downlights: the nearest diameter or cut-out wins; if none is close, another fixture is proposed.",
    ip: "Only products with at least the asked IP comply; the nearest IP is offered as a deviation.",
    permetre: "W/m and lm/m are read straight from the description for strips, neon and Cameo.",
    range: "Fibre optic, chandeliers, exit signs and dedicated emergency fittings are marked not in range.",
    code: "Model codes come from the DATABOOK; codes marked TBC need confirming with the factory.",
    other: "Read the reported text and decide whether a matching rule should change.",
  };
  let ISS = [], subscribed = false;

  function subscribe() {
    if (subscribed) return;
    if (typeof db === "undefined" || !db) { setTimeout(subscribe, 1500); return; }
    subscribed = true;
    db.collection("issues").limit(3000).onSnapshot(snap => {
      ISS = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const open = ISS.filter(x => x.status !== "fixed").length;
      if ($("navIss")) $("navIss").textContent = open;
      if (!$("v-issues").hidden) renderIssues();
    }, () => { if ($("iStatus")) { $("iStatus").textContent = "The issue log is not available right now."; $("iStatus").className = "status err"; } });
  }
  subscribe();

  const days = s => (Date.now() - new Date(s).getTime()) / 864e5;
  function groups() {
    const g = {};
    for (const x of ISS) {
      const k = x.cat || "other"; const o = g[k] || (g[k] = { cat: k, n: 0, open: 0, recent: 0, manual: 0, projects: new Set(), ex: [] });
      o.n++; if (x.status !== "fixed") o.open++; if (days(x.at) <= 30) o.recent++; if (!x.auto) o.manual++;
      if (x.project) o.projects.add(x.project); if (o.ex.length < 3) o.ex.push(x);
    }
    return Object.values(g).sort((a, b) => b.open - a.open || b.n - a.n);
  }

  function renderIssues() {
    subscribe();
    const G = groups(), open = ISS.filter(x => x.status !== "fixed").length, fixed = ISS.length - open;
    $("iSum").innerHTML = [["Open", open], ["Fixed", fixed], ["Reported by colleagues", ISS.filter(x => !x.auto).length], ["Recurring problems", G.filter(g => g.n >= 3).length]]
      .map(([t, v]) => `<div><b>${v}</b>${t}</div>`).join("");
    const rec = G.filter(g => g.n >= 3);
    $("iRec").innerHTML = rec.length ? `<h3 class="qnqh">Coming again and again</h3>` + rec.map(g => `<div class="irec"><h4>${esc(LBL()[g.cat] || g.cat)} – ${g.n}× (${g.open} open, ${g.recent} in the last 30 days, ${g.projects.size} project${g.projects.size === 1 ? "" : "s"})</h4>
      ${g.ex.map(x => `<p>• ${esc(x.project || "")}${x.ref ? " " + esc(x.ref) : ""}: ${esc(x.text)}</p>`).join("")}<p><i>${esc(RULE[g.cat] || RULE.other)}</i></p></div>`).join("") : "";
    const cats = [...new Set(ISS.map(x => x.cat || "other"))];
    const cur = $("iCat").value; $("iCat").innerHTML = `<option value="">All problems</option>` + cats.map(c => `<option value="${c}" ${c === cur ? "selected" : ""}>${esc(LBL()[c] || c)}</option>`).join("");
    const s = $("iSearch").value.trim().toLowerCase(), c = $("iCat").value, st = $("iSt").value, w = $("iWho").value;
    const rows = ISS.filter(x => (!c || (x.cat || "other") === c) && (!st || (st === "fixed" ? x.status === "fixed" : x.status !== "fixed")) && (!w || (w === "auto" ? x.auto : !x.auto))
      && (!s || `${x.project} ${x.ref} ${x.sn} ${x.line} ${x.text} ${x.proposed}`.toLowerCase().includes(s)));
    $("iBody").innerHTML = rows.slice(0, 400).map(x => `<tr><td>${esc(new Date(x.at).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }))}</td>
      <td>${esc(x.project || "")}${x.projectNo ? ` <span class="sub">#${esc(x.projectNo)}</span>` : ""}</td><td><b>${esc(x.ref || x.sn)}</b><div class="sub">${esc(String(x.line || "").slice(0, 90))}</div></td>
      <td>${esc(LBL()[x.cat] || x.cat || "")}<div class="sub">${x.auto ? "checker" : "colleague"}</div></td><td>${esc(x.text)}${x.fix && x.fix.to ? `<div class="sub">→ ${esc(x.fix.to)}</div>` : ""}</td>
      <td class="mono">${esc(x.proposed || "")}</td><td><span class="st ${x.status === "fixed" ? "fixed" : "open"}">${x.status === "fixed" ? "Fixed" : "Open"}</span></td>
      <td>${x.status === "fixed" ? `<button class="btn ghost small" data-reopen="${esc(x.id)}">Reopen</button>` : `<button class="btn ghost small" data-fix="${esc(x.id)}">Mark fixed</button>`}</td></tr>`).join("")
      || `<tr><td colspan="8" class="empty">${ISS.length ? "No issues match." : "No issues yet – mismatches found by “Re-check all lines” and issues your colleagues report appear here."}</td></tr>`;
    $("iBody").querySelectorAll("[data-fix],[data-reopen]").forEach(b => b.onclick = async () => {
      const id = b.dataset.fix || b.dataset.reopen, x = ISS.find(i => i.id === id); if (!x || !db) return;
      const { id: _id, ...rec } = x; try { await db.doc("issues/" + id).set({ ...rec, status: b.dataset.fix ? "fixed" : "open" }); } catch (e) {}
    });
  }
  ["iSearch", "iCat", "iSt", "iWho"].forEach(id => $(id).addEventListener("input", renderIssues));

  function summaryText() {
    const G = groups();
    const lines = [`Hansagreen BOQ platform – issue summary ${new Date().toLocaleDateString("en-GB")}`, `${ISS.length} issues, ${ISS.filter(x => x.status !== "fixed").length} open.`, ""];
    G.forEach(g => {
      lines.push(`${LBL()[g.cat] || g.cat}: ${g.n}× (${g.open} open, ${g.manual} reported by colleagues, ${g.projects.size} projects)${g.n >= 3 ? " – RECURRING" : ""}`);
      ISS.filter(x => (x.cat || "other") === g.cat && x.status !== "fixed").slice(0, 6).forEach(x => lines.push(`  - ${x.project || ""} ${x.ref || x.sn}: ${x.text} [proposed: ${x.proposed || "—"}]`));
    });
    return lines.join("\n");
  }
  const iStatus = (t, err) => { $("iStatus").textContent = t; $("iStatus").className = "status" + (err ? " err" : ""); };
  $("iCopy").onclick = async () => {
    const t = summaryText(); let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
      const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) {} ta.remove();
    }
    iStatus(ok ? "Summary copied – paste it to Claude in the BOQ ANALYZER project to get the rules fixed." : "Copy was blocked – use Download report.", !ok);
  };
  $("iXlsx").onclick = async () => {
    if (typeof downloads === "undefined" || !downloads) return iStatus("Downloads need you to sign in with your Microsoft account.", true);
    try {
      const X = window.ExcelJS, wb = new X.Workbook();
      const head = (ws, h, w) => { ws.addRow(h).eachCell(c => { c.font = { bold: true, color: { argb: "FFFFFFFF" }, name: "Arial", size: 10 }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF357A1C" } }; }); w.forEach((x, i) => ws.getColumn(i + 1).width = x); };
      const s1 = wb.addWorksheet("Recurring problems");
      head(s1, ["Problem", "Times", "Open", "Last 30 days", "Reported by colleagues", "Projects", "What the platform does"], [26, 8, 8, 12, 12, 10, 90]);
      groups().forEach(g => s1.addRow([LBL()[g.cat] || g.cat, g.n, g.open, g.recent, g.manual, g.projects.size, RULE[g.cat] || RULE.other]).eachCell(c => c.alignment = { wrapText: true, vertical: "top" }));
      const s2 = wb.addWorksheet("All issues");
      head(s2, ["Date", "Project", "Project no.", "Line", "Description", "Problem", "Source", "Issue", "Proposed", "Status", "Fixed to"], [12, 30, 10, 12, 50, 20, 11, 60, 30, 9, 30]);
      ISS.forEach(x => s2.addRow([new Date(x.at).toLocaleDateString("en-GB"), x.project || "", x.projectNo || "", x.ref || x.sn, x.line || "", LBL()[x.cat] || x.cat || "", x.auto ? "Checker" : "Colleague", x.text, x.proposed || "", x.status === "fixed" ? "Fixed" : "Open", x.fix?.to || ""]).eachCell(c => c.alignment = { wrapText: true, vertical: "top" }));
      await downloads.save({ filename: `BOQ_platform_issue_log_${new Date().toISOString().slice(0, 10)}.xlsx`, data: new Blob([await wb.xlsx.writeBuffer()]) });
      iStatus("Issue report saved.");
    } catch (e) { iStatus("Could not save the report: " + (e.message || e), true); }
  };
  window.renderIssues = renderIssues;
})();

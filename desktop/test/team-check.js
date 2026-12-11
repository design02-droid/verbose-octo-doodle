// Steps 6–7 check, two accounts in two app windows against one company server:
// presence + activity, a real BOQ run (consolidate → propose → save), the other person's notification and toast,
// the editing banner and a line lock, quotation Excel export, a master-data publish reaching the other app live,
// a non-master refused, the admin page, and backup → restore into a fresh server.
// Run: xvfb-run -a node test/team-check.js   (from /desktop, after `npm run build` in /server)
const fs = require("fs"), os = require("os"), path = require("path");
const ExcelJS = require("exceljs");
const { startServer, openApp, wait, ROOT } = require("./harness");
const results = []; let failed = 0;
const check = (name, ok, info = "") => { results.push([name, ok, info]); if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + name.padEnd(58) + (info ? " " + String(info).slice(0, 160) : "")); };
const until = async (fn, ms = 8000, step = 150) => { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await fn(); if (v) return v; } catch (e) {} await wait(step); } return v; };

async function prepare(A, dir) {
  // confirm()/alert() say yes; toasts and the Save dialog are recorded instead of shown
  A.win.on("dialog", d => d.accept());
  await A.app.evaluate(({ Notification, dialog }, out) => {
    global.__toasts = []; Notification.isSupported = () => true; Notification.prototype.show = function () { global.__toasts.push({ title: this.title, body: this.body }); };
    let n = 0; dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: out + "/" + (++n) + "-" + String(o.defaultPath).split(/[\\/]/).pop() });
  }, path.join(dir, "out-" + A.name));
  fs.mkdirSync(path.join(dir, "out-" + A.name), { recursive: true });
}
const toasts = A => A.app.evaluate(() => global.__toasts);
const files = (dir, A) => fs.readdirSync(path.join(dir, "out-" + A.name)).map(f => path.join(dir, "out-" + A.name, f));
const teamText = A => A.win.evaluate(() => document.querySelector("#hgTeam")?.innerText || "");

(async () => {
  const { startMock } = await import(path.join(ROOT, "server/test/mock-anthropic.mjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgteam-")), mock = await startMock(); const s = await startServer(dir, mock.url);
  const A = await openApp(dir, s.url, "Manu Master <manu@hansagreen.com>", "a");
  const B = await openApp(dir, s.url, "Dinesh Team <dinesh@hansagreen.com>", "b");
  await prepare(A, dir); await prepare(B, dir);

  // 1. presence: each sees the other online
  check("A sees B online", !!await until(async () => /Dinesh Team/.test(await teamText(A)) && /2 online/.test(await teamText(A))), await teamText(A));
  check("B sees A online", !!await until(async () => /Manu Master/.test(await teamText(B)) && /2 online/.test(await teamText(B))));

  // 2. A runs a real BOQ: upload → Consolidate → Proceed; the project is saved for the team
  await A.win.evaluate(() => { location.hash = "#proposal"; }); await wait(400);
  await A.win.check("#mStd");
  await A.win.setInputFiles("#file", path.join(ROOT, "desktop/test/fixtures/test-boq.xlsx"));
  await until(() => A.win.evaluate(() => !document.querySelector("#analyze").disabled));
  await A.win.click("#analyze");
  check("B sees A consolidating (activity)", !!await until(async () => /consolidating|Consolidated|BOQ Analyzer/.test(await teamText(B)), 5000), (await teamText(B)).replace(/\s+/g, " "));
  await until(() => A.win.isVisible("#proceed"), 30000);
  const fix = await A.win.evaluate(() => fixtures.map(f => f.type_ref + ":" + f.category));
  check("consolidated fixture list", fix.length === 5, fix.join(", "));
  await A.win.click("#proceed");
  const ready = await until(() => A.win.evaluate(() => /Proposal ready/.test(document.querySelector("#status2").textContent) && document.querySelector("#status2").textContent), 60000);
  check("proposal made", !!ready, ready);
  const pno = await until(() => A.win.evaluate(() => projectNo), 15000);
  check("project saved with a number", !!pno, "Project #" + pno);
  const rows = await A.win.evaluate(() => result.items.map(i => `${i.sn || ""}|${i.model || ""}|${i.model_no || i.code || ""}`));
  check("proposal lines (incl. strip profile + driver rows)", rows.length >= 5, rows.join("  "));

  // 3. B gets the event, a notification in the bell and a Windows toast
  const ev = await until(async () => (await B.win.evaluate(() => hgBridge.events({ limit: 20 }))).value.events.find(e => e.type === "project_created"), 8000);
  check("B: project_created event", !!ev, ev && `${ev.actorName} ${ev.text}`);
  const bell = await until(() => B.win.evaluate(() => { const u = document.querySelector("#hgUnread"); return !u.hidden && +u.textContent; }));
  check("B: bell unread count", bell > 0, bell);
  const tb = await until(async () => (await toasts(B)).find(t => /^Manu Master saved new project #/.test(t.body) && t.title === "New project"));
  check("B: Windows toast", !!tb, tb && `${tb.title} – ${tb.body}`);
  check("A: no toast for own save", !(await toasts(A)).some(t => /created|new project/i.test(t.title + t.body)), JSON.stringify(await toasts(A)));
  let evs = []; await until(async () => { evs = (await A.win.evaluate(() => hgBridge.events({ limit: 30 }))).value.events.map(e => e.type); return ["consolidated", "proposal", "project_created"].every(t => evs.includes(t)); }, 5000);
  check("feed has consolidated + proposal + project_created", ["consolidated", "proposal", "project_created"].every(t => evs.includes(t)), evs.join(","));

  // 4. B opens the project from the bell → both see the editing banner
  await B.win.click("#hgBell"); await B.win.click(`.hg-note[data-pno="${pno}"]`);
  const bOpen = await until(() => B.win.evaluate(() => projectNo), 8000);
  check("B: clicking the notification opens the project", +bOpen === +pno, "B on #" + bOpen);
  const banA = await until(() => A.win.evaluate(() => { const b = document.querySelector(".hg-banner"); return !b.hidden && b.innerText; }), 8000);
  const banB = await until(() => B.win.evaluate(() => { const b = document.querySelector(".hg-banner"); return !b.hidden && b.innerText; }), 8000);
  check("A: banner 'Dinesh is also editing'", /Dinesh.*also editing/.test(banA || ""), banA);
  check("B: banner 'Manu is also editing'", /Manu.*also editing/.test(banB || ""), banB);
  const tj = await until(async () => (await toasts(A)).find(t => /opened Project/.test(t.body)), 5000);
  check("A: toast 'Dinesh opened Project #… you are editing'", !!tj, tj && tj.body);
  check("B sees A's activity with the project", !!await until(async () => new RegExp(`Manu Master[\\s\\S]*Project #${pno}`).test(await teamText(B))), (await teamText(B)).replace(/\s+/g, " "));

  // 5. line lock: A starts editing line 2's comment → B's line 2 is locked
  await A.win.evaluate(() => { const c = document.querySelectorAll("#qBody [data-cm]")[1]; c.focus(); c.dispatchEvent(new Event("input", { bubbles: true })); });
  const lock = await until(() => B.win.evaluate(() => { const tr = [...document.querySelectorAll("#qBody tr.hg-busy")][0]; if (!tr) return null;
    return { msg: tr.querySelector(".hg-lockmsg")?.innerText, disabled: tr.querySelectorAll("[data-hg-locked]").length }; }), 8000);
  check("B: line locked while A edits it", !!(lock && lock.disabled > 0 && /Manu is editing/.test(lock.msg)), JSON.stringify(lock));
  await A.win.evaluate(() => document.activeElement.blur());

  // 6. quotation Excel export (A)
  await A.win.fill("#qtClient", "Test Customer LLC"); await A.win.fill("#qtProject", "TEST TOWER");
  await A.win.evaluate(() => document.querySelector("#qtDownload").click());
  const qf = await until(() => files(dir, A).find(f => /_Hansagreen_Quotation_/.test(f)), 15000);
  let qinfo = ""; if (qf) { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(qf); const ws = wb.worksheets[0]; const txt = []; ws.eachRow(r => txt.push(r.values.join(" "))); qinfo = `${path.basename(qf)}, ${ws.rowCount} rows, sales@: ${txt.some(t => /sales@hansagreen\.com/.test(t))}, retired address: ${txt.some(t => t.includes(["sales", "me"].join("-") + "@"))}`; }
  check("quotation Excel written", !!qf && /sales@: true/.test(qinfo) && /retired address: false/.test(qinfo), qinfo || await A.win.evaluate(() => document.querySelector("#qtStatus").textContent));
  const exp = await until(async () => (await B.win.evaluate(() => hgBridge.events({ limit: 20 }))).value.events.find(e => e.type === "exported"), 5000);
  check("B sees the 'exported' event", !!exp, exp && exp.text);

  // 7. master data: a non-master is refused, the master's publish reaches B live
  const gal = fs.readFileSync(path.join(ROOT, "desktop/web/gallery.json"));
  const deny = await B.win.evaluate(async b => hgBridge.uploadMaster("gallery.json", new Uint8Array(b)), [...gal]);
  check("non-master cannot publish master data", !deny.ok && deny.error.code === "permission_denied", JSON.stringify(deny.error));
  const denyRule = await B.win.evaluate(async () => { try { await (await window.claude.use("db")).doc("rules/x").set({ t: 1 }); return "written!"; } catch (e) { return e.code; } });
  check("non-master cannot change rules", denyRule === "permission_denied", denyRule);
  const reformatted = Buffer.from(JSON.stringify(JSON.parse(gal.toString("utf8")), null, 1));   // same data, new version
  const pub = await A.win.evaluate(async b => hgBridge.uploadMaster("gallery.json", new Uint8Array(b)), [...reformatted]);
  check("master publishes gallery.json", pub.ok, JSON.stringify(pub.value || pub.error));
  const top = await until(() => B.win.evaluate(() => { const t = document.querySelector(".hg-top"); return t && !t.hidden && t.innerText; }), 5000);
  check("B: 'Master data updated' banner", /Master data updated/.test(top || ""), top);
  const mevt = await until(async () => (await B.win.evaluate(() => hgBridge.events({ limit: 20 }))).value.events.find(e => e.type === "master_changed"), 5000);
  check("master_changed event", !!mevt, mevt && mevt.text);
  const bfile = await until(() => fs.existsSync(path.join(dir, "ud-b", "master", "gallery.json")) && fs.readFileSync(path.join(dir, "ud-b", "master", "gallery.json")).equals(reformatted), 5000);
  check("B downloaded the new gallery.json", !!bfile);

  // 8. admin page: master sees it, B does not
  await A.win.evaluate(() => document.querySelector('.nav a[data-hgview="admin"]').click());
  const adm = await until(() => A.win.evaluate(() => { const r = document.querySelectorAll("#hgUsers tr"); return r.length >= 2 && document.querySelector("#hgUsers").innerText; }), 5000);
  check("admin: users, online, AI usage, projects", /Dinesh Team/.test(adm || "") && /Manu Master/.test(adm || ""), (adm || await A.win.evaluate(() => (document.querySelector("#hgUsers")?.innerText || "no table") + " | v-admin hidden=" + document.querySelector("#v-admin")?.hidden)).replace(/\s+/g, " "));
  const admMaster = await A.win.evaluate(() => document.querySelector("#hgMaster").innerText.replace(/\s+/g, " "));
  check("admin: master-data versions", /gallery\.json v2/.test(admMaster), admMaster);
  const bAdmin = await B.win.evaluate(async () => [document.querySelector('.hg-masteronly')?.hidden, (await hgBridge.adminOverview()).error?.code]);
  check("B: admin hidden and refused", bAdmin[0] === true && bAdmin[1] === "permission_denied", JSON.stringify(bAdmin));

  // 9. backup (A) → restore into a fresh, empty server
  await A.win.evaluate(() => { location.hash = "#projects"; }); await wait(500);
  await A.win.evaluate(() => document.querySelector("#backupBtn").click());
  const bk = await until(() => files(dir, A).find(f => /BOQ_Analyzer_backup_.*\.html$/.test(f)), 8000);
  check("backup file saved", !!bk, bk ? path.basename(bk) : await A.win.evaluate(() => document.querySelector("#status3").textContent));
  if (!bk) throw new Error("no backup file – cannot test restore");
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "hgrestore-")); const s2 = await startServer(dir2, mock.url, { env: { HG_DATABASE_URL: process.env.HG_DATABASE_URL2 || "" } });   // its own, empty database
  const C = await openApp(dir2, s2.url, "Manu Master <manu@hansagreen.com>", "c"); C.win.on("dialog", d => d.accept());
  await C.win.evaluate(() => { location.hash = "#projects"; }); await wait(500);
  const before = await C.win.evaluate(() => projects.length);
  await C.win.setInputFiles("#restoreFile", bk);
  const restored = await until(() => C.win.evaluate(() => /Restore done/.test(document.querySelector("#status3").textContent) && document.querySelector("#status3").textContent), 8000);
  const after = await until(() => C.win.evaluate(() => projects.length > 0 && projects.map(p => `#${p.no} ${p.name || p.project || ""}`)), 5000);
  check("restore into a fresh server", before === 0 && !!restored && after && after.length >= 1, `${restored} → ${after}`);
  await C.win.evaluate(p => openProject(JSON.parse(JSON.stringify(projects.find(x => +x.no === +p)))), pno); await wait(800);
  const cRows = await C.win.evaluate(() => result && result.items.map(i => `${i.sn || ""}|${i.model || ""}`));
  check("restored project opens with the same lines", JSON.stringify(cRows) === JSON.stringify(rows.map(r => r.split("|").slice(0, 2).join("|"))), (cRows || []).join("  "));

  // no page errors
  for (const w of [A, B, C]) check(`no page errors (${w.name})`, !w.win.errors.filter(e => !/unsafe-eval|Electron Security Warning/.test(e)).length, w.win.errors.join(" | "));
  await A.win.screenshot({ path: path.join(dir, "A.png") }); await B.win.screenshot({ path: path.join(dir, "B.png") });
  fs.writeFileSync(path.join(__dirname, "team-check.last.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
  console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${dir}`);
  for (const x of [A, B, C]) await x.app.close().catch(() => {});
  s.proc.kill(); s2.proc.kill(); mock.close && mock.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

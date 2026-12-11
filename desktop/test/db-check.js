// Step 5 check: shared db with live updates between two app windows, conflicts, master-only writes, offline cache.
const fs = require("fs"), os = require("os"), path = require("path");
const { startServer, openApp, wait, ROOT } = require("./harness");
const log = (k, v) => console.log(k.padEnd(44), typeof v === "string" ? v : JSON.stringify(v));
(async () => {
  const { startMock } = await import(path.join(ROOT, "server/test/mock-anthropic.mjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgdb-")), mock = await startMock(); let s = await startServer(dir, mock.url);
  const A = await openApp(dir, s.url, "Manu Master <manu@hansagreen.com>", "a");
  const B = await openApp(dir, s.url, "Dinesh Team <dinesh@hansagreen.com>", "b");
  // B listens to the projects collection the same way app.js does
  await B.win.evaluate(async () => { const db = await window.claude.use("db"); window.__snaps = [];
    db.collection("projects").orderBy("no", "desc").limit(1000).onSnapshot(s => window.__snaps.push({ t: Date.now(), n: s.docs.length, nos: s.docs.map(d => d.data().no), fromCache: s.metadata.fromCache })); });
  await wait(800);
  const t0 = await A.win.evaluate(async () => { const db = await window.claude.use("db"); const t = Date.now();
    await db.doc("projects/p0042").set({ no: 42, name: "CITY WALK", customer: "Meraas", updated: new Date().toISOString(), by: await (await window.claude.use("user")).id(), result: { items: [{ sn: "1", model: "LUMIBROOK", model_no: "LB-1", qty: "10" }] } }); return t; });
  await B.win.waitForFunction(() => window.__snaps.some(s => s.nos.includes(42)), null, { timeout: 5000 });
  const got = await B.win.evaluate(() => window.__snaps.find(s => s.nos.includes(42)));
  log("live update A→B (ms)", String(got.t - t0)); log("B snapshot fromCache", got.fromCache);
  // get / where / orderBy / limit / update / add / delete / lease
  const r = await B.win.evaluate(async () => { const db = await window.claude.use("db"); const o = {}; try {
    o.get = (await db.doc("projects/p0042").get()).data().name;
    await db.doc("projects/p0043").set({ no: 43, name: "MARINA", updated: new Date().toISOString() });
    o.where = (await db.collection("projects").where("no", ">", 42).get()).docs.map(d => d.id);
    o.order = (await db.collection("projects").orderBy("no", "asc").limit(1).get()).docs.map(d => d.data().no);
    await db.doc("projects/p0043").update({ customer: "Emaar" }); o.update = (await db.doc("projects/p0043").get()).data();
    const ref = await db.collection("decisions").add({ k: 1 }); o.addId = ref.id.length > 5;
    o.lease1 = (await db.doc("meta/counter").acquire({ holder: "B", ttlMs: 3000 })).acquired;
    o.missing = (await db.doc("projects/p9999").get()).exists;
    await db.doc("projects/p0043").delete(); o.deleted = !(await db.doc("projects/p0043").get()).exists;
    await db.doc("data/users/" + await (await window.claude.use("user")).id() + "/x").set({ mine: 1 });
    } catch (e) { o.ERROR = e; } return o; });
  log("get/where/orderBy/limit/update/add/delete", r);
  const lease2 = await A.win.evaluate(async () => (await (await window.claude.use("db")).doc("meta/counter").acquire({ holder: "A", ttlMs: 3000 })).acquired);
  log("lease held by B refused for A", lease2 === false ? "yes" : "NO");
  // per-person data: A cannot read B's folder
  const other = await A.win.evaluate(async (bid) => { try { await (await window.claude.use("db")).doc("data/users/" + bid + "/x").get(); return "read!"; } catch (e) { return e.code; } }, await B.win.evaluate(async () => (await window.claude.use("user")).id()));
  log("A reads B's personal data", other);
  // conflict: a document B has not loaded (no live copy) – version unknown, so the server answers 409 with its copy
  await A.win.evaluate(async () => (await window.claude.use("db")).doc("plans/x1").set({ name: "A newer", updated: new Date().toISOString() }));
  const conflict = await B.win.evaluate(async () => { const db = await window.claude.use("db");
    await db.doc("plans/x1").set({ name: "B older", updated: "2020-01-01T00:00:00.000Z" }); const a = (await db.doc("plans/x1").get()).data().name;
    await db.doc("plans/x2").set({ name: "first", updated: "2020-01-01T00:00:00.000Z" });
    return a; });
  log("conflict, theirs newer → theirs kept", conflict);
  await A.win.evaluate(async () => (await window.claude.use("db")).doc("plans/x2").set({ name: "A older", updated: "2019-01-01T00:00:00.000Z" }));
  const conflict2 = await B.win.evaluate(async () => (await (await window.claude.use("db")).doc("plans/x2").get()).data().name);
  log("conflict, ours newer → ours written", conflict2);
  // master-only collections, enforced by the server
  const nm = await B.win.evaluate(async () => { const db = await window.claude.use("db"); const o = {};
    for (const [k, f] of [["rule", () => db.doc("rules/r-x").set({ m: "X" })], ["datasheet", () => db.collection("datasheets").add({ m: "X" })]]) { try { await f(); o[k] = "WRITTEN"; } catch (e) { o[k] = e.code; } } return o; });
  log("non-master writes rules/datasheets", nm);
  const ms = await A.win.evaluate(async () => { const db = await window.claude.use("db"); await db.doc("rules/r-x").set({ m: "X", at: new Date().toISOString() }); await db.doc("rules/r-x").delete(); return "ok"; });
  log("master writes/deletes a rule", ms);
  // offline: stop the server, reopen B → register from the local cache, writes refused
  await B.app.close(); s.proc.kill(); await wait(500);
  const B2 = await openApp(dir, s.url, "Dinesh Team <dinesh@hansagreen.com>", "b");
  const off = await B2.win.evaluate(async () => { const db = await window.claude.use("db"); const o = {};
    o.snap = await new Promise(res => db.collection("projects").orderBy("no", "desc").onSnapshot(s => res({ n: s.docs.length, fromCache: s.metadata.fromCache, name: s.docs[0] && s.docs[0].data().name }), e => res({ err: e.code })));
    try { await db.doc("projects/p0044").set({ no: 44 }); o.write = "WRITTEN"; } catch (e) { o.write = e.code; }
    o.acct = document.getElementById("hgAcct").innerText.replace(/\n/g, " | ");
    return o; });
  log("offline: cached register + read-only", off);
  // server back → the app reconnects by itself
  s = await startServer(dir, mock.url, { port: s.cfg.port });
  await B2.win.waitForFunction(() => /Connected/.test(document.getElementById("hgAcct").innerText), null, { timeout: 40000 });
  log("reconnects when the server is back", "yes");
  console.log("page errors:", [...A.win.errors, ...B2.win.errors]);
  await A.app.close(); await B2.app.close(); s.proc.kill(); mock.srv.close();
})().catch(e => { console.error(e); process.exit(1); });

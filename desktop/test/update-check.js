// Step 8 check: the company server hosts the installer and the update feed; the app finds a newer version,
// downloads it, checks its sha512, tells the user (banner + "Restart now / Later"), saves work and calls the installer.
// The last step – Windows running the NSIS installer – can only happen on Windows; here the call is recorded.
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { startServer, openApp, wait, ROOT } = require("./harness");
let failed = 0; const check = (n, ok, info = "") => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n.padEnd(56) + " " + String(info).slice(0, 170)); };
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await wait(200); } return null; };
(async () => {
  const { startMock } = await import(path.join(ROOT, "server/test/mock-anthropic.mjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgupd-")), mock = await startMock(); const s = await startServer(dir, mock.url);
  // what PUBLISH.md says to copy: latest.yml + Setup-<version>.exe (+ .blockmap) into the server's updates folder
  const upd = path.join(s.cfg.dataDir, "updates"), exe = "Hansagreen-BOQ-Analyzer-Setup-1.0.1.exe", bytes = crypto.randomBytes(3 * 1048576);
  fs.writeFileSync(path.join(upd, exe), bytes);
  const sha = crypto.createHash("sha512").update(bytes).digest("base64");
  fs.writeFileSync(path.join(upd, "latest.yml"), `version: 1.0.1\nfiles:\n  - url: ${exe}\n    sha512: ${sha}\n    size: ${bytes.length}\npath: ${exe}\nsha512: ${sha}\nreleaseDate: '${new Date().toISOString()}'\n`);
  if (process.platform !== "win32") fs.copyFileSync(path.join(upd, "latest.yml"), path.join(upd, "latest-linux.yml"));   // the updater asks for latest.yml on Windows, latest-linux.yml here
  const r1 = await fetch(s.url + "/download"); const b1 = Buffer.from(await r1.arrayBuffer());
  check("GET /download (no sign-in) serves the newest installer", r1.ok && b1.equals(bytes) && /Hansagreen BOQ Analyzer Setup\.exe/.test(r1.headers.get("content-disposition")), r1.headers.get("content-disposition"));
  const r2 = await fetch(s.url + "/updates/latest.yml"); check("GET /updates/latest.yml", r2.ok && /version: 1\.0\.1/.test(await r2.text()), r2.headers.get("content-type"));
  const r3 = await fetch(s.url + "/updates/..%2Fserver.json"); check("no files outside the updates folder", r3.status === 404, r3.status);
  const page = await (await fetch(s.url + "/")).text(); check("download page links /download", /href="\/download"/.test(page));

  const ucfg = path.join(dir, "app-update.yml"); fs.writeFileSync(ucfg, `provider: generic\nurl: ${s.url}/updates/\nupdaterCacheDirName: hansagreen-boq-analyzer-updater\n`);
  const A = await openApp(dir, s.url, "Manu Master <manu@hansagreen.com>", "a", { HG_TEST_UPDATES: "1", HG_TEST_UPDATE_CONFIG: ucfg });
  await A.app.evaluate(({ dialog }) => { global.__asked = null; dialog.showMessageBox = async (w, o) => { global.__asked = o.message; return { response: 0 }; }; });
  await A.win.evaluate(() => { window.__saved = 0; const f = window.HGsaveNow; window.HGsaveNow = function () { window.__saved++; return f && f.apply(this, arguments); }; });
  // record the installer call instead of running it (Windows only)
  await until(() => A.app.evaluate(() => { if (!global.__hgUpdater) return false; global.__installed = null; global.__hgUpdater.quitAndInstall = (a, b) => { global.__installed = { silent: a, runAfter: b }; }; return true; }), 5000);
  check("app version before", (await A.app.evaluate(({ app }) => app.getVersion())) === "1.0.0");
  const asked = await until(() => A.app.evaluate(() => global.__asked), 30000);
  check("update found, downloaded, sha512 checked → user asked", /Version 1\.0\.1 .* is ready/.test(asked || ""), asked);
  const banner = await until(() => A.win.evaluate(() => { const t = document.querySelector(".hg-top"); return t && !t.hidden && t.innerText; }), 5000);
  check("in-app banner 'Version 1.0.1 is ready'", /Version 1\.0\.1 is ready/.test(banner || ""), (banner || "").replace(/\s+/g, " "));
  const inst = await until(() => A.app.evaluate(() => global.__installed), 8000);
  check("'Restart now' saves work, then runs the installer", !!inst && (await A.win.evaluate(() => window.__saved)) > 0, JSON.stringify(inst));
  await A.app.close(); s.proc.kill(); mock.close && mock.close();
  console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

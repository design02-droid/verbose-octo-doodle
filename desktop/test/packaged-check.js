// Packaged app check (asar build): config.json is read from the resources folder, the test sign-in is refused,
// the Microsoft sign-in page shows, and the app's pages and local libraries load from inside the package.
// Run after `electron-builder --dir` (Linux) – the Windows build packs the same files.
const path = require("path"), fs = require("fs"), os = require("os");
const { _electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const exe = process.argv[2] || path.join(__dirname, "..", "dist", "linux-unpacked", "hansagreen-boq-analyzer");
let failed = 0; const check = (n, ok, info = "") => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n.padEnd(52) + " " + String(info).slice(0, 170)); };
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hgpkg-"));
  const app = await _electron.launch({ executablePath: exe, args: ["--no-sandbox"], env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), HG_DEV_USER: "Intruder <x@hansagreen.com>", HG_DEV_SECRET: "x", HG_USERDATA: path.join(home, "elsewhere") } });
  const win = await app.firstWindow(); const ext = []; win.on("request", r => { if (!/^(app|data|blob|devtools):/.test(r.url())) ext.push(r.url()); });
  await win.waitForLoadState("domcontentloaded");
  const info = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, ud: app.getPath("userData"), version: app.getVersion() }));
  check("runs packaged", info.packaged, JSON.stringify(info));
  check("HG_USERDATA ignored when packaged", !/elsewhere/.test(info.ud), info.ud);
  check("test sign-in refused → Microsoft sign-in page", /signin\.html$/.test(win.url()), win.url());
  const txt = await win.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
  check("sign-in page text", /Microsoft/.test(txt), txt.slice(0, 120));
  // the app pages and libraries come from inside app.asar
  await win.evaluate(() => { location.href = "app://hg/index.html"; });
  await win.waitForFunction(() => document.readyState === "complete", null, { timeout: 20000 });
  await win.waitForTimeout(1500);
  const libs = await win.evaluate(() => ({ XLSX: typeof XLSX, ExcelJS: typeof ExcelJS, JSZip: typeof JSZip, pdfjs: typeof pdfjsLib, DATA: typeof DATA !== "undefined" && DATA && (DATA.catalogue || []).length, font: document.fonts.check("16px 'Plus Jakarta Sans'") }));
  check("libraries + catalogue load from the package", libs.XLSX === "object" && libs.ExcelJS === "object" && libs.JSZip === "function" && libs.pdfjs === "object" && libs.DATA > 0, JSON.stringify(libs));
  const r = await win.evaluate(async () => { const a = await fetch("app://hg/../../../etc/passwd").then(r => r.status).catch(() => "blocked"); const b = await fetch("app://hg/%2e%2e/%2e%2e/main.js").then(r => r.status).catch(() => "blocked"); return [a, b]; });
  check("no files outside web/ through the app:// protocol", r.every(x => x === 404 || x === "blocked"), JSON.stringify(r));
  check("no requests to the internet", ext.length === 0, ext.join(" "));
  await app.close();
  console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

// Test harness: starts a mock Anthropic API, the real company server (test sign-in enabled) and real app windows.
// Used by run-e2e.js. Never part of the installed app.
const path = require("path"), fs = require("fs"), os = require("os"), { spawn } = require("child_process");
const { _electron } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const ROOT = path.resolve(__dirname, "..", ".."), SECRET = "test-secret-" + Date.now();
const wait = ms => new Promise(r => setTimeout(r, ms));

async function startServer(dir, mockUrl, extra = {}) {
  const env = extra.env || {}; extra = { ...extra }; delete extra.env;
  const port = extra.port || 19000 + Math.floor(Math.random() * 900);
  const cfg = { port, host: "127.0.0.1", tenantId: "", clientId: "", devAuthSecret: SECRET, masterEmails: ["manu@hansagreen.com"], dataDir: path.join(dir, "server"),
    anthropic: { apiKey: "test-key", baseUrl: mockUrl }, ...extra };
  fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(path.join(dir, "server.json"), JSON.stringify(cfg));
  const log = fs.openSync(path.join(dir, "server.log"), "a");
  const p = spawn(process.execPath, [path.join(ROOT, "server/build/index.js")], { env: { ...process.env, HG_SERVER_CONFIG: path.join(dir, "server.json"), ...env }, stdio: ["ignore", log, log] });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + "/health")).ok) return { proc: p, url, cfg }; } catch {} await wait(100); }
  throw new Error("server did not start – see " + path.join(dir, "server.log"));
}

async function openApp(dir, serverUrl, who, name, env = {}) {
  const ud = path.join(dir, "ud-" + name); fs.mkdirSync(ud, { recursive: true });
  fs.writeFileSync(path.join(dir, "cfg-" + name + ".json"), JSON.stringify({ serverUrl, tenantId: "dev", clientId: "dev" }));
  const app = await _electron.launch({
    executablePath: path.join(ROOT, "desktop/node_modules/electron/dist/electron"),
    args: ["--no-sandbox", path.join(ROOT, "desktop")],
    env: { ...process.env, HG_CONFIG: path.join(dir, "cfg-" + name + ".json"), HG_DEV_USER: who, HG_DEV_SECRET: SECRET, HG_USERDATA: ud, HG_MULTI: "1", ...env }
  });
  const win = await app.firstWindow();
  win.errors = []; win.on("pageerror", e => win.errors.push(String(e))); win.on("console", m => { if (m.type() === "error") win.errors.push(m.text().slice(0, 300)); });
  await win.waitForURL(/index\.html/, { timeout: 30000 });
  await win.waitForFunction(() => typeof DATA !== "undefined" && DATA && window.claude, null, { timeout: 30000 });
  return { app, win, name };
}
module.exports = { startServer, openApp, wait, ROOT, SECRET };

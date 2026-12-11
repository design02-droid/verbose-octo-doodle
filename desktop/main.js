// Hansagreen BOQ Analyzer – Electron main process.
// Loads the web app from the package (app://hg/), supplies the host services the page expects
// (user, sample, downloads, db) over IPC, and connects to the company server for sign-in, data, presence and the AI.
const { app, BrowserWindow, protocol, net, ipcMain, dialog, shell, Notification, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const { load: loadConfig } = require("./lib/config");
const { Auth } = require("./lib/auth");
const { Server, Live } = require("./lib/net");
const { Db } = require("./lib/db");
const { Master } = require("./lib/master");
const { Ai } = require("./lib/ai");
const updater = require("./lib/updater");

const APP_ID = "com.hansagreen.boqanalyzer";
const WEB = path.join(__dirname, "web");
const NM = path.join(__dirname, "node_modules");
// CDN libraries of the original page, served from local copies (same versions)
const VENDOR = {
  "xlsx.full.min.js": path.join(NM, "xlsx/dist/xlsx.full.min.js"),
  "exceljs.min.js": path.join(NM, "exceljs/dist/exceljs.min.js"),
  "jszip.min.js": path.join(NM, "jszip/dist/jszip.min.js"),
  "pdf.min.js": path.join(NM, "pdfjs-dist/build/pdf.min.js"),
  "pdf.worker.min.js": path.join(NM, "pdfjs-dist/build/pdf.worker.min.js")
};
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob: data:";

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
app.setAppUserModelId(APP_ID);
if (!app.isPackaged && process.env.HG_USERDATA) app.setPath("userData", process.env.HG_USERDATA);     // testing: a separate profile per test window
app.commandLine.appendSwitch("disable-component-update");     // no background calls to Google update servers
if (!app.requestSingleInstanceLock() && !process.env.HG_MULTI) { app.quit(); }

let cfg, auth, server, live, db, master, ai, win, me = null, prefs = {}, presence = [];

/* ---------------- files for the page ---------------- */
function resolveFile(urlPath) {
  const p = decodeURIComponent(urlPath).replace(/^\/+/, "");
  if (p.startsWith("vendor/")) return VENDOR[p.slice(7)] || null;
  if (p.startsWith("fonts/")) { const f = path.normalize(path.join(NM, "@fontsource", p.slice(6))); return f.startsWith(path.join(NM, "@fontsource")) ? f : null; }
  const fromServer = master && master.pathFor(p); if (fromServer) return fromServer;        // catalogue etc. published on the server
  const f = path.normalize(path.join(WEB, p || "index.html"));
  return f.startsWith(WEB) ? f : null;
}
function registerProtocol() {
  protocol.handle("app", async req => {
    const u = new URL(req.url);
    const f = resolveFile(u.pathname);
    if (!f || !fs.existsSync(f)) return new Response("Not found", { status: 404 });
    const res = await net.fetch(pathToFileURL(f).toString());
    const headers = new Headers(res.headers);
    if (/\.html?$/.test(f)) headers.set("Content-Security-Policy", CSP);
    headers.set("Cache-Control", "no-cache");
    return new Response(res.body, { status: res.status, headers });
  });
}

/* ---------------- window ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640, show: false,
    title: "Hansagreen BOQ Analyzer", icon: path.join(__dirname, "build", "icon.ico"), backgroundColor: "#eef1f8",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: process.platform !== "linux"   /* Windows and macOS use the system spell checker; elsewhere Chromium would download dictionaries from Google */ }
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) { shell.openExternal(url); return { action: "deny" }; }   // product pages etc. in the browser
    return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true } } };
  });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("app://")) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on("did-start-navigation", (e) => { if (e.isMainFrame && !e.isSameDocument) db && db.dropPage(win.webContents); });
  win.on("closed", () => { win = null; });
  return win;
}
const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); };

/* ---------------- sign-in flow ---------------- */
async function afterSignIn() {
  try { me = await server.get("/me"); } catch (e) { const u = auth.user(); me = { ...u, isMaster: false, offline: true }; }
  try { const r = await db.getDoc(`data/users/${me.id}/notify`); prefs = (r.exists && r.data) || {}; } catch (e) { prefs = {}; }
  live.connect();
  try { await Promise.race([master.sync(), new Promise(r => setTimeout(r, 15000))]); } catch (e) { /* offline: last downloaded copy, else packaged copy */ }
  win.loadURL("app://hg/index.html");
  updater.start(cfg, win);
}
async function start() {
  createWindow();
  if (!cfg) { win.loadURL("app://hg/desktop/signin.html#noconfig"); return; }
  if (await auth.trySilent()) return afterSignIn();
  win.loadURL("app://hg/desktop/signin.html");
}

/* ---------------- notifications ---------------- */
const TOAST_DEFAULT = { project_created: true, proposal: true, master_changed: true, joined_project: true, line_comment: true, project_saved: false, consolidated: false, exported: false, line_changed: false, line_lock: false, signin: false, signout: false };
const wants = type => (type in prefs ? !!prefs[type] : !!TOAST_DEFAULT[type]);
const TOAST_TITLE = { project_created: "New project", proposal: "Proposal made", master_changed: "Master data updated", joined_project: "Also editing your project", line_comment: "Comment on a line",
  project_saved: "Project saved", consolidated: "BOQ consolidated", exported: "Exported", line_changed: "Line changed", line_lock: "Line locked", signin: "Signed in", signout: "Signed out" };
function toast(ev) {
  if (!Notification.isSupported() || !wants(ev.type) || ev.quiet) return;
  const text = String(ev.text || ""), who = ev.actorName && !text.startsWith(ev.actorName) ? ev.actorName + " " : "";
  const n = new Notification({ title: ev.title || TOAST_TITLE[ev.type] || "Hansagreen BOQ Analyzer", body: who + text, icon: path.join(__dirname, "build", "icon.png"), silent: false });
  n.on("click", () => { if (!win) return; if (win.isMinimized()) win.restore(); win.focus(); if (ev.projectNo) send("team", { type: "open-project", projectNo: ev.projectNo }); });
  n.show();
}

/* ---------------- IPC: what the page may ask for ---------------- */
const wrap = fn => async (e, ...a) => { try { return { ok: true, value: await fn(e, ...a) }; } catch (err) { return { ok: false, error: { code: (err && err.code) || "upstream_error", message: (err && err.message) || String(err) } }; } };
function registerIpc() {
  ipcMain.handle("auth:signIn", wrap(async () => { await auth.signIn(); await afterSignIn(); return true; }));
  ipcMain.handle("auth:signOut", wrap(async () => { live.close(); try { await server.post("/presence/signout", {}); } catch (e) {} await auth.signOut(); app.relaunch(); app.exit(0); }));
  ipcMain.handle("auth:me", wrap(async () => me && { id: me.id, name: me.name, email: me.email, isMaster: !!me.isMaster }));
  ipcMain.handle("auth:config", wrap(async () => ({ hasConfig: !!cfg, server: cfg && cfg.serverUrl, version: app.getVersion() })));
  ipcMain.handle("user:profiles", wrap(async (e, ids) => server.post("/users/profiles", { ids: (ids || []).slice(0, 500) })));

  ipcMain.handle("db:call", wrap(async (e, op, a) => {
    switch (op) {
      case "getDoc": return db.getDoc(a.path);
      case "getCol": return db.getCol(a.q);
      case "set": return db.set(a.path, a.data);
      case "update": return db.update(a.path, a.data);
      case "delete": return db.remove(a.path);
      case "add": return db.add(a.col, a.data);
      case "acquire": return db.acquire(a.path, a.opts);
      default: throw { code: "invalid_argument", message: "Unknown db call " + op };
    }
  }));
  ipcMain.on("db:watch", (e, wid, q) => { db.watch(e.sender, wid, q).catch(() => {}); });
  ipcMain.on("db:unwatch", (e, wid) => db.unwatch(wid));

  ipcMain.handle("ai:json", wrap((e, reqId, payload) => ai.json(reqId, payload)));
  ipcMain.on("ai:abort", (e, reqId) => ai.abort(reqId));

  ipcMain.handle("file:save", wrap(async (e, { filename, bytes }) => {
    const name = String(filename || "download").replace(/[\\/:*?"<>|]+/g, "_");
    const ext = path.extname(name).slice(1);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("downloads"), name), filters: ext ? [{ name: ext.toUpperCase() + " file", extensions: [ext] }, { name: "All files", extensions: ["*"] }] : [] });
    if (r.canceled || !r.filePath) throw { code: "declined", message: "Save cancelled." };
    await fs.promises.writeFile(r.filePath, Buffer.from(bytes));
    return { path: r.filePath };
  }));

  ipcMain.on("team:activity", (e, a) => live.setActivity(a));
  ipcMain.handle("team:event", wrap((e, ev) => server.post("/events", ev)));
  ipcMain.handle("team:events", wrap((e, f) => server.get("/events?" + new URLSearchParams(Object.entries(f || {}).filter(([, v]) => v != null && v !== "")))));
  ipcMain.handle("team:presence", wrap(async () => presence));
  ipcMain.handle("team:toast", wrap(async (e, ev) => toast(ev)));
  ipcMain.handle("team:prefs", wrap(async () => ({ prefs, defaults: TOAST_DEFAULT })));
  ipcMain.handle("team:setPrefs", wrap(async (e, p) => { prefs = { ...p }; await db.set(`data/users/${me.id}/notify`, { ...prefs, updated: new Date().toISOString() }); return prefs; }));
  ipcMain.handle("team:status", wrap(async () => ({ online: live.connected })));
  ipcMain.handle("admin:overview", wrap(() => server.get("/admin/overview")));
  ipcMain.handle("admin:uploadMaster", wrap((e, file, bytes) => master.upload(file, bytes)));
  ipcMain.handle("master:list", wrap(async () => master.list()));
  ipcMain.handle("update:restart", wrap(async () => updater.restart()));
}

/* ---------------- startup ---------------- */
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(async () => {
  if (process.platform === "linux") { try { require("electron").session.defaultSession.setSpellCheckerEnabled(false); } catch (e) {} }   // no dictionary downloads from Google
  cfg = loadConfig();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "File", submenu: [{ role: "reload", label: "Reload" }, { type: "separator" }, { role: "quit", label: "Exit" }] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ role: "zoomIn" }, { role: "zoomOut" }, { role: "resetZoom" }, { type: "separator" }, { role: "togglefullscreen" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }])] }
  ]));
  registerProtocol();
  if (cfg) {
    auth = new Auth(cfg); server = new Server(cfg, auth); live = new Live(cfg, auth);
    db = new Db(server, live); master = new Master(server, live); ai = new Ai(server);
    live.on("msg", m => {
      if (m.type === "presence") { presence = m.users || []; send("team", { type: "presence", users: presence }); }
      if (m.type === "event") { send("team", { type: "event", event: m.event }); if (me && m.event.actorId !== me.id) toast(m.event); }
    });
    live.on("status", up => send("team", { type: "status", online: up }));
    master.on("updated", m => send("team", { type: "master", file: m.file, by: m.byName || "" }));
  }
  registerIpc();
  start();
});
app.on("before-quit", () => { try { db && db.flush(true); } catch (e) {} });
app.on("window-all-closed", () => { try { live && live.close(); } catch (e) {} try { db && db.flush(true); } catch (e) {} app.quit(); });

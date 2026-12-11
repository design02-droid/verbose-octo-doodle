// Automatic updates from the company server (electron-updater, generic provider: <serverUrl>/updates/latest.yml).
const { app, dialog } = require("electron");
let autoUpdater = null, started = false;

function start(cfg, win) {
  const test = !app.isPackaged && process.env.HG_TEST_UPDATES === "1";   // test run only: drives the Windows updater against a test server
  if (started || (!app.isPackaged && !test) || !cfg || !cfg.serverUrl) return;      // only the installed app updates itself
  started = true;
  if (test) { const { NsisUpdater } = require("electron-updater"); autoUpdater = new NsisUpdater(); autoUpdater.forceDevUpdateConfig = true;
    if (process.env.HG_TEST_UPDATE_CONFIG) autoUpdater.updateConfigPath = process.env.HG_TEST_UPDATE_CONFIG; global.__hgUpdater = autoUpdater; }
  else ({ autoUpdater } = require("electron-updater"));
  autoUpdater.setFeedURL({ provider: "generic", url: cfg.serverUrl + "/updates/" });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", async info => {
    if (win && !win.isDestroyed()) win.webContents.send("team", { type: "update", version: info.version });
    const r = await dialog.showMessageBox(win, {
      type: "info", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1, title: "Update ready",
      message: `Version ${info.version} of the Hansagreen BOQ Analyzer is ready.`,
      detail: "Restart the app to use it. Your work is saved first. If you choose Later, it installs when you close the app."
    });
    if (r.response === 0) restart();
  });
  autoUpdater.on("error", e => console.warn("update check failed:", e && e.message));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, test ? 1000 : 10000);
  setInterval(check, 2 * 3600 * 1000);
}
async function restart(win) {
  if (!autoUpdater) return;
  const { BrowserWindow } = require("electron");
  for (const w of BrowserWindow.getAllWindows()) { try { await w.webContents.executeJavaScript("try{window.HGsaveNow&&window.HGsaveNow()}catch(e){}"); } catch (e) {} }
  setTimeout(() => autoUpdater.quitAndInstall(false, true), 1500);
}
module.exports = { start, restart };

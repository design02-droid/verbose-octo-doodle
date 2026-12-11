// Loads config.json: { serverUrl, tenantId, clientId }. No secrets live here.
// Search order: HG_CONFIG env (testing) → %APPDATA%\Hansagreen BOQ Analyzer\config.json → installed copy (resources) → project folder.
const fs = require("fs");
const path = require("path");
const { app } = require("electron");

function load() {
  const places = [
    process.env.HG_CONFIG,
    path.join(app.getPath("userData"), "config.json"),
    app.isPackaged ? path.join(process.resourcesPath, "config.json") : null,
    path.join(__dirname, "..", "config.json")
  ].filter(Boolean);
  for (const p of places) {
    try {
      const c = JSON.parse(fs.readFileSync(p, "utf8"));
      if (!c.serverUrl) continue;
      c.serverUrl = String(c.serverUrl).replace(/\/+$/, "");
      c.apiScope = c.apiScope || (c.clientId ? `api://${c.clientId}/access_as_user` : "");
      c._file = p;
      return c;
    } catch (e) { /* try the next place */ }
  }
  return null;
}
module.exports = { load };

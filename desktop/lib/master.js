// Master data (catalogue data.json, quotes.json, gallery.json, webspec.json) comes from the company server.
// Downloaded at start and whenever the master account publishes a change; served to the page in place of the packaged copy.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { app } = require("electron");
const { EventEmitter } = require("events");

const FILES = ["data.json", "quotes.json", "gallery.json", "webspec.json"];

class Master extends EventEmitter {
  constructor(server, live) {
    super(); this.server = server; this.live = live;
    this.dir = path.join(app.getPath("userData"), "master"); fs.mkdirSync(this.dir, { recursive: true });
    this.indexFile = path.join(this.dir, "index.json");
    try { this.index = JSON.parse(fs.readFileSync(this.indexFile, "utf8")); } catch (e) { this.index = {}; }
    live.on("msg", m => { if (m.type === "master") this.sync().then(ch => { if (ch.includes(m.file)) this.emit("updated", m); }).catch(() => {}); });
  }
  // the server copy for a file name, if we have it (otherwise the packaged copy is used)
  pathFor(name) { const f = path.join(this.dir, name); return FILES.includes(name) && this.index[name] && fs.existsSync(f) ? f : null; }
  list() { return this.index; }
  async sync() {
    const r = await this.server.get("/master");
    const changed = [];
    for (const f of r.files || []) {
      if (!FILES.includes(f.file) || (this.index[f.file] && this.index[f.file].sha256 === f.sha256)) continue;
      const res = await this.server.request("GET", "/master/" + f.file, undefined, { raw: true });
      const buf = Buffer.from(await res.arrayBuffer());
      if (crypto.createHash("sha256").update(buf).digest("hex") !== f.sha256) continue;     // incomplete download: keep the old copy
      const tmp = path.join(this.dir, f.file + ".tmp"); fs.writeFileSync(tmp, buf); fs.renameSync(tmp, path.join(this.dir, f.file));
      this.index[f.file] = { version: f.version, sha256: f.sha256, updated: f.updated, updatedBy: f.updatedByName || f.updatedBy };
      changed.push(f.file);
    }
    if (changed.length) fs.writeFileSync(this.indexFile, JSON.stringify(this.index, null, 1));
    return changed;
  }
  async upload(file, bytes) {
    if (!FILES.includes(file)) throw { code: "invalid_argument", message: "Unknown master file " + file };
    const text = Buffer.from(bytes).toString("utf8");
    try { JSON.parse(text); } catch (e) { throw { code: "invalid_argument", message: file + " is not valid JSON." }; }
    const r = await this.server.request("PUT", "/master/" + file, { content: text });
    await this.sync();
    return r;
  }
}
module.exports = { Master, FILES };

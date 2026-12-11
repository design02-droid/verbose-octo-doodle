// Shared project register client (main process).
// Mirrors watched collections from the server, keeps a cache in %APPDATA% (instant start, read-only offline),
// applies live changes pushed over the WebSocket, and resolves write conflicts by keeping the newer `updated`.
const fs = require("fs");
const path = require("path");
const { app } = require("electron");

const enc = s => s.split("/").map(encodeURIComponent).join("/");
function parseDoc(p) { const s = String(p).split("/").filter(Boolean); if (s.length < 2 || s.length % 2) throw { code: "invalid_argument", message: "Bad document path: " + p }; return { col: s.slice(0, -1).join("/"), id: s[s.length - 1] }; }
function checkCol(p) { const s = String(p).split("/").filter(Boolean); if (!s.length || s.length % 2 === 0) throw { code: "invalid_argument", message: "Bad collection path: " + p }; return s.join("/"); }
const getField = (o, f) => String(f).split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const tsOf = d => { const x = d && (d.data || {}); return Date.parse(x.updated || x.at || x.keptAt || d && d.updated || 0) || 0; };

function cmp(a, b) { if (a === b) return 0; if (a === undefined || a === null) return -1; if (b === undefined || b === null) return 1; return a < b ? -1 : 1; }
function evaluate(entries, q) {
  let list = entries;
  for (const [f, op, v] of q.where || []) {
    list = list.filter(([, d]) => { const x = getField(d.data, f);
      switch (op) { case "==": return x === v; case "!=": return x !== v; case "<": return x < v; case "<=": return x <= v; case ">": return x > v; case ">=": return x >= v;
        case "in": return Array.isArray(v) && v.includes(x); case "not-in": return Array.isArray(v) && !v.includes(x);
        case "array-contains": return Array.isArray(x) && x.includes(v); case "array-contains-any": return Array.isArray(x) && Array.isArray(v) && v.some(y => x.includes(y)); default: return false; } });
  }
  if ((q.orderBy || []).length) list = [...list].sort(([, a], [, b]) => { for (const [f, dir] of q.orderBy) { const c = cmp(getField(a.data, f), getField(b.data, f)); if (c) return dir === "desc" ? -c : c; } return 0; });
  if (q.limit) list = list.slice(0, q.limit);
  return list;
}

class Db {
  constructor(server, live) {
    this.server = server; this.live = live;
    this.mirrors = new Map();   // col -> { docs: Map(id -> {data, version, updated, updatedBy}), full }
    this.watches = new Map();   // watchId -> { wc, q, fromCache }
    this.dir = path.join(app.getPath("userData"), "cache");
    fs.mkdirSync(this.dir, { recursive: true });
    this.dirty = new Set();
    live.on("msg", m => { if (m.type === "db") this.applyRemote(m); });
    live.on("status", up => { if (up) this.refetchAll(); });
  }
  cacheFile(col) { return path.join(this.dir, col.replace(/[^a-z0-9_-]+/gi, "__") + ".json"); }
  mirror(col) {
    let m = this.mirrors.get(col);
    if (!m) {
      m = { docs: new Map(), full: false, cached: false };
      try { const j = JSON.parse(fs.readFileSync(this.cacheFile(col), "utf8")); for (const [id, d] of Object.entries(j.docs || {})) m.docs.set(id, d); m.full = !!j.full; m.cached = true; } catch (e) {}
      this.mirrors.set(col, m);
    }
    return m;
  }
  persist(col) {
    this.dirty.add(col);
    if (!this.pt) this.pt = setTimeout(() => this.flush(false), 1000);     // at most one write per second; never starved by new changes
  }
  flush(sync) {
    clearTimeout(this.pt); this.pt = null;
    for (const c of this.dirty) { const m = this.mirrors.get(c); if (!m) continue;
      const file = this.cacheFile(c), tmp = file + ".tmp", body = JSON.stringify({ full: m.full, docs: Object.fromEntries(m.docs) });
      if (sync) { try { fs.writeFileSync(tmp, body); fs.renameSync(tmp, file); } catch (e) {} }
      else fs.promises.writeFile(tmp, body).then(() => fs.promises.rename(tmp, file)).catch(() => {}); }
    this.dirty.clear();
  }
  put(col, id, d) {   // apply a doc to the mirror if not older than what we have
    const m = this.mirror(col), cur = m.docs.get(id);
    if (cur && d && cur.version > d.version) return false;
    if (d) m.docs.set(id, d); else m.docs.delete(id);
    this.persist(col); return true;
  }

  /* ---------- snapshots to the page ---------- */
  snapFor(w, fromCache) {
    const m = this.mirror(w.q.col);
    if (w.q.docId) { const d = m.docs.get(w.q.docId); return { kind: "doc", id: w.q.docId, exists: !!d, data: d ? d.data : null, metadata: { fromCache } }; }
    return { kind: "col", docs: evaluate([...m.docs.entries()], w.q).map(([id, d]) => ({ id, data: d.data })), metadata: { fromCache } };
  }
  emit(wid, fromCache) {
    const w = this.watches.get(wid); if (!w || w.wc.isDestroyed()) { this.watches.delete(wid); return; }
    w.wc.send("db:snap", { id: wid, snap: this.snapFor(w, fromCache) });
  }
  emitCol(col, onlyDocId) {
    for (const [wid, w] of this.watches) if (w.q.col === col && (!w.q.docId || !onlyDocId || w.q.docId === onlyDocId)) this.emit(wid, !this.live.connected && w.fromCache);
  }

  async watch(wc, wid, q) {
    q.col = checkCol(q.col);
    const w = { wc, q, fromCache: true }; this.watches.set(wid, w);
    this.live.subscribe(q.col);
    const m = this.mirror(q.col);
    if (m.cached && (q.docId ? m.docs.has(q.docId) || m.full : m.full)) this.emit(wid, true);   // instant start from the local copy
    await this.fetch(wid);
  }
  async fetch(wid) {
    const w = this.watches.get(wid); if (!w) return;
    try {
      if (w.q.docId) {
        const r = await this.server.get(`/db/${enc(w.q.col)}/${encodeURIComponent(w.q.docId)}`);
        this.put(w.q.col, w.q.docId, r.exists ? r.doc : null);
      } else {
        const r = await this.server.get(`/db/${enc(w.q.col)}`);
        const m = this.mirror(w.q.col); m.docs = new Map(r.docs.map(d => [d.id, d.doc])); m.full = true; this.persist(w.q.col);
      }
      w.fromCache = false; this.emit(wid, false);
    } catch (e) {
      if (!w.wc.isDestroyed()) {
        const m = this.mirror(w.q.col);
        if (m.cached || m.docs.size) this.emit(wid, true);          // offline: keep showing the local copy (read-only)
        else w.wc.send("db:err", { id: wid, err: e });
      }
    }
  }
  refetchAll() { for (const wid of this.watches.keys()) this.fetch(wid); }
  unwatch(wid) { this.watches.delete(wid); }
  dropPage(wc) { for (const [wid, w] of this.watches) if (w.wc === wc) this.watches.delete(wid); }

  applyRemote(m) {
    if (!this.mirrors.has(m.col)) return;
    const mir = this.mirrors.get(m.col);
    if (!mir.full && !mir.docs.has(m.id) && ![...this.watches.values()].some(w => w.q.col === m.col && w.q.docId === m.id)) return;
    const cur = mir.docs.get(m.id);
    if (m.op !== "delete" && cur && cur.version >= m.doc.version) return;     // our own write coming back, or older
    if (m.op === "delete" && !cur) return;
    if (this.put(m.col, m.id, m.op === "delete" ? null : m.doc)) this.emitCol(m.col, m.id);
  }

  /* ---------- one-off reads ---------- */
  async getDoc(p) {
    const { col, id } = parseDoc(p);
    try {
      const r = await this.server.get(`/db/${enc(col)}/${encodeURIComponent(id)}`);
      if (this.mirrors.has(col)) this.put(col, id, r.exists ? r.doc : null);
      return { id, exists: r.exists, data: r.exists ? r.doc.data : null, metadata: { fromCache: false } };
    } catch (e) {
      if (e.code !== "unavailable") throw e;
      const m = this.mirror(col), d = m.docs.get(id);
      if (d || m.full) return { id, exists: !!d, data: d ? d.data : null, metadata: { fromCache: true } };
      throw e;
    }
  }
  async getCol(q) {
    const col = checkCol(q.col);
    try {
      const qs = new URLSearchParams();
      if ((q.where || []).length) qs.set("where", JSON.stringify(q.where));
      if ((q.orderBy || []).length) qs.set("orderBy", JSON.stringify(q.orderBy));
      if (q.limit) qs.set("limit", String(q.limit));
      const r = await this.server.get(`/db/${enc(col)}?${qs}`);
      return { docs: r.docs.map(d => ({ id: d.id, data: d.doc.data })), metadata: { fromCache: false } };
    } catch (e) {
      if (e.code !== "unavailable") throw e;
      const m = this.mirror(col); if (!m.full) throw e;
      return { docs: evaluate([...m.docs.entries()], q).map(([id, d]) => ({ id, data: d.data })), metadata: { fromCache: true } };
    }
  }

  /* ---------- writes (online only; the app keeps its own local draft and retries) ---------- */
  async set(p, data) {
    const { col, id } = parseDoc(p), m = this.mirror(col), cur = m.docs.get(id);
    let base = cur ? cur.version : m.full ? 0 : -1;
    for (let t = 0; t < 4; t++) {
      try {
        const r = await this.server.put(`/db/${enc(col)}/${encodeURIComponent(id)}`, { data, baseVersion: base });
        this.put(col, id, r.doc); this.emitCol(col, id); return;
      } catch (e) {
        if (e.code !== "conflict") throw e;
        const theirs = e.current || null;
        if (theirs && tsOf(theirs) > tsOf({ data })) { this.put(col, id, theirs); this.emitCol(col, id); return; }   // a colleague's newer copy wins
        base = theirs ? theirs.version : 0;                                                                         // ours is newer: write over it
      }
    }
    throw { code: "upstream_error", message: "The document keeps changing – try again." };
  }
  async update(p, partial) {
    const { col, id } = parseDoc(p), m = this.mirror(col), cur = m.docs.get(id);
    let base = cur ? cur.version : -1;
    for (let t = 0; t < 4; t++) {
      try { const r = await this.server.patch(`/db/${enc(col)}/${encodeURIComponent(id)}`, { data: partial, baseVersion: base }); this.put(col, id, r.doc); this.emitCol(col, id); return; }
      catch (e) { if (e.code !== "conflict") throw e; if (!e.current) throw { code: "not_found", message: "No document to update: " + p }; base = e.current.version; }
    }
    throw { code: "upstream_error", message: "The document keeps changing – try again." };
  }
  async remove(p) {
    const { col, id } = parseDoc(p);
    await this.server.del(`/db/${enc(col)}/${encodeURIComponent(id)}`);
    this.put(col, id, null); this.emitCol(col, id);
  }
  async add(colPath, data) {
    const col = checkCol(colPath);
    const r = await this.server.post(`/db/${enc(col)}`, { data });
    this.put(col, r.id, r.doc); this.emitCol(col, r.id);
    return { id: r.id };
  }
  async acquire(p, o) {
    parseDoc(p);
    return this.server.post("/lease", { path: p, holder: String(o && o.holder || ""), ttlMs: +(o && o.ttlMs) || 5000 });
  }
}

module.exports = { Db, evaluate };

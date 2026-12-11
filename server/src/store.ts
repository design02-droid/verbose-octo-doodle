// Storage: one row per document (JSON) with updated, updatedBy and a version number for optimistic locking.
// SQLite (built into Node 22.13+, no native module) by default; Postgres when database.type = "postgres".
import type { Config } from "./config.js";

export interface Doc { data: any; version: number; updated: string; updatedBy: string; updatedByName?: string }
export type PutResult = { ok: true; doc: Doc; prev: Doc | null } | { ok: false; current: Doc | null };
export interface Who { id: string; name: string }
export interface EventRow { id?: number; at: string; type: string; actorId: string; actorName: string; projectNo: number | null; projectName: string; text: string; quiet?: boolean }
export interface UserRow { id: string; name: string; email: string; isMaster: boolean; firstSeen: string; lastSeen: string }
export interface MasterRow { file: string; version: number; sha256: string; size: number; updated: string; updatedBy: string; updatedByName: string }

export interface Store {
  getDoc(col: string, id: string): Promise<Doc | null>;
  listDocs(col: string): Promise<{ id: string; doc: Doc }[]>;
  // baseVersion: n = must be version n; 0 = must not exist; -1 = unknown (conflict if it exists)
  putDoc(col: string, id: string, data: any, baseVersion: number, who: Who, merge?: boolean): Promise<PutResult>;
  deleteDoc(col: string, id: string): Promise<Doc | null>;
  upsertUser(u: { id: string; name: string; email: string; isMaster: boolean }, seen: string): Promise<void>;
  touchUser(id: string, seen: string): Promise<void>;
  users(): Promise<UserRow[]>;
  addEvent(e: EventRow): Promise<number>;
  events(f: { user?: string; project?: string; from?: string; to?: string; before?: string; limit: number }): Promise<EventRow[]>;
  purgeEvents(beforeIso: string): Promise<number>;
  addUsage(u: { at: string; userId: string; model: string; input: number; output: number; cacheWrite: number; cacheRead: number; cost: number }): Promise<void>;
  usageSince(sinceIso: string): Promise<{ userId: string; calls: number; input: number; output: number; cost: number }[]>;
  countEvents(type: string): Promise<{ actorId: string; n: number }[]>;
  masterList(): Promise<MasterRow[]>;
  masterGet(file: string): Promise<(MasterRow & { content: Buffer }) | null>;
  masterPut(file: string, content: Buffer, sha256: string, who: Who): Promise<MasterRow>;
}

const now = () => new Date().toISOString();
const merged = (prev: any, data: any) => ({ ...(prev || {}), ...data });

/* ---------------- SQLite ---------------- */
export async function sqliteStore(file: string): Promise<Store> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL, updated_by TEXT, updated_by_name TEXT, PRIMARY KEY (col, id));
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT, is_master INTEGER, first_seen TEXT, last_seen TEXT);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, type TEXT, actor_id TEXT, actor_name TEXT, project_no INTEGER, project_name TEXT, text TEXT, quiet INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS events_at ON events(at);
    CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, user_id TEXT, model TEXT, input INTEGER, output INTEGER, cache_write INTEGER, cache_read INTEGER, cost REAL);
    CREATE INDEX IF NOT EXISTS usage_at ON usage(at);
    CREATE TABLE IF NOT EXISTS master_files (file TEXT, version INTEGER, sha256 TEXT, size INTEGER, updated TEXT, updated_by TEXT, updated_by_name TEXT, content BLOB, PRIMARY KEY (file, version));`);
  const rowDoc = (r: any): Doc => ({ data: JSON.parse(r.data), version: r.version, updated: r.updated, updatedBy: r.updated_by, updatedByName: r.updated_by_name });
  const q = (sql: string) => db.prepare(sql);
  const sGet = q("SELECT * FROM docs WHERE col=? AND id=?"), sList = q("SELECT * FROM docs WHERE col=?");
  const sPut = q("INSERT INTO docs (col,id,data,version,updated,updated_by,updated_by_name) VALUES (?,?,?,?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, version=excluded.version, updated=excluded.updated, updated_by=excluded.updated_by, updated_by_name=excluded.updated_by_name");
  const sDel = q("DELETE FROM docs WHERE col=? AND id=?");
  const ev = (r: any): EventRow => ({ id: r.id, at: r.at, type: r.type, actorId: r.actor_id, actorName: r.actor_name, projectNo: r.project_no, projectName: r.project_name || "", text: r.text, quiet: !!r.quiet });
  const mrow = (r: any): MasterRow => ({ file: r.file, version: r.version, sha256: r.sha256, size: r.size, updated: r.updated, updatedBy: r.updated_by, updatedByName: r.updated_by_name });
  return {
    async getDoc(col, id) { const r = sGet.get(col, id); return r ? rowDoc(r) : null; },
    async listDocs(col) { return sList.all(col).map((r: any) => ({ id: r.id, doc: rowDoc(r) })); },
    async putDoc(col, id, data, base, who, merge) {
      // node:sqlite is synchronous: check and write cannot interleave with another request
      const r = sGet.get(col, id), prev = r ? rowDoc(r) : null;
      if (base !== undefined && base !== null && (base === -1 ? !!prev : base === 0 ? !!prev : !prev || prev.version !== base)) return { ok: false, current: prev };
      const doc: Doc = { data: merge ? merged(prev?.data, data) : data, version: (prev?.version || 0) + 1, updated: now(), updatedBy: who.id, updatedByName: who.name };
      sPut.run(col, id, JSON.stringify(doc.data), doc.version, doc.updated, who.id, who.name);
      return { ok: true, doc, prev };
    },
    async deleteDoc(col, id) { const r = sGet.get(col, id); sDel.run(col, id); return r ? rowDoc(r) : null; },
    async upsertUser(u, seen) { q("INSERT INTO users (id,name,email,is_master,first_seen,last_seen) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, email=excluded.email, is_master=excluded.is_master, last_seen=excluded.last_seen").run(u.id, u.name, u.email, u.isMaster ? 1 : 0, seen, seen); },
    async touchUser(id, seen) { q("UPDATE users SET last_seen=? WHERE id=?").run(seen, id); },
    async users() { return q("SELECT * FROM users ORDER BY name").all().map((r: any) => ({ id: r.id, name: r.name, email: r.email, isMaster: !!r.is_master, firstSeen: r.first_seen, lastSeen: r.last_seen })); },
    async addEvent(e) { const r = q("INSERT INTO events (at,type,actor_id,actor_name,project_no,project_name,text,quiet) VALUES (?,?,?,?,?,?,?,?)").run(e.at, e.type, e.actorId, e.actorName, e.projectNo ?? null, e.projectName || "", e.text, e.quiet ? 1 : 0); return Number(r.lastInsertRowid); },
    async events(f) {
      const w: string[] = [], a: any[] = [];
      if (f.user) { w.push("actor_id=?"); a.push(f.user); }
      if (f.project) { w.push("(CAST(project_no AS TEXT)=? OR LOWER(project_name) LIKE ?)"); a.push(f.project.replace(/^#/, ""), "%" + f.project.toLowerCase() + "%"); }
      if (f.from) { w.push("at>=?"); a.push(f.from); }
      if (f.to) { w.push("at<?"); a.push(f.to.length === 10 ? f.to + "T23:59:59.999Z" : f.to); }
      if (f.before) { w.push("at<?"); a.push(f.before); }
      return q(`SELECT * FROM events ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY at DESC, id DESC LIMIT ?`).all(...a, f.limit).map(ev);
    },
    async purgeEvents(before) { return Number(q("DELETE FROM events WHERE at<?").run(before).changes); },
    async addUsage(u) { q("INSERT INTO usage (at,user_id,model,input,output,cache_write,cache_read,cost) VALUES (?,?,?,?,?,?,?,?)").run(u.at, u.userId, u.model, u.input, u.output, u.cacheWrite, u.cacheRead, u.cost); },
    async usageSince(since) { return q("SELECT user_id, COUNT(*) calls, SUM(input+cache_write+cache_read) input, SUM(output) output, SUM(cost) cost FROM usage WHERE at>=? GROUP BY user_id").all(since).map((r: any) => ({ userId: r.user_id, calls: r.calls, input: r.input || 0, output: r.output || 0, cost: r.cost || 0 })); },
    async countEvents(type) { return q("SELECT actor_id, COUNT(*) n FROM events WHERE type=? GROUP BY actor_id").all(type).map((r: any) => ({ actorId: r.actor_id, n: r.n })); },
    async masterList() { return q("SELECT m.* FROM master_files m JOIN (SELECT file, MAX(version) v FROM master_files GROUP BY file) x ON m.file=x.file AND m.version=x.v ORDER BY m.file").all().map(mrow); },
    async masterGet(file) { const r: any = q("SELECT * FROM master_files WHERE file=? ORDER BY version DESC LIMIT 1").get(file); return r ? { ...mrow(r), content: Buffer.from(r.content) } : null; },
    async masterPut(file, content, sha, who) {
      const v = Number((q("SELECT MAX(version) v FROM master_files WHERE file=?").get(file) as any)?.v || 0) + 1, at = now();
      q("INSERT INTO master_files (file,version,sha256,size,updated,updated_by,updated_by_name,content) VALUES (?,?,?,?,?,?,?,?)").run(file, v, sha, content.length, at, who.id, who.name, content);
      return { file, version: v, sha256: sha, size: content.length, updated: at, updatedBy: who.id, updatedByName: who.name };
    }
  };
}

/* ---------------- Postgres (optional) ---------------- */
export async function pgStore(url: string): Promise<Store> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  await pool.query(`CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL, updated_by TEXT, updated_by_name TEXT, PRIMARY KEY (col, id));
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT, is_master BOOLEAN, first_seen TEXT, last_seen TEXT);
    CREATE TABLE IF NOT EXISTS events (id BIGSERIAL PRIMARY KEY, at TEXT, type TEXT, actor_id TEXT, actor_name TEXT, project_no INTEGER, project_name TEXT, text TEXT, quiet BOOLEAN DEFAULT false);
    CREATE INDEX IF NOT EXISTS events_at ON events(at);
    CREATE TABLE IF NOT EXISTS usage (id BIGSERIAL PRIMARY KEY, at TEXT, user_id TEXT, model TEXT, input INTEGER, output INTEGER, cache_write INTEGER, cache_read INTEGER, cost DOUBLE PRECISION);
    CREATE INDEX IF NOT EXISTS usage_at ON usage(at);
    CREATE TABLE IF NOT EXISTS master_files (file TEXT, version INTEGER, sha256 TEXT, size INTEGER, updated TEXT, updated_by TEXT, updated_by_name TEXT, content BYTEA, PRIMARY KEY (file, version));`);
  const rowDoc = (r: any): Doc => ({ data: r.data, version: r.version, updated: r.updated, updatedBy: r.updated_by, updatedByName: r.updated_by_name });
  const ev = (r: any): EventRow => ({ id: Number(r.id), at: r.at, type: r.type, actorId: r.actor_id, actorName: r.actor_name, projectNo: r.project_no, projectName: r.project_name || "", text: r.text, quiet: !!r.quiet });
  const mrow = (r: any): MasterRow => ({ file: r.file, version: r.version, sha256: r.sha256, size: r.size, updated: r.updated, updatedBy: r.updated_by, updatedByName: r.updated_by_name });
  const one = async (sql: string, a: any[] = []) => (await pool.query(sql, a)).rows[0];
  const all = async (sql: string, a: any[] = []) => (await pool.query(sql, a)).rows;
  return {
    async getDoc(col, id) { const r = await one("SELECT * FROM docs WHERE col=$1 AND id=$2", [col, id]); return r ? rowDoc(r) : null; },
    async listDocs(col) { return (await all("SELECT * FROM docs WHERE col=$1", [col])).map(r => ({ id: r.id, doc: rowDoc(r) })); },
    async putDoc(col, id, data, base, who, merge) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const r = (await c.query("SELECT * FROM docs WHERE col=$1 AND id=$2 FOR UPDATE", [col, id])).rows[0], prev = r ? rowDoc(r) : null;
        if (base !== undefined && base !== null && (base <= 0 ? !!prev : !prev || prev.version !== base)) { await c.query("ROLLBACK"); return { ok: false, current: prev }; }
        const doc: Doc = { data: merge ? merged(prev?.data, data) : data, version: (prev?.version || 0) + 1, updated: now(), updatedBy: who.id, updatedByName: who.name };
        await c.query("INSERT INTO docs (col,id,data,version,updated,updated_by,updated_by_name) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (col,id) DO UPDATE SET data=EXCLUDED.data, version=EXCLUDED.version, updated=EXCLUDED.updated, updated_by=EXCLUDED.updated_by, updated_by_name=EXCLUDED.updated_by_name",
          [col, id, JSON.stringify(doc.data), doc.version, doc.updated, who.id, who.name]);
        await c.query("COMMIT"); return { ok: true, doc, prev };
      } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
    },
    async deleteDoc(col, id) { const r = await one("DELETE FROM docs WHERE col=$1 AND id=$2 RETURNING *", [col, id]); return r ? rowDoc(r) : null; },
    async upsertUser(u, seen) { await pool.query("INSERT INTO users (id,name,email,is_master,first_seen,last_seen) VALUES ($1,$2,$3,$4,$5,$5) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, email=EXCLUDED.email, is_master=EXCLUDED.is_master, last_seen=EXCLUDED.last_seen", [u.id, u.name, u.email, u.isMaster, seen]); },
    async touchUser(id, seen) { await pool.query("UPDATE users SET last_seen=$1 WHERE id=$2", [seen, id]); },
    async users() { return (await all("SELECT * FROM users ORDER BY name")).map(r => ({ id: r.id, name: r.name, email: r.email, isMaster: !!r.is_master, firstSeen: r.first_seen, lastSeen: r.last_seen })); },
    async addEvent(e) { const r = await one("INSERT INTO events (at,type,actor_id,actor_name,project_no,project_name,text,quiet) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [e.at, e.type, e.actorId, e.actorName, e.projectNo ?? null, e.projectName || "", e.text, !!e.quiet]); return Number(r.id); },
    async events(f) {
      const w: string[] = [], a: any[] = []; const p = (v: any) => { a.push(v); return "$" + a.length; };
      if (f.user) w.push("actor_id=" + p(f.user));
      if (f.project) w.push(`(CAST(project_no AS TEXT)=${p(f.project.replace(/^#/, ""))} OR LOWER(project_name) LIKE ${p("%" + f.project.toLowerCase() + "%")})`);
      if (f.from) w.push("at>=" + p(f.from));
      if (f.to) w.push("at<" + p(f.to.length === 10 ? f.to + "T23:59:59.999Z" : f.to));
      if (f.before) w.push("at<" + p(f.before));
      return (await all(`SELECT * FROM events ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY at DESC, id DESC LIMIT ${p(f.limit)}`, a)).map(ev);
    },
    async purgeEvents(before) { return (await pool.query("DELETE FROM events WHERE at<$1", [before])).rowCount || 0; },
    async addUsage(u) { await pool.query("INSERT INTO usage (at,user_id,model,input,output,cache_write,cache_read,cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [u.at, u.userId, u.model, u.input, u.output, u.cacheWrite, u.cacheRead, u.cost]); },
    async usageSince(since) { return (await all("SELECT user_id, COUNT(*) calls, SUM(input+cache_write+cache_read) input, SUM(output) output, SUM(cost) cost FROM usage WHERE at>=$1 GROUP BY user_id", [since])).map(r => ({ userId: r.user_id, calls: Number(r.calls), input: Number(r.input || 0), output: Number(r.output || 0), cost: Number(r.cost || 0) })); },
    async countEvents(type) { return (await all("SELECT actor_id, COUNT(*) n FROM events WHERE type=$1 GROUP BY actor_id", [type])).map(r => ({ actorId: r.actor_id, n: Number(r.n) })); },
    async masterList() { return (await all("SELECT DISTINCT ON (file) file,version,sha256,size,updated,updated_by,updated_by_name FROM master_files ORDER BY file, version DESC")).map(mrow); },
    async masterGet(file) { const r = await one("SELECT * FROM master_files WHERE file=$1 ORDER BY version DESC LIMIT 1", [file]); return r ? { ...mrow(r), content: r.content } : null; },
    async masterPut(file, content, sha, who) {
      const v = Number((await one("SELECT MAX(version) v FROM master_files WHERE file=$1", [file]))?.v || 0) + 1, at = now();
      await pool.query("INSERT INTO master_files (file,version,sha256,size,updated,updated_by,updated_by_name,content) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [file, v, sha, content.length, at, who.id, who.name, content]);
      return { file, version: v, sha256: sha, size: content.length, updated: at, updatedBy: who.id, updatedByName: who.name };
    }
  };
}

export async function openStore(cfg: Config): Promise<Store> {
  return cfg.database.type === "postgres" ? pgStore(cfg.database.url) : sqliteStore(cfg.database.file);
}

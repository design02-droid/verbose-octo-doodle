// Hansagreen BOQ Analyzer – company server.
// 1 shared data (db API)  2 master data  3 live presence  4 activity feed  5 AI proxy  + installer and update hosting.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { loadConfig, ROOT } from "./config.js";
import { makeVerifier, type User } from "./auth.js";
import { openStore, type Doc } from "./store.js";
import { Hub, ownerOf } from "./live.js";
import { Events } from "./events.js";
import { makeAi, AiError, monthStart } from "./ai.js";

const MASTER_FILES = ["data.json", "quotes.json", "gallery.json", "webspec.json"];
const cfg = loadConfig();
const store = await openStore(cfg);
const verify = makeVerifier(cfg);
const hub = new Hub(store, verify); await hub.init();
const events = new Events(cfg, store, e => hub.event(e));
const ai = makeAi(cfg, store);
hub.onSignIn = u => { events.record(u, { type: "signin", text: "signed in" }).catch(() => {}); };
hub.onSignOut = u => { events.record(u, { type: "signout", text: "signed out" }).catch(() => {}); };
if (cfg.devAuthSecret) console.warn("WARNING: devAuthSecret is set – locally signed TEST tokens are accepted. Remove it for production.");

const https = cfg.tls && (cfg.tls.pfxFile || cfg.tls.certFile) ? (cfg.tls.pfxFile
  ? { pfx: fs.readFileSync(path.resolve(ROOT, cfg.tls.pfxFile)), passphrase: cfg.tls.passphrase }
  : { cert: fs.readFileSync(path.resolve(ROOT, cfg.tls.certFile!)), key: fs.readFileSync(path.resolve(ROOT, cfg.tls.keyFile!)) }) : null;
const app = Fastify({ logger: { level: "info" }, bodyLimit: 64 * 1024 * 1024, ...(https ? { https } : {}) } as any) as unknown as FastifyInstance;
const err = (status: number, code: string, message: string, extra: any = {}) => Object.assign(new Error(message), { statusCode: status, code, extra });
app.setErrorHandler((e: any, req, reply) => {
  const status = e.statusCode || e.status || 500;
  if (status >= 500) req.log.error(e);
  reply.code(status).send({ code: e.code && !String(e.code).startsWith("FST_") ? e.code : status === 413 ? "invalid_argument" : "upstream_error", message: e.message, ...(e.extra || {}) });
});

/* ---------------- public: health, download page, installer, updates ---------------- */
app.get("/health", async () => ({ ok: true, time: new Date().toISOString() }));
app.get("/", async (req, reply) => reply.type("text/html").send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Hansagreen BOQ Analyzer</title></head>
<body style="font:16px system-ui;max-width:640px;margin:60px auto;color:#272554"><h1>Hansagreen BOQ Analyzer</h1>
<p>Install the desktop app once. It updates itself from this server.</p>
<p><a href="/download" style="display:inline-block;background:#2B2868;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Download for Windows</a></p>
<p style="color:#666">Sign in with your company Microsoft account when the app opens.</p></body></html>`));
function sendFile(reply: FastifyReply, file: string, type: string, name?: string) {
  if (!file.startsWith(cfg.updatesDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return reply.code(404).send({ code: "not_found", message: "Not published yet" });
  reply.header("Content-Length", fs.statSync(file).size).type(type);
  if (name) reply.header("Content-Disposition", `attachment; filename="${name}"`);
  return reply.send(fs.createReadStream(file));
}
/* the installer named in latest.yml (electron-builder output, e.g. Hansagreen-BOQ-Analyzer-Setup-1.2.0.exe), handed out as "Hansagreen BOQ Analyzer Setup.exe" */
function currentInstaller() {
  try { const y = fs.readFileSync(path.join(cfg.updatesDir, "latest.yml"), "utf8"); const m = y.match(/^path:\s*['"]?(.+?)['"]?\s*$/m);
    if (m) { const f = path.normalize(path.join(cfg.updatesDir, m[1])); if (fs.existsSync(f)) return f; } } catch {}
  return path.join(cfg.updatesDir, cfg.installerName);
}
app.get("/download", async (req, reply) => sendFile(reply, currentInstaller(), "application/octet-stream", cfg.installerName));
app.get("/updates/*", async (req: any, reply) => {
  const f = path.normalize(path.join(cfg.updatesDir, decodeURIComponent(req.params["*"])));
  return sendFile(reply, f, /\.ya?ml$/.test(f) ? "text/yaml" : "application/octet-stream");
});

/* ---------------- everything else needs a verified Microsoft sign-in ---------------- */
declare module "fastify" { interface FastifyRequest { user: User } }
const isPublic = (url: string) => { const p = url.split("?")[0]; return p === "/" || p === "/health" || p === "/download" || p.startsWith("/updates/"); };
app.addHook("onRequest", async (req) => {
  if (isPublic(req.url)) return;
  try { req.user = await verify(req.headers.authorization); }
  catch (e: any) { throw err(e.status || 401, e.code || "session_expired", e.message); }
});
const requireMaster = (req: FastifyRequest) => { if (!req.user.isMaster) throw err(403, "permission_denied", "Only the master account can change this."); };

app.get("/me", async (req) => {
  await store.upsertUser(req.user, new Date().toISOString());
  const { id, name, email, isMaster } = req.user; return { id, name, email, isMaster };
});
app.post("/users/profiles", async (req: any) => {
  const ids = new Set<string>((req.body?.ids || []).map(String)); const out: Record<string, { name: string }> = {};
  for (const u of await store.users()) if (ids.has(u.id)) out[u.id] = { name: u.name };
  return out;
});
app.post("/presence/signout", async (req) => { await events.record(req.user, { type: "signout", text: "signed out" }); hub.signOutNow(req.user); return { ok: true }; });

/* ---------------- 1. shared data ---------------- */
function parsePath(raw: string) {
  const s = raw.split("/").filter(Boolean).map(decodeURIComponent);
  if (!s.length || s.some(x => !x || x.length > 300 || x === "." || x === "..")) throw err(400, "invalid_argument", "Bad path");
  return s.length % 2 ? { col: s.join("/"), id: null as string | null } : { col: s.slice(0, -1).join("/"), id: s[s.length - 1] };
}
function canRead(u: User, col: string) { const o = ownerOf(col); if (o && o !== u.id) throw err(403, "permission_denied", "This belongs to another person."); }
async function canWrite(u: User, col: string, id: string | null, op: "put" | "delete") {
  canRead(u, col);
  const top = col.split("/")[0];
  if (!cfg.masterCollections.includes(top) || u.isMaster) return;
  if (top === "rules" && cfg.teamCanAddRules && op === "put" && id && !(await store.getDoc(col, id))) return;   // colleagues may add new rules
  throw err(403, "permission_denied", "Only the master account can change this.");
}
const getField = (o: any, f: string) => f.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
function query(list: { id: string; doc: Doc }[], where: any[], orderBy: any[], limit: number) {
  for (const [f, op, v] of where) list = list.filter(({ doc }) => { const x = getField(doc.data, f);
    switch (op) { case "==": return x === v; case "!=": return x !== v; case "<": return x < v; case "<=": return x <= v; case ">": return x > v; case ">=": return x >= v;
      case "in": return Array.isArray(v) && v.includes(x); case "not-in": return Array.isArray(v) && !v.includes(x); case "array-contains": return Array.isArray(x) && x.includes(v);
      case "array-contains-any": return Array.isArray(x) && Array.isArray(v) && v.some((y: any) => x.includes(y)); default: throw err(400, "invalid_argument", "Unknown operator " + op); } });
  if (orderBy.length) list = [...list].sort((a, b) => { for (const [f, d] of orderBy) { const x = getField(a.doc.data, f), y = getField(b.doc.data, f); if (x === y) continue; const c = x == null ? -1 : y == null ? 1 : x < y ? -1 : 1; return d === "desc" ? -c : c; } return 0; });
  return limit ? list.slice(0, limit) : list;
}
const tooBig = (data: any) => Buffer.byteLength(JSON.stringify(data ?? null)) > cfg.maxDocBytes;

app.get("/db/*", async (req: any) => {
  const { col, id } = parsePath(req.params["*"]); canRead(req.user, col);
  if (id) { const d = await store.getDoc(col, id); return { exists: !!d, doc: d }; }
  const q = req.query || {}; const parse = (s: any) => { try { return s ? JSON.parse(s) : []; } catch { throw err(400, "invalid_argument", "Bad query"); } };
  return { docs: query(await store.listDocs(col), parse(q.where), parse(q.orderBy), Math.max(0, Math.min(10000, +q.limit || 0))) };
});
async function write(req: any, merge: boolean) {
  const { col, id } = parsePath(req.params["*"]); if (!id) throw err(400, "invalid_argument", "Write needs a document path");
  await canWrite(req.user, col, id, "put");
  const data = req.body?.data; if (data == null || typeof data !== "object" || Array.isArray(data)) throw err(400, "invalid_argument", "Document data must be an object");
  if (tooBig(data)) throw err(413, "invalid_argument", `Document is larger than ${Math.round(cfg.maxDocBytes / 1048576)} MB`);
  const base = req.body?.baseVersion == null ? -1 : +req.body.baseVersion;
  const r = await store.putDoc(col, id, data, merge && base === -1 ? (await store.getDoc(col, id))?.version ?? 0 : base, req.user, merge);
  if (!r.ok) throw err(409, "conflict", "The document was changed by someone else", { current: r.current });
  hub.docChanged(col, id, "put", r.doc);
  events.afterWrite(req.user, col, id, r.prev, r.doc);
  return { doc: r.doc };
}
app.put("/db/*", async (req) => write(req, false));
app.patch("/db/*", async (req) => write(req, true));
app.post("/db/*", async (req: any) => {
  const { col, id } = parsePath(req.params["*"]); if (id) throw err(400, "invalid_argument", "Use PUT for a document");
  const newId = crypto.randomBytes(10).toString("base64url");
  req.params["*"] = col + "/" + newId; req.body = { data: req.body?.data, baseVersion: 0 };
  const r = await write(req, false); return { id: newId, doc: r.doc };
});
app.delete("/db/*", async (req: any) => {
  const { col, id } = parsePath(req.params["*"]); if (!id) throw err(400, "invalid_argument", "Delete needs a document path");
  await canWrite(req.user, col, id, "delete");
  const prev = await store.deleteDoc(col, id);
  if (prev) { hub.docChanged(col, id, "delete", null); events.afterWrite(req.user, col, id, prev, null); }
  return { ok: true };
});
// short leases (the app's project-number counter uses one so two colleagues never get the same number)
const leases = new Map<string, { holder: string; until: number }>();
app.post("/lease", async (req: any) => {
  const p = String(req.body?.path || ""), holder = String(req.body?.holder || req.user.id), ttl = Math.min(60000, Math.max(500, +req.body?.ttlMs || 5000));
  const { col } = parsePath(p); canRead(req.user, col);
  const cur = leases.get(p), n = Date.now();
  if (cur && cur.until > n && cur.holder !== holder) return { acquired: false, holder: cur.holder, until: new Date(cur.until).toISOString() };
  leases.set(p, { holder, until: n + ttl }); return { acquired: true, until: new Date(n + ttl).toISOString() };
});

/* ---------------- 2. master data ---------------- */
for (const f of MASTER_FILES) {      // first start: take the catalogue etc. from the seed folder
  if (await store.masterGet(f)) continue;
  for (const dir of [path.join(ROOT, "seed"), path.join(ROOT, "..", "desktop", "web")]) {
    const p = path.join(dir, f); if (!fs.existsSync(p)) continue;
    const buf = fs.readFileSync(p); await store.masterPut(f, buf, crypto.createHash("sha256").update(buf).digest("hex"), { id: "seed", name: "Initial copy" });
    console.log("seeded", f, "from", dir); break;
  }
}
app.get("/master", async () => ({ files: await store.masterList() }));
app.get("/master/:file", async (req: any, reply) => {
  const m = MASTER_FILES.includes(req.params.file) ? await store.masterGet(req.params.file) : null; if (!m) throw err(404, "not_found", "No such file");
  reply.header("x-version", m.version).header("x-sha256", m.sha256).type("application/json"); return reply.send(m.content);
});
app.put("/master/:file", async (req: any) => {
  requireMaster(req);
  const file = req.params.file; if (!MASTER_FILES.includes(file)) throw err(400, "invalid_argument", "Unknown master file");
  const text = String(req.body?.content || ""); let parsed: any;
  try { parsed = JSON.parse(text); } catch { throw err(400, "invalid_argument", file + " is not valid JSON"); }
  if (file === "data.json" && !(parsed && Array.isArray(parsed.catalogue) && parsed.catalogue.length)) throw err(400, "invalid_argument", "data.json must contain the catalogue");
  const buf = Buffer.from(text, "utf8"), sha = crypto.createHash("sha256").update(buf).digest("hex");
  const cur = await store.masterGet(file); if (cur && cur.sha256 === sha) return cur;
  const row = await store.masterPut(file, buf, sha, req.user);
  hub.master({ file, version: row.version, sha256: sha, byName: req.user.name });
  await events.record(req.user, { type: "master_changed", text: `published a new ${file} (v${row.version})` });
  return row;
});

/* ---------------- 3/4. presence + activity feed ---------------- */
app.get("/presence", async () => ({ users: hub.presence() }));
app.get("/events", async (req: any) => {
  const q = req.query || {};
  return { events: await store.events({ user: q.user || "", project: q.project || "", from: q.from || "", to: q.to || "", before: q.before || "", limit: Math.max(1, Math.min(500, +q.limit || 100)) }) };
});
app.post("/events", async (req: any) => events.fromClient(req.user, req.body));

/* ---------------- 5. AI proxy ---------------- */
app.post("/ai/json", async (req: any, reply) => {
  const ctl = new AbortController();
  reply.raw.on("close", () => { if (!reply.raw.writableFinished) ctl.abort(); });     // the app pressed Stop or closed
  try { return await ai(req.user, req.body || {}, ctl.signal); }
  catch (e: any) { if (e instanceof AiError) throw err(e.status, e.code, e.message); throw e; }
});

/* ---------------- admin (master only) ---------------- */
app.get("/admin/overview", async (req) => {
  requireMaster(req);
  const month = monthStart(), usage = await store.usageSince(month), made = await store.countEvents("project_created");
  const online = new Set(hub.presence().filter(p => p.online).map(p => p.id));
  const users = (await store.users()).map(u => { const a = usage.find(x => x.userId === u.id);
    return { ...u, online: online.has(u.id), ai: { calls: a?.calls || 0, input: a?.input || 0, output: a?.output || 0, cost: a?.cost || 0 }, projects: made.find(x => x.actorId === u.id)?.n || 0 }; });
  return { month: month.slice(0, 7), users, totalCost: usage.reduce((s, r) => s + r.cost, 0), monthlyLimitUsd: cfg.anthropic.monthlyLimitUsd, perUserLimitUsd: cfg.anthropic.perUserMonthlyLimitUsd, master: await store.masterList() };
});

/* ---------------- start ---------------- */
app.server.on("upgrade", (req, socket, head) => {
  if ((req.url || "").split("?")[0] === "/live") hub.upgrade(req, socket, head); else socket.destroy();
});
await app.listen({ port: cfg.port, host: cfg.host });
console.log(`Hansagreen BOQ server on ${https ? "https" : "http"}://${cfg.host}:${cfg.port} (${cfg.database.type})`);

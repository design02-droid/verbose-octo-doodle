// WebSocket hub (/live): presence (who is online, what they do), live document changes, activity events, master-data notices.
import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { Store, Doc, EventRow, UserRow } from "./store.js";
import type { User } from "./auth.js";

interface Conn { user: User; activity: any; subs: Set<string>; last: number; lineSince: number; appVersion?: string }
export const ownerOf = (col: string) => { const s = col.split("/"); return s[0] === "data" && s[1] === "users" ? s[2] : null; };

export class Hub {
  wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
  conns = new Map<WebSocket, Conn>();
  users = new Map<string, UserRow>();
  private offTimers = new Map<string, NodeJS.Timeout>();
  private lastOnline = new Map<string, number>();
  private pt: NodeJS.Timeout | null = null;
  onSignIn: (u: User) => void = () => {};
  onSignOut: (u: { id: string; name: string }) => void = () => {};

  constructor(private store: Store, private verify: (h?: string) => Promise<User>) {
    setInterval(() => this.sweep(), 15000).unref();
  }
  async init() { for (const u of await this.store.users()) this.users.set(u.id, u); }

  async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    let user: User;
    try { user = await this.verify(req.headers.authorization); }
    catch { socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n"); socket.destroy(); return; }
    this.wss.handleUpgrade(req, socket, head, ws => this.add(ws, user));
  }

  private async add(ws: WebSocket, user: User) {
    const seen = new Date().toISOString();
    await this.store.upsertUser(user, seen);
    this.users.set(user.id, { ...(this.users.get(user.id) || { firstSeen: seen }), id: user.id, name: user.name, email: user.email, isMaster: user.isMaster, lastSeen: seen } as UserRow);
    const wasOnline = this.isOnline(user.id);
    const c: Conn = { user, activity: {}, subs: new Set(), last: Date.now(), lineSince: 0 };
    this.conns.set(ws, c);
    const t = this.offTimers.get(user.id); if (t) { clearTimeout(t); this.offTimers.delete(user.id); }
    else if (!wasOnline && Date.now() - (this.lastOnline.get(user.id) || 0) > 10 * 60e3) this.onSignIn(user);
    ws.on("message", buf => this.message(ws, c, buf));
    ws.on("close", () => this.remove(ws));
    ws.on("error", () => {});
    this.presenceSoon();
  }
  private async message(ws: WebSocket, c: Conn, buf: any) {
    let m: any; try { m = JSON.parse(String(buf)); } catch { return; }
    c.last = Date.now();
    if (m.type === "hello") { c.appVersion = m.appVersion; (m.subs || []).forEach((s: string) => this.sub(c, s)); this.setActivity(c, m.activity); }
    else if (m.type === "ping" || m.type === "activity") this.setActivity(c, m.activity);
    else if (m.type === "sub") (m.cols || []).forEach((s: string) => this.sub(c, s));
    else if (m.type === "auth") { try { const u = await this.verify("Bearer " + m.token); if (u.id === c.user.id) c.user.exp = u.exp; } catch { ws.close(4401, "sign-in expired"); } }
  }
  private sub(c: Conn, col: string) { const o = ownerOf(String(col)); if (o && o !== c.user.id) return; c.subs.add(String(col)); }
  private setActivity(c: Conn, a: any) {
    if (!a || typeof a !== "object") return;
    const clean = { view: String(a.view || "").slice(0, 60), projectNo: a.projectNo ? +a.projectNo || null : null, projectName: String(a.projectName || "").slice(0, 120), action: String(a.action || "").slice(0, 80), line: Number.isInteger(a.line) ? a.line : null };
    if (clean.line !== c.activity.line) c.lineSince = Date.now();
    if (JSON.stringify(clean) !== JSON.stringify(c.activity)) { c.activity = clean; this.presenceSoon(); }
    const u = this.users.get(c.user.id); if (u && Date.now() - Date.parse(u.lastSeen) > 60e3) { u.lastSeen = new Date().toISOString(); this.store.touchUser(u.id, u.lastSeen).catch(() => {}); }
  }
  private remove(ws: WebSocket) {
    const c = this.conns.get(ws); if (!c) return; this.conns.delete(ws);
    const id = c.user.id, seen = new Date().toISOString();
    const u = this.users.get(id); if (u) u.lastSeen = seen; this.store.touchUser(id, seen).catch(() => {});
    if (!this.isOnline(id)) {
      this.lastOnline.set(id, Date.now());
      this.offTimers.set(id, setTimeout(() => { this.offTimers.delete(id); if (!this.isOnline(id)) this.onSignOut(c.user); }, 60e3));
    }
    this.presenceSoon();
  }
  signOutNow(user: User) { for (const [ws, c] of this.conns) if (c.user.id === user.id) ws.close(4000, "signed out"); }
  private sweep() {
    const n = Date.now();
    for (const [ws, c] of this.conns) {
      if (n - c.last > 60e3) ws.terminate();                                        // no heartbeat for a minute
      else if (c.user.exp && n > (c.user.exp + 300) * 1000) ws.close(4401, "sign-in expired");
    }
  }
  isOnline(id: string) { for (const c of this.conns.values()) if (c.user.id === id) return true; return false; }

  presence() {
    const byUser = new Map<string, Conn>();
    for (const c of this.conns.values()) { const p = byUser.get(c.user.id); if (!p || c.last > p.last) byUser.set(c.user.id, c); }
    return [...this.users.values()].map(u => { const c = byUser.get(u.id);
      return { id: u.id, name: u.name, email: u.email, isMaster: u.isMaster, online: !!c, lastSeen: u.lastSeen, activity: c ? c.activity : null, since: c ? new Date(c.lineSince).toISOString() : null }; });
  }
  private presenceSoon() { if (this.pt) return; this.pt = setTimeout(() => { this.pt = null; this.sendAll({ type: "presence", users: this.presence() }); }, 250); }
  sendAll(m: any) { const s = JSON.stringify(m); for (const ws of this.conns.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(s); }

  docChanged(col: string, id: string, op: "put" | "delete", doc: Doc | null) {
    const owner = ownerOf(col), s = JSON.stringify({ type: "db", col, id, op, doc });
    for (const [ws, c] of this.conns) if (c.subs.has(col) && (!owner || owner === c.user.id) && ws.readyState === WebSocket.OPEN) ws.send(s);
  }
  event(e: EventRow) { this.sendAll({ type: "event", event: e }); }
  master(m: any) { this.sendAll({ type: "master", ...m }); }
}

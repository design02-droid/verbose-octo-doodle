// REST + WebSocket client for the company server. Runs in the main process only (the token never reaches the page).
const { net } = require("electron");
const tls = require("tls");
const WebSocket = require("ws");
const { EventEmitter } = require("events");

function errFromStatus(status, body) {
  const msg = (body && body.message) || "";
  if (body && body.code) return { code: body.code, message: msg, status, current: body.current };
  if (status === 401) return { code: "session_expired", message: "Please sign in with your Microsoft account again." };
  if (status === 403) return { code: "permission_denied", message: msg || "Only the master account can change this." };
  if (status === 404) return { code: "not_found", message: msg };
  if (status === 409) return { code: "conflict", message: msg, current: body && body.current };
  if (status === 413) return { code: "invalid_argument", message: msg || "Too large." };
  if (status === 429) return { code: "rate_limited", message: msg };
  if (status === 507) return { code: "quota_exceeded", message: msg };
  return { code: "upstream_error", message: msg || "Server error " + status, status };
}

class Server {
  constructor(cfg, auth) { this.cfg = cfg; this.auth = auth; }
  async request(method, p, body, { signal, raw } = {}) {
    const token = await this.auth.token();
    let res;
    try {
      res = await net.fetch(this.cfg.serverUrl + p, {
        method, signal,
        headers: { authorization: "Bearer " + token, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      if (signal && signal.aborted) throw { code: "cancelled" };
      throw { code: "unavailable", message: "The company server cannot be reached." };
    }
    if (raw && res.ok) return res;
    let data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw errFromStatus(res.status, data);
    return data;
  }
  get(p, o) { return this.request("GET", p, undefined, o); }
  put(p, b) { return this.request("PUT", p, b); }
  patch(p, b) { return this.request("PATCH", p, b); }
  post(p, b, o) { return this.request("POST", p, b, o); }
  del(p) { return this.request("DELETE", p); }
}

// One live connection: presence heartbeats out; db changes, presence lists, events and master-data notices in.
class Live extends EventEmitter {
  constructor(cfg, auth) {
    super(); this.cfg = cfg; this.auth = auth; this.ws = null; this.activity = {}; this.subs = new Set(); this.wait = 1000; this.closed = false; this.connected = false;
  }
  async connect() {
    if (this.closed) return;
    let token;
    try { token = await this.auth.token(); } catch (e) { return this.retry(); }
    const url = this.cfg.serverUrl.replace(/^http/, "ws") + "/live";
    let ca; try { ca = [...tls.rootCertificates, ...(tls.getCACertificates ? tls.getCACertificates("system") : [])]; } catch (e) {}   // trust the Windows certificate store too
    const ws = this.ws = new WebSocket(url, { headers: { authorization: "Bearer " + token }, ca, handshakeTimeout: 10000 });
    ws.on("open", () => {
      this.wait = 1000; this.connected = true;
      this.send({ type: "hello", activity: this.activity, subs: [...this.subs], appVersion: require("electron").app.getVersion() });
      this.emit("status", true);
      clearInterval(this.hb); this.hb = setInterval(() => this.send({ type: "ping", activity: this.activity }), 20000);
      clearInterval(this.re); this.re = setInterval(async () => { try { this.send({ type: "auth", token: await this.auth.token() }); } catch (e) {} }, 10 * 60000);
    });
    ws.on("message", buf => { let m; try { m = JSON.parse(buf.toString()); } catch (e) { return; } this.emit("msg", m); });
    ws.on("close", () => { clearInterval(this.hb); clearInterval(this.re); if (this.connected) { this.connected = false; this.emit("status", false); } this.retry(); });
    ws.on("error", () => {});
  }
  retry() { if (this.closed) return; clearTimeout(this.rt); this.rt = setTimeout(() => this.connect(), this.wait); this.wait = Math.min(this.wait * 2, 30000); }
  send(m) { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  setActivity(a) { this.activity = a || {}; this.send({ type: "activity", activity: this.activity }); }
  subscribe(col) { if (this.subs.has(col)) return; this.subs.add(col); this.send({ type: "sub", cols: [col] }); }
  close() { this.closed = true; clearTimeout(this.rt); clearInterval(this.hb); clearInterval(this.re); try { this.ws && this.ws.close(); } catch (e) {} }
}

module.exports = { Server, Live, errFromStatus };

// Step 3 check: the server accepts only valid Entra-style tokens (local key set stands in for Microsoft's).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { generateKeyPair, exportJWK, SignJWT } from "jose";

const TENANT = "11111111-2222-3333-4444-555555555555", CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
let jwksSrv, srv, base, key, otherKey;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgauth-"));
async function token(over = {}, k = key) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { tid: TENANT, oid: "user-1", name: "Fardeen Test", preferred_username: "fardeen@hansagreen.com", scp: "access_as_user", ...over.claims };
  let j = new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: k === key ? "k1" : "k2" }).setIssuer(over.iss || `https://login.microsoftonline.com/${TENANT}/v2.0`).setAudience(over.aud || CLIENT).setIssuedAt(now - 60).setExpirationTime(over.exp || now + 3600);
  return j.sign(k.privateKey);
}
before(async () => {
  key = await generateKeyPair("RS256"); otherKey = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(key.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  jwksSrv = http.createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ keys: [jwk] })); }).listen(0);
  const port = 18000 + Math.floor(Math.random() * 1000);
  fs.writeFileSync(path.join(dir, "cfg.json"), JSON.stringify({ port, host: "127.0.0.1", tenantId: TENANT, clientId: CLIENT, jwksUri: `http://127.0.0.1:${jwksSrv.address().port}/keys`, masterEmails: ["manu@hansagreen.com"], allowedEmailDomains: ["hansagreen.com"], dataDir: dir }));
  srv = spawn(process.execPath, ["build/index.js"], { env: { ...process.env, HG_SERVER_CONFIG: path.join(dir, "cfg.json") }, stdio: "pipe" });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
});
after(() => { srv.kill(); jwksSrv.close(); });
const me = async t => fetch(base + "/me", { headers: t ? { authorization: "Bearer " + t } : {} });

test("health and download page are public", async () => { assert.equal((await fetch(base + "/health")).status, 200); assert.equal((await fetch(base + "/")).status, 200); });
test("no token → 401", async () => assert.equal((await me()).status, 401));
test("garbage token → 401", async () => assert.equal((await me("abc.def.ghi")).status, 401));
test("valid token → user, master decided by email", async () => {
  const r = await me(await token()); assert.equal(r.status, 200); const u = await r.json();
  assert.deepEqual(u, { id: "user-1", name: "Fardeen Test", email: "fardeen@hansagreen.com", isMaster: false });
  const m = await (await me(await token({ claims: { oid: "u2", preferred_username: "Manu@Hansagreen.com", name: "Manu" } }))).json(); assert.equal(m.isMaster, true);
});
test("api://clientId audience accepted", async () => assert.equal((await me(await token({ aud: "api://" + CLIENT }))).status, 200));
test("signed by another key → 401", async () => assert.equal((await me(await token({}, otherKey))).status, 401));
test("other tenant (issuer) → 401", async () => assert.equal((await me(await token({ iss: "https://login.microsoftonline.com/other/v2.0" }))).status, 401));
test("other tenant (tid) → 401", async () => assert.equal((await me(await token({ claims: { tid: "other" } }))).status, 401));
test("wrong audience → 401", async () => assert.equal((await me(await token({ aud: "someone-else" }))).status, 401));
test("missing access_as_user scope → 401", async () => assert.equal((await me(await token({ claims: { scp: "User.Read" } }))).status, 401));
test("expired → 401", async () => assert.equal((await me(await token({ exp: Math.floor(Date.now() / 1000) - 600 }))).status, 401));
test("outside the company domain → 403", async () => assert.equal((await me(await token({ claims: { preferred_username: "x@gmail.com" } }))).status, 403));
test("test tokens refused when devAuthSecret is not set", async () => {
  const b = s => Buffer.from(JSON.stringify(s)).toString("base64url"); const t = b({ alg: "HS256" }) + "." + b({ iss: "hg-dev", oid: "x", exp: 9e9 }) + ".sig";
  assert.equal((await me(t)).status, 401);
});
test("WebSocket without token is refused", async () => {
  const { default: WebSocket } = await import("ws");
  const code = await new Promise(res => { const ws = new WebSocket(base.replace("http", "ws") + "/live"); ws.on("unexpected-response", (q, r) => res(r.statusCode)); ws.on("open", () => res("open")); ws.on("error", () => {}); });
  assert.equal(code, 401);
});

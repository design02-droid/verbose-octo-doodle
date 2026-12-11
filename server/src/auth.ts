// Verifies the Microsoft Entra ID access token on every request and WebSocket connection:
// signature (tenant JWKS), issuer (our tenant), audience (our API), expiry, and the access_as_user scope.
import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Config } from "./config.js";

export interface User { id: string; name: string; email: string; isMaster: boolean; exp: number }
export class AuthError extends Error { status = 401; code = "session_expired"; }

export function makeVerifier(cfg: Config) {
  const jwks = cfg.tenantId ? createRemoteJWKSet(new URL(cfg.jwksUri || `https://login.microsoftonline.com/${cfg.tenantId}/discovery/v2.0/keys`)) : null;
  const issuers = [`https://login.microsoftonline.com/${cfg.tenantId}/v2.0`, `https://sts.windows.net/${cfg.tenantId}/`];
  const audiences = [cfg.clientId, `api://${cfg.clientId}`];

  function toUser(p: JWTPayload & Record<string, any>): User {
    const email = String(p.preferred_username || p.upn || p.email || p.unique_name || "").toLowerCase();
    if (!p.oid) throw new AuthError("Token has no user id");
    if (cfg.allowedEmailDomains.length && !cfg.allowedEmailDomains.some(d => email.endsWith("@" + d))) { const e = new AuthError("This account is not allowed"); e.status = 403; e.code = "permission_denied"; throw e; }
    return { id: String(p.oid), name: String(p.name || email), email, isMaster: cfg.masterEmails.includes(email), exp: Number(p.exp || 0) };
  }

  return async function verify(header: string | undefined): Promise<User> {
    const token = String(header || "").replace(/^Bearer\s+/i, "");
    if (!token) throw new AuthError("Sign-in required");
    if (cfg.devAuthSecret && token.split(".").length === 3 && decodeHeader(token).alg === "HS256") return toUser(verifyDev(token, cfg.devAuthSecret));
    if (!jwks) throw new AuthError("Sign-in is not configured");
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer: issuers, audience: audiences, clockTolerance: 120 });
      if (payload.tid !== cfg.tenantId) throw new AuthError("Wrong tenant");
      const scopes = String((payload as any).scp || "").split(" ");
      if (!scopes.includes(cfg.requiredScope)) throw new AuthError("Token is missing the " + cfg.requiredScope + " scope");
      return toUser(payload as any);
    } catch (e: any) { if (e instanceof AuthError) throw e; throw new AuthError("Invalid or expired sign-in: " + (e.code || e.message)); }
  };
}

function decodeHeader(t: string): any { try { return JSON.parse(Buffer.from(t.split(".")[0], "base64url").toString()); } catch { return {}; } }
// TESTING ONLY – active only when devAuthSecret is set in the server config.
function verifyDev(token: string, secret: string): any {
  const [h, b, s] = token.split(".");
  const want = crypto.createHmac("sha256", secret).update(h + "." + b).digest("base64url");
  if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) throw new AuthError("Bad test token");
  const p = JSON.parse(Buffer.from(b, "base64url").toString());
  if (p.iss !== "hg-dev" || p.exp * 1000 < Date.now()) throw new AuthError("Expired test token");
  return p;
}

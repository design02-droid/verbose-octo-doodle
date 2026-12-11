// Microsoft Entra ID sign-in (MSAL Node, authorization code + PKCE in the system browser).
// Tokens never leave the main process; the MSAL cache is stored encrypted with Electron safeStorage (DPAPI on Windows).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { app, shell, safeStorage } = require("electron");
const { PublicClientApplication, InteractionRequiredAuthError } = require("@azure/msal-node");

const PAGE = (title, text) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font:16px system-ui,sans-serif;background:#f4f6fb;color:#272554;display:grid;place-items:center;height:100vh;margin:0">
<div style="background:#fff;padding:32px 40px;border-radius:16px;box-shadow:0 10px 40px -10px #27255433;text-align:center">
<h2 style="margin:0 0 8px">Hansagreen BOQ Analyzer</h2><p>${text}</p></div></body></html>`;

class Auth {
  constructor(cfg) {
    this.cfg = cfg;
    this.account = null;
    this.dev = !app.isPackaged && process.env.HG_DEV_USER && process.env.HG_DEV_SECRET ? parseDev(process.env.HG_DEV_USER) : null;
    if (this.dev) return;
    this.cacheFile = path.join(app.getPath("userData"), "auth-cache.bin");
    const cacheFile = this.cacheFile;
    const cachePlugin = {
      beforeCacheAccess: async ctx => {
        try { if (safeStorage.isEncryptionAvailable() && fs.existsSync(cacheFile)) ctx.tokenCache.deserialize(safeStorage.decryptString(fs.readFileSync(cacheFile))); } catch (e) { /* unreadable cache: sign in again */ }
      },
      afterCacheAccess: async ctx => {
        // only ever written encrypted; if the OS cannot encrypt, tokens stay in memory for this session
        if (ctx.cacheHasChanged && safeStorage.isEncryptionAvailable()) fs.writeFileSync(cacheFile, safeStorage.encryptString(ctx.tokenCache.serialize()));
      }
    };
    this.pca = new PublicClientApplication({
      auth: { clientId: cfg.clientId, authority: `https://login.microsoftonline.com/${cfg.tenantId}` },
      cache: { cachePlugin }
    });
  }

  // user = { id (Entra object id), name, email }
  user() {
    if (this.dev) return this.dev;
    const a = this.account; if (!a) return null;
    const c = a.idTokenClaims || {};
    return { id: c.oid || a.localAccountId, name: a.name || c.name || a.username, email: String(c.email || c.preferred_username || a.username || "").toLowerCase() };
  }

  async trySilent() {
    if (this.dev) return true;
    const accounts = await this.pca.getTokenCache().getAllAccounts();
    if (!accounts.length) return false;
    try { const r = await this.pca.acquireTokenSilent({ account: accounts[0], scopes: [this.cfg.apiScope] }); this.account = r.account; this.lastToken = r; return true; }
    catch (e) { return false; }
  }

  async signIn() {
    if (this.dev) return true;
    const r = await this.pca.acquireTokenInteractive({
      scopes: [this.cfg.apiScope],
      extraScopesToConsent: ["User.Read"],
      prompt: "select_account",
      openBrowser: async url => { await shell.openExternal(url); },
      successTemplate: PAGE("Signed in", "You are signed in. You can close this tab and go back to the app."),
      errorTemplate: PAGE("Sign-in failed", "Sign-in did not complete. Close this tab and try again in the app.")
    });
    this.account = r.account; this.lastToken = r;
    return true;
  }

  // a valid access token for our server; refreshed silently by MSAL. Throws { code: "session_expired" } when the user must sign in again.
  async token() {
    if (this.dev) return devToken(this.dev, process.env.HG_DEV_SECRET);
    if (!this.account) throw { code: "session_expired", message: "Please sign in with your Microsoft account." };
    const t = this.lastToken;
    if (t && t.expiresOn && t.expiresOn.getTime() - Date.now() > 5 * 60000) return t.accessToken;
    try { const r = await this.pca.acquireTokenSilent({ account: this.account, scopes: [this.cfg.apiScope] }); this.lastToken = r; return r.accessToken; }
    catch (e) {
      if (e instanceof InteractionRequiredAuthError) throw { code: "session_expired", message: "Please sign in with your Microsoft account again." };
      throw { code: "unavailable", message: "Microsoft sign-in cannot be reached." };
    }
  }

  async signOut() {
    if (this.dev) return;
    try { for (const a of await this.pca.getTokenCache().getAllAccounts()) await this.pca.getTokenCache().removeAccount(a); } catch (e) {}
    try { fs.unlinkSync(this.cacheFile); } catch (e) {}
    this.account = null; this.lastToken = null;
  }
}

/* Development only (never in an installed app): HG_DEV_USER="Name <email>" + HG_DEV_SECRET sign a local test token
   that the server accepts only when its own config has the same devAuthSecret. Used for two-window testing. */
function parseDev(s) {
  const m = String(s).match(/^(.*?)\s*<([^>]+)>$/); const name = m ? m[1] : s, email = (m ? m[2] : s).toLowerCase();
  return { id: "dev-" + crypto.createHash("sha256").update(email).digest("hex").slice(0, 24), name, email };
}
function devToken(u, secret) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ iss: "hg-dev", aud: "hg-dev", oid: u.id, name: u.name, preferred_username: u.email, iat: now, exp: now + 3600 });
  return body + "." + crypto.createHmac("sha256", secret).update(body).digest("base64url");
}

module.exports = { Auth };

# Hansagreen BOQ Analyzer – desktop app and company server

The BOQ Analyzer as a Windows app for the whole team:

- one installer;
- sign-in with the company Microsoft account;
- a shared, live project register;
- team presence and notifications;
- AI through the company server.

```
 Staff PC (Windows)                              Company server (Windows service or Docker)
┌──────────────────────────────────┐   HTTPS   ┌────────────────────────────────────────────────┐
│ Hansagreen BOQ Analyzer          │  + Entra  │  /db  shared data (SQLite or PostgreSQL)       │
│  web app (unchanged engine,      │   token   │  /master  catalogue, quote history, gallery…   │
│  matching, quotation, Excel)     │──────────▶│  /live  WebSocket: changes, presence, events   │
│  host services: user · sample ·  │◀──────────│  /events activity feed (90 days)               │──▶ api.anthropic.com
│  downloads · db                  │    live   │  /ai/json AI proxy (key, usage, limits)        │    (key only here)
│  offline copy in %APPDATA%       │           │  /download  /updates  installer + auto-update  │
└──────────────────────────────────┘           └────────────────────────────────────────────────┘
```

## Folders

| Folder | What |
|---|---|
| `desktop/` | Electron app. `main.js` (window, `app://` protocol, sign-in, IPC), `preload.js` (the narrow bridge), `lib/` (MSAL sign-in, server and WebSocket client, live db mirror and offline cache, master-data sync, AI client, updater), `web/` (the web app), `web/desktop/` (host services and team screens), `build/` (icon) |
| `server/` | Node + TypeScript server (Fastify, ws, jose, @anthropic-ai/sdk, node:sqlite / pg). `scripts/` has the Windows service, seed and backup scripts. Also `Dockerfile` and `docker-compose.yml` |
| Docs | SETUP_AZURE.md (IT: app registration), SETUP_SERVER.md (server, HTTPS, firewall, backup), PUBLISH.md (building and publishing versions), TEST_CHECKLIST.md (results) |

## How the web app is kept intact

The app's own files came from the current artifact version, and the first commit of `desktop/web/` is byte-identical to it. The app still calls `window.claude.use("user" | "sample" | "downloads" | "db")`; the desktop app supplies those four services:

| Service | Desktop implementation |
|---|---|
| `user` | `id()` = Entra object id; `me()` = `{name, email}`. `isMaster()` comes from the server, decided by email from `masterEmails` |
| `sample.json(prompt, {images, signal, modelTier})` | Main process → `POST /ai/json` → Anthropic (Sonnet 5.5 default, Opus 5.5 "high", 16 000 tokens, JSON only; code fences stripped). The same error codes as before; abort → `{code:"cancelled"}` |
| `downloads.save({filename, data})` | Windows Save dialog |
| `db` | Firestore-like `doc()/collection()` with `get/set/update/delete/onSnapshot/where/orderBy/limit/add/acquire`, served by the company server. Live over WebSocket; offline it shows the last copy read-only |

Read-only files, untouched: `engine.js` (except `HGisMaster`, see below), `match.js`, `quote.js`, `qt.js`, `rules.js`, `data.json`, `quotes.json`, `gallery.json`, `webspec.json` and `tpl.js`. The other web files changed only as follows:

- **index.html:** local copies of fonts, xlsx, exceljs, jszip and pdf.js; two script tags for the desktop host and team screens.
- **app.js, shell.js, issues.js, plan.js:** the "open in Claude / sign in to Claude" messages now say "sign in with your Microsoft account".
- **engine.js:** `window.HGisMaster()` is kept, but asks the server, which decides master by email from `masterEmails`, not by profile name. The server enforces it on every write.

## Security rules, and how they are met

- **No key, secret or token in the page, the installer or git.**
  - The Anthropic key exists only in the server's environment.
  - Microsoft tokens stay in the main process: encrypted on disk with Windows DPAPI, never handed to page JavaScript.
  - The desktop `config.json` holds only `serverUrl`, `tenantId` and `clientId`.
- **Every request and live connection carries the Entra token.** The server verifies signature (tenant JWKS), tenant, audience, scope and expiry.
- **Only master accounts change the DATABOOK, datasheets, rules and settings**, enforced by the server.
- **The page cannot reach the internet**: content-security policy and local libraries. Sandboxed renderer, context isolation.
- **The company address is sales@hansagreen.com**; the retired address appears nowhere.

## Developing

```bash
cd server && npm ci && npm run build
cp server.config.example.json server.config.json      # fill in, or for local testing add "devAuthSecret": "<random>"
ANTHROPIC_API_KEY=sk-ant-... npm start

cd ../desktop && npm ci
cp config.example.json config.json                      # serverUrl, tenantId, clientId
npm start
```

Local two-window testing without Entra: start the server with `devAuthSecret`, then run the app unpackaged with `HG_DEV_USER="Name <email>"` and `HG_DEV_SECRET=<same>` (plus `HG_USERDATA` and `HG_MULTI=1` for a second window). The installed app ignores these. See `desktop/test/harness.js`.

## Notes for the owner

- **Claude accounts:** a separate program cannot use a Claude.ai account or subscription. The desktop app uses the Anthropic API with the company's API key on the server, billed per use. The Admin page shows the cost per person, and optional monthly limits are in the server config.
- **Team rules:** "Make this a rule for everyone" now works only for master accounts, because rules are master data (`teamCanAddRules: false`). Set it to `true` in `server.config.json` to let colleagues add (never delete) team rules.
- **Wording in quote.js:** its three "inside Claude" messages appear only when the AI or download services are missing, which cannot happen in the desktop app, so the read-only file was left as it is. In-app texts such as "Claude has 3 questions about this BOQ" remain, and are still accurate: the AI is Claude, through the API.

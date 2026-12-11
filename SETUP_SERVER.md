# Company server – setup

The server holds the master copy of everything:

- shared projects, decisions, rules and datasheets;
- the catalogue/DATABOOK and quote history;
- the activity feed;
- AI usage;
- the installer and its updates.

It also forwards AI requests to Anthropic, so the API key never leaves the server.

Two ways to run it:
- **A. Windows service** (recommended for an office server);
- **B. Docker**.

The server needs:

- Windows Server 2019+ / Windows 10+ or Linux;
- Node.js **22.13 or newer** (Node 24 LTS recommended) for option A;
- 2 CPU, 4 GB RAM, 20 GB disk;
- outbound HTTPS to `api.anthropic.com`;
- inbound TCP 8443 from the office network or VPN;
- a DNS name, for example `boq.hansagreen.local`.

---

## A. Windows service

### 1. Install

```bat
:: as administrator
xcopy /E /I <repo>\server C:\HansagreenBOQ\server
cd C:\HansagreenBOQ\server
npm ci
npm run build
npm run seed        & rem only if the repo's desktop\web folder is next to it; otherwise copy server\seed\ along
```

The first start loads the catalogue, quote history, gallery and web spec from `seed\`. After that, master files change only when the master account publishes them from the app's **Admin** page.

### 2. Configure

Copy `server.config.example.json` to `server.config.json` and fill in:

| Key | Value |
|---|---|
| `publicUrl` | `https://boq.hansagreen.local:8443`, the same as `serverUrl` in the app's `config.json` |
| `tenantId`, `clientId` | from SETUP_AZURE.md |
| `allowedEmailDomains` | `["hansagreen.com"]` |
| `masterEmails` | the account(s) that may change the DATABOOK, datasheets, rules and settings, e.g. `["manu@hansagreen.com"]` |
| `teamCanAddRules` | `false` (default): only master accounts add rules. `true`: colleagues may also add (never delete) team rules from their corrections |
| `tls` | the certificate, see step 3 |
| `database` | SQLite by default (`data\boq.sqlite`); for PostgreSQL see the end of this file |
| `anthropic.monthlyLimitUsd` | optional team limit per calendar month (0 = none). When it is reached, the AI answers "busy / limit reached" until the next month |
| `anthropic.perUserMonthlyLimitUsd` | optional limit per person |

The models (Sonnet 5.5 for normal work, Opus 5.5 for the "high" tier), `maxTokens` 16000 and prices per million tokens are preset. Change them only when Anthropic changes them.

### 3. The Anthropic API key: on the server only

Create a key in the Anthropic Console (console.anthropic.com → API keys). Store it as a **machine environment variable**, readable only by administrators and the service:

```bat
setx /M ANTHROPIC_API_KEY "sk-ant-..."
```

Never put the key into `server.config.json` on a shared drive, into git, or into the desktop app. The app never sees it: it sends a Microsoft token to this server, and the server adds the key when it calls Anthropic.

### 4. HTTPS certificate

Staff connect over HTTPS. The app uses the Windows certificate store, so a certificate from the company CA works with no extra steps.

1. Request a certificate for `boq.hansagreen.local` (Subject Alternative Name = DNS name) from your internal CA, or use a public one if the name is public.
2. Export it with its private key as `C:\HansagreenBOQ\certs\boq.pfx`.
3. In `server.config.json`: `"tls": { "pfxFile": "C:/HansagreenBOQ/certs/boq.pfx", "passphrase": "..." }`. PEM files also work: `"certFile"` + `"keyFile"`.
4. Restrict the `certs` folder to Administrators and SYSTEM.

If the CA is internal, make sure staff PCs trust it (normally by Group Policy). Test with `https://boq.hansagreen.local:8443/health` in Edge on a staff PC: it must open without a warning.

### 5. Firewall

```powershell
New-NetFirewallRule -DisplayName "Hansagreen BOQ Server" -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow -Profile Domain
```

Allow outbound HTTPS from the server to `api.anthropic.com` (port 443). If a proxy is required, set `HTTPS_PROXY` as a machine environment variable.

### 6. Start as a service

```bat
cd C:\HansagreenBOQ\server
npm run service:install
```

The service "Hansagreen BOQ Server" starts at boot and restarts after a failure. Its logs are in `C:\HansagreenBOQ\server\daemon\`. To check it, open `https://boq.hansagreen.local:8443/health`; it should answer `{"ok":true,…}`.

To stop or remove it: `services.msc`, or `npm run service:uninstall`.

### 7. Update the server

```bat
net stop "Hansagreen BOQ Server"
:: copy the new server\src and package.json over the old ones (keep server.config.json and data\)
npm ci && npm run build
net start "Hansagreen BOQ Server"
```

---

## B. Docker

```bash
cd server
npm run seed                                  # master data into ./seed (copied into the image)
docker build -t hansagreen-boq-server .
mkdir data && cp server.config.example.json data/server.config.json   # edit it; set "dataDir": "/app/data"
sudo chown -R 1000:1000 data                  # the container runs as an unprivileged user
docker run -d --name boq --restart unless-stopped -p 8443:8443 \
  -v "$PWD/data:/app/data" -e ANTHROPIC_API_KEY="sk-ant-..." hansagreen-boq-server
```

Put the certificate in `data/` and point `tls.pfxFile` at `/app/data/boq.pfx`. Or run the server behind your reverse proxy (IIS ARR, nginx, Traefik) with plain HTTP inside; the proxy must pass WebSocket upgrades on `/live`.

`docker-compose.yml` runs the server with PostgreSQL. Put `ANTHROPIC_API_KEY` and `PG_PASSWORD` in an `.env` file next to it (never in git).

---

## Database backup

Everything is in one database:

- projects, previews, images, decisions, lessons, rules, datasheets;
- the catalogue and other master files (with their version history);
- the activity feed and AI usage.

**SQLite (default)**: online backup, safe while the server runs:

```bat
cd C:\HansagreenBOQ\server
npm run backup                     & rem → data\backups\boq-2026-12-11_0516.sqlite, keeps the newest 30
npm run backup -- D:\Backups\BOQ   & rem or to another disk
```

Schedule it daily with Task Scheduler (action: `cmd /c cd /d C:\HansagreenBOQ\server && npm run backup -- \\nas\backups\boq`), then copy the backup folder off the server.

To restore: stop the service, replace `data\boq.sqlite` with a backup file (delete `boq.sqlite-wal` and `boq.sqlite-shm`), and start the service.

**PostgreSQL**: `pg_dump -Fc -f boq-%DATE%.dump postgres://boq:...@host/boq`; restore with `pg_restore -d boq --clean boq.dump`.

**Projects only**: the app's **Projects → Download backup** writes an HTML backup of the project register. **Restore** adds those projects to any server, including backups made with the old browser version of the app.

## PostgreSQL instead of SQLite

```json
"database": { "type": "postgres", "url": "postgres://boq:PASSWORD@dbhost:5432/boq" }
```

Or set the environment variable `HG_DATABASE_URL`, which keeps the password out of the file. Run `npm install pg` once. The server creates its tables on first start.

## What staff need

- The installer from `https://boq.hansagreen.local:8443/download`, published as described in PUBLISH.md.
- A company Microsoft account.

Nothing else: no API key, no Claude account.

## Health, logs and monitoring

- `GET /health` needs no sign-in, so it can be used by monitoring.
- Logs go to the service's `daemon\*.log` files (JSON lines, one per request).
- The app's **Admin** page (master only) shows each person's status, AI calls, tokens and cost this month, projects made, and the version history of the master files.

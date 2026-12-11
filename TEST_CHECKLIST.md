# Test checklist – two accounts

Run on 11 Dec 2026 in a Linux build container: real app windows (Electron + Playwright under a virtual display) against the real company server.

Two stand-ins were needed:

- **Sign-in:** test tokens, which the server accepts only when its config has `devAuthSecret`. That is never set in production, and the packaged app refuses them.
- **Anthropic API:** a local mock that answers the app's real prompts in the shapes app.js expects. For product choice it always takes the app's own top-ranked DATABOOK candidate, so it never makes up a product.

Accounts:

- **A = Manu Master** (manu@hansagreen.com), listed in `masterEmails`;
- **B = Dinesh Team** (dinesh@hansagreen.com), a team member.

| # | Check (owner's list) | How | Result |
|---|---|---|---|
| 1 | Both sign in; each sees the other online with their activity | `team-check.js` | **PASS**: "2 online" in both team panels; B sees "Manu Master – Project #1 TEST TOWER – reviewing", and "consolidating" during the run |
| 2 | A saves, B sees it and gets a notification | `team-check.js` | **PASS**: B gets the `project_created` event ("Manu Master saved new project #1 TEST TOWER"), the bell shows 1 unread, and a Windows toast titled "New project". A gets no toast for their own save. Clicking B's notification opens Project #1 |
| 3 | Both open the same project and see the editing banner | `team-check.js` | **PASS**: A sees "Dinesh is also editing this project…", B sees "Manu is also editing…", and A gets the toast "Dinesh Team opened Project #1 that you are editing" |
| 3b | A line is locked while someone edits it | `team-check.js` | **PASS**: A focuses line 2's comment, and B's line 2 shows "🔒 Manu is editing this line" with its 6 controls disabled |
| 4 | A master data change reaches B live | `team-check.js` | **PASS**: A publishes gallery.json (v2) and B sees the "Master data updated by Manu Master" banner, the `master_changed` event, and the new file downloaded into B's master folder (byte-identical) |
| 5 | A non-master cannot change master data | `team-check.js`, `db-check.js` | **PASS**: B publishing gallery.json → `permission_denied`; B writing `rules/…` or `datasheets/…` → `permission_denied`; B's Admin page is hidden and its data refused. The master can write and delete rules |
| 6 | A BOQ goes through consolidate → propose → quotation Excel | `team-check.js` with `test/fixtures/test-boq.xlsx` | **PASS**: 5 BOQ rows → 4 fixture types + 1 exit sign (counted, not quoted) → proposal "6 lines – 5 Complied, 1 To Confirm" with the strip split into 3a strip / 3b aluminium profile / 3c driver, and EM1 as a separate emergency line. The quotation file `TEST_TOWER_Hansagreen_Quotation_trading.xlsx` (75 rows) is written, contains sales@hansagreen.com and never the retired address. B sees the `exported` event |
| 7 | A backup restores | `team-check.js` | **PASS**: Projects → Download backup (HTML) → restored into a fresh server with an empty database: "1 project(s) added". The restored project opens with identical lines |
| 8 | Auto-update installs a newer version | `update-check.js` | **PASS up to the Windows installer step**: `/download` serves the newest installer as "Hansagreen BOQ Analyzer Setup.exe"; `/updates/latest.yml` is served; the app (1.0.0) finds 1.0.1, downloads it, checks its SHA-512, shows the banner "Version 1.0.1 is ready", asks "Restart now / Later", saves work and calls the installer. **Running the NSIS installer itself can only happen on Windows** – see below |

Also checked:

| Check | Result |
|---|---|
| Server sign-in checks (`server/test/auth.test.mjs`) | **14/14 PASS**. Rejected with 401: no token, garbage, wrong signing key, other tenant (issuer or tid), wrong audience, missing `access_as_user`, expired token, dev token without devAuthSecret, WebSocket without token. Rejected with 403: non-company domain. Master decided by email, case-insensitive |
| AI proxy (`ai-check.js`) | **PASS**. default → claude-sonnet-5-5, high → claude-opus-5-5, max_tokens 16000, streaming, refusal fallback on. Images sent as base64 blocks. Fenced JSON parsed. Error codes `rate_limited`, `refused`, `image_rejected`, `prompt_too_large` and `cancelled` all mapped; `invalid_json` for unparseable answers. The API key exists only in the server process |
| Shared db (`db-check.js`) | **PASS** on SQLite **and PostgreSQL 16**: live update A→B in 10–20 ms; where / orderBy / limit / add / delete; leases; personal folders private; 409 conflicts keep the newer copy; offline start shows the cached register read-only and reconnects |
| Team check on PostgreSQL | **35/35 PASS** |
| Packaged app (`packaged-check.js`, asar build) | **PASS**: config.json read from the resources folder; test sign-in refused (Microsoft sign-in page shown); pages, xlsx/exceljs/jszip/pdf.js, fonts and the 532-product catalogue load from the package; no path traversal through `app://`; **no requests to the internet** |
| Installer contents | config.json holds only serverUrl, tenantId and clientId; no key, secret or token in the package; no test files |
| Docker image | **PASS**: builds, runs as an unprivileged user, creates its database in the volume, `/health` 200, `/master` without token 401 |
| SQLite online backup (`npm run backup`) | **PASS** while the server runs |

## Could not be run here – please run on site

| What | Why | How to check |
|---|---|---|
| Real Microsoft (Entra ID) sign-in | Needs your tenant and a browser on a staff PC | After SETUP_AZURE.md: start the app → *Sign in with Microsoft* → the browser opens → pick your account → the app opens with your name in the side bar. Close and reopen the app: no sign-in prompt (silent refresh). *Sign out* returns to the sign-in page |
| Real Anthropic API | No API key here (correctly: it belongs only on your server) | On the server with `ANTHROPIC_API_KEY` set: run one BOQ. Admin → AI usage shows calls, tokens and cost |
| Building the Windows installer (`npm run dist`) | The NSIS step runs a Windows tool under Wine, and Wine crashes in this container. Packaging the Windows app, the icon, the asar and the 121 MB payload all completed | On a Windows PC: `npm run dist` (PUBLISH.md) → `dist\Hansagreen-BOQ-Analyzer-Setup-1.0.0.exe` + `latest.yml` |
| Installing, the Start-menu entry, the taskbar icon, Windows toasts on screen | Windows only | Install → Start menu "Hansagreen BOQ Analyzer" → own icon on the taskbar. Have a colleague save a project → a toast appears; clicking it opens the project |
| The installer step of an update | Windows only | Install 1.0.0, publish 1.0.1 (PUBLISH.md), start the app → within ~10 s the banner and dialog appear → *Restart now* → the app reopens; Settings shows "Version 1.0.1" |
| Two people on two real PCs | Done here with two app windows on one machine (separate profiles) | Repeat checks 1–7 with two colleagues |

## Running the checks yourself

```bash
cd server && npm ci && npm run build && npm test          # sign-in checks
cd ../desktop && npm ci
node test/make-boq.js                                     # test BOQ (already in test/fixtures)
xvfb-run -a node test/ai-check.js                         # Linux; on Windows run without xvfb-run
xvfb-run -a node test/db-check.js
xvfb-run -a node test/team-check.js                       # the 35 two-account checks
xvfb-run -a node test/update-check.js
npx electron-builder --dir && xvfb-run -a node test/packaged-check.js
# PostgreSQL: set HG_DATABASE_URL (and HG_DATABASE_URL2 for the restore server) before running the checks
```

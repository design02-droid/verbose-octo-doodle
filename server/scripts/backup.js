// Online backup of the SQLite database (safe while the server runs): data/backups/boq-YYYY-MM-DD_HHMM.sqlite, keeps the newest 30.
// The database holds everything: projects, decisions, rules, datasheets, master files (catalogue etc.), events and AI usage.
// Schedule it daily with Windows Task Scheduler (see SETUP_SERVER.md). For PostgreSQL use pg_dump instead.
import fs from "node:fs"; import path from "node:path"; import { backup, DatabaseSync } from "node:sqlite";
import { loadConfig } from "../build/config.js";
const cfg = loadConfig();
if (cfg.database.type !== "sqlite") { console.log("PostgreSQL in use – back up with: pg_dump -Fc -f boq.dump <database url>"); process.exit(0); }
const dir = path.resolve(process.argv[2] || path.join(cfg.dataDir, "backups")); fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "");
const out = path.join(dir, `boq-${stamp}.sqlite`);
const db = new DatabaseSync(cfg.database.file, { readOnly: true });
await backup(db, out); db.close();
const check = new DatabaseSync(out, { readOnly: true }); const n = check.prepare("select count(*) n from docs").get().n; check.close();
console.log(`backup written: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB, ${n} documents)`);
const old = fs.readdirSync(dir).filter(f => /^boq-.*\.sqlite$/.test(f)).sort().reverse().slice(30);
for (const f of old) fs.unlinkSync(path.join(dir, f));

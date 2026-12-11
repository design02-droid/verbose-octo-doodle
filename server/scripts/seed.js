// Copies the master data shipped with the app (catalogue / DATABOOK, quote history, gallery, web spec) into server/seed/,
// so the server folder can be deployed on its own. The server loads these once, on its first start;
// after that the master account publishes new versions from the app's Admin page.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), from = path.resolve(root, "..", "desktop", "web"), to = path.join(root, "seed");
fs.mkdirSync(to, { recursive: true });
for (const f of ["data.json", "quotes.json", "gallery.json", "webspec.json"]) {
  const src = path.join(from, f); if (!fs.existsSync(src)) { console.error("missing", src); process.exitCode = 1; continue; }
  JSON.parse(fs.readFileSync(src, "utf8"));                          // must be valid JSON
  fs.copyFileSync(src, path.join(to, f)); console.log("copied", f, (fs.statSync(src).size / 1048576).toFixed(1), "MB");
}

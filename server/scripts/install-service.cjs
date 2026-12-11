// Installs / removes the company server as a Windows service ("Hansagreen BOQ Server"), started at boot and restarted on failure.
// Run in an administrator command prompt from the server folder:  npm run service:install   |   npm run service:uninstall
// The Anthropic key is NOT stored here: set it once as a machine environment variable (see SETUP_SERVER.md).
const path = require("path");
let Service;
try { ({ Service } = require("node-windows")); } catch (e) { console.error("node-windows is missing – run: npm install node-windows"); process.exit(1); }
const root = path.resolve(__dirname, "..");
const svc = new Service({
  name: "Hansagreen BOQ Server",
  description: "Company server for the Hansagreen BOQ Analyzer (shared data, team presence, AI proxy, updates).",
  script: path.join(root, "build", "index.js"),
  workingDirectory: root,
  nodeOptions: ["--enable-source-maps"],
  wait: 2, grow: 0.5, maxRestarts: 10,
  env: process.env.HG_SERVER_CONFIG ? [{ name: "HG_SERVER_CONFIG", value: process.env.HG_SERVER_CONFIG }] : []
});
const cmd = process.argv[2];
svc.on("install", () => { console.log("Installed. Starting…"); svc.start(); });
svc.on("alreadyinstalled", () => console.log("Already installed. Use: npm run service:uninstall first to reinstall."));
svc.on("start", () => console.log("Service started. Check https://<server>:<port>/health"));
svc.on("uninstall", () => console.log("Service removed."));
svc.on("error", e => console.error("Service error:", e));
if (cmd === "install") svc.install();
else if (cmd === "uninstall") svc.uninstall();
else console.log("usage: node scripts/install-service.cjs install|uninstall");

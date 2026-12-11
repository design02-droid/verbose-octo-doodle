// Narrow bridge between the page and the main process. No tokens, keys or Node APIs are exposed:
// only these calls, each of which returns { ok, value } or { ok: false, error: { code, message } }.
const { contextBridge, ipcRenderer } = require("electron");
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const listen = ch => cb => { const f = (e, m) => cb(m); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld("hgBridge", {
  // sign-in
  signIn: () => inv("auth:signIn"),
  signOut: () => inv("auth:signOut"),
  me: () => inv("auth:me"),
  config: () => inv("auth:config"),
  profiles: ids => inv("user:profiles", ids),
  // shared register
  db: (op, args) => inv("db:call", op, args),
  watch: (id, q) => ipcRenderer.send("db:watch", id, q),
  unwatch: id => ipcRenderer.send("db:unwatch", id),
  onDb: cb => { listen("db:snap")(cb); listen("db:err")(cb); },
  // AI (through the company server)
  ai: (reqId, payload) => inv("ai:json", reqId, payload),
  aiAbort: reqId => ipcRenderer.send("ai:abort", reqId),
  // files
  save: (filename, bytes) => inv("file:save", { filename, bytes }),
  // team: presence, activity feed, notifications, admin
  setActivity: a => ipcRenderer.send("team:activity", a),
  postEvent: ev => inv("team:event", ev),
  events: filter => inv("team:events", filter),
  presence: () => inv("team:presence"),
  toast: ev => inv("team:toast", ev),
  prefs: () => inv("team:prefs"),
  setPrefs: p => inv("team:setPrefs", p),
  status: () => inv("team:status"),
  onTeam: listen("team"),
  adminOverview: () => inv("admin:overview"),
  uploadMaster: (file, bytes) => inv("admin:uploadMaster", file, bytes),
  masterList: () => inv("master:list"),
  restartToUpdate: () => inv("update:restart")
});

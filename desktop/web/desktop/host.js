/* Desktop host services – replaces the services Claude supplied to this page through window.claude.use(name).
   Same shapes as before: user, sample, downloads, db. Everything goes through window.hgBridge (preload) to the
   main process, which talks to the company server; no token or key is ever visible here. */
(function () {
  const B = window.hgBridge; if (!B) return;
  const unwrap = r => { if (!r || !r.ok) throw (r && r.error) || { code: "upstream_error" }; return r.value; };
  const plain = o => (o === undefined ? null : JSON.parse(JSON.stringify(o)));
  let seq = 0;

  /* ---------- user ---------- */
  const meP = B.me().then(unwrap).catch(() => null);
  let meCache = null; meP.then(m => { meCache = m; });
  const user = {
    id: async () => { const m = await meP; if (!m) throw { code: "session_expired" }; return m.id; },
    me: async () => { const m = await meP; if (!m) throw { code: "session_expired" }; return { name: m.name, email: m.email }; },
    isMaster: async () => !!((await meP) || {}).isMaster,          // decided by the server from masterEmails
    isOwner: () => !!(meCache && meCache.isMaster),
    profiles: async ids => unwrap(await B.profiles(ids))
  };

  /* ---------- sample (AI) ---------- */
  function sniff(u8) {
    if (u8[0] === 0x89 && u8[1] === 0x50) return "image/png";
    if (u8[0] === 0xff && u8[1] === 0xd8) return "image/jpeg";
    if (u8[0] === 0x52 && u8[1] === 0x49 && u8[8] === 0x57) return "image/webp";
    if (u8[0] === 0x47 && u8[1] === 0x49) return "image/gif";
    return "";
  }
  async function imgPart(b) {
    if (typeof b === "string" && b.startsWith("data:")) b = await (await fetch(b)).blob();
    const bytes = new Uint8Array(await b.arrayBuffer());
    const type = /^image\/(png|jpeg|webp|gif)$/.test(b.type) ? b.type : sniff(bytes);
    return { type, bytes };
  }
  const sample = {
    json: async (prompt, o = {}) => {
      const sig = o.signal; if (sig && sig.aborted) throw { code: "cancelled" };
      const reqId = "ai" + (++seq) + "_" + Date.now();
      const images = o.images && o.images.length ? await Promise.all([...o.images].map(imgPart)) : [];
      let onAbort; const aborted = new Promise((_, rej) => { onAbort = () => { B.aiAbort(reqId); rej({ code: "cancelled" }); }; if (sig) sig.addEventListener("abort", onAbort, { once: true }); });
      try { return unwrap(await Promise.race([B.ai(reqId, { prompt: String(prompt), images, modelTier: o.modelTier || "default", cache: !!o.cache }), aborted])); }
      finally { if (sig) sig.removeEventListener("abort", onAbort); }
    }
  };

  /* ---------- downloads ---------- */
  const downloads = {
    save: async ({ filename, data }) => {
      const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new TextEncoder().encode(String(data ?? ""));
      const r = unwrap(await B.save(filename, bytes));
      try { window.dispatchEvent(new CustomEvent("hg-saved", { detail: { filename } })); } catch (e) {}
      return r;
    }
  };

  /* ---------- db: a small Firestore-like API over the company server ---------- */
  const watchers = new Map();
  B.onDb(m => { const w = watchers.get(m.id); if (!w) return; try { if (m.snap) w.next(m.snap); else if (m.err) w.error(m.err); } catch (e) { console.error(e); } });
  function watch(q, next, error) {
    const id = "w" + (++seq); watchers.set(id, { next, error: e => { if (error) error(e); } }); B.watch(id, q);
    return () => { watchers.delete(id); B.unwatch(id); };
  }
  const docSnap = s => ({ id: s.id, exists: !!s.exists, data: () => (s.exists ? s.data : undefined), metadata: s.metadata || { fromCache: false } });
  const colSnap = s => { const docs = s.docs.map(d => ({ id: d.id, exists: true, data: () => d.data })); return { docs, size: docs.length, empty: !docs.length, metadata: s.metadata || { fromCache: false }, forEach: f => docs.forEach(f) }; };
  const autoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const segs = p => String(p).split("/").filter(Boolean);
  function docRef(path) {
    const s = segs(path), col = s.slice(0, -1).join("/"), id = s[s.length - 1];
    return {
      id, path: s.join("/"),
      get: async () => docSnap(unwrap(await B.db("getDoc", { path }))),
      set: async data => { unwrap(await B.db("set", { path, data: plain(data) })); },
      update: async data => { unwrap(await B.db("update", { path, data: plain(data) })); },
      delete: async () => { unwrap(await B.db("delete", { path })); },
      acquire: async opts => unwrap(await B.db("acquire", { path, opts: plain(opts) })),
      collection: sub => query(s.join("/") + "/" + sub, {}),
      onSnapshot: (cb, err) => watch({ col, docId: id }, snap => cb(docSnap(snap)), err)
    };
  }
  function query(col, q) {
    const Q = { where: q.where || [], orderBy: q.orderBy || [], limit: q.limit || 0 };
    return {
      id: segs(col).pop(), path: col,
      doc: id => docRef(col + "/" + (id == null ? autoId() : id)),
      where: (f, op, v) => query(col, { ...Q, where: [...Q.where, [f, op, plain(v)]] }),
      orderBy: (f, dir) => query(col, { ...Q, orderBy: [...Q.orderBy, [f, dir === "desc" ? "desc" : "asc"]] }),
      limit: n => query(col, { ...Q, limit: +n || 0 }),
      get: async () => colSnap(unwrap(await B.db("getCol", { q: { col, ...Q } }))),
      add: async data => { const r = unwrap(await B.db("add", { col, data: plain(data) })); return docRef(col + "/" + r.id); },
      onSnapshot: (cb, err) => watch({ col, ...Q }, snap => cb(colSnap(snap)), err)
    };
  }
  const db = { doc: docRef, collection: c => query(segs(c).join("/"), {}) };

  const services = { user, sample, downloads, db };
  window.claude = { use: async name => services[name] || null };
})();

// Step 4 check: sample.json from the page → main process → company server → (mock) Anthropic API.
const fs = require("fs"), os = require("os"), path = require("path");
const { startServer, openApp, ROOT } = require("./harness");
(async () => {
  const { startMock } = await import(path.join(ROOT, "server/test/mock-anthropic.mjs"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgai-")), mock = await startMock(), s = await startServer(dir, mock.url);
  const A = await openApp(dir, s.url, "Fardeen Test <fardeen@hansagreen.com>", "a");
  const out = await A.win.evaluate(async () => {
    const sample = await window.claude.use("sample"); const r = {};
    const png = await (await fetch("desktop/icon.png")).blob();
    const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])]);          // no type: detected from the bytes
    const run = async (k, f) => { try { r[k] = await f(); } catch (e) { r[k] = { thrown: e }; } };
    await run("default", () => sample.json("Read this BOQ", { images: [png, jpg], modelTier: "default" }));
    await run("high", () => sample.json("Propose", { modelTier: "high" }));
    await run("rate", () => sample.json("MOCK_429"));
    await run("refused", () => sample.json("MOCK_REFUSAL"));
    await run("badimg", () => sample.json("MOCK_BAD_IMAGE", { images: [png] }));
    await run("toolong", () => sample.json("MOCK_TOO_LONG"));
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 500); const t0 = Date.now();
    await run("cancel", () => sample.json("MOCK_SLOW", { signal: ctl.signal })); r.cancelMs = Date.now() - t0;
    await run("gif", () => sample.json("x", { images: [new Blob(["hello"], { type: "text/plain" })] }));
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  const msgCalls = mock.calls.filter(c => c.url.startsWith("/v1/messages") && !c.url.includes("count"));
  console.log("anthropic calls:", msgCalls.length, "first model:", msgCalls[0].body.model, "max_tokens:", msgCalls[0].body.max_tokens, "stream:", msgCalls[0].body.stream, "beta header:", msgCalls[0].headers["anthropic-beta"]);
  const ov = await (await fetch(s.url + "/health")).json(); console.log("server ok", ov.ok);
  console.log("page errors:", A.win.errors);
  await A.app.close(); s.proc.kill(); mock.srv.close();
})().catch(e => { console.error(e); process.exit(1); });

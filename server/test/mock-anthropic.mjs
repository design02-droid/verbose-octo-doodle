// Local stand-in for the Anthropic Messages API (streaming), used only by the tests in this folder.
import http from "node:http";
export function startMock(port = 0) {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const j = body ? JSON.parse(body) : {};
    calls.push({ url: req.url, headers: req.headers, body: j });
    if (req.url.startsWith("/v1/messages/count_tokens")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ input_tokens: JSON.stringify(j).includes("MOCK_TOO_LONG") ? 2_000_000 : 1200 })); }
    const text = JSON.stringify(j);
    const fail = (status, type, message) => { res.writeHead(status, { "content-type": "application/json", "retry-after-ms": "10", "x-should-retry": "false" }); res.end(JSON.stringify({ type: "error", error: { type, message } })); };
    if (req.headers["x-api-key"] !== "test-key" && req.headers.authorization !== "Bearer test-key") return fail(401, "authentication_error", "bad key");
    if (text.includes("MOCK_429")) return fail(429, "rate_limit_error", "slow down");
    if (text.includes("MOCK_BAD_IMAGE") || text.includes("MOCK_TOO_LONG")) return fail(400, "invalid_request_error", "bad request");
    if (text.includes("MOCK_SLOW")) await new Promise(r => setTimeout(r, 4000));
    const imgs = (j.messages?.[0]?.content || []).filter(b => b.type === "image");
    const refusal = text.includes("MOCK_REFUSAL");
    const answer = refusal ? "" : "Here you go:\n```json\n" + JSON.stringify({ ok: true, model: j.model, max_tokens: j.max_tokens, images: imgs.map(i => i.source.media_type), fallbacks: j.fallbacks || null, system: (j.system || "").slice(0, 40) }) + "\n```";
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (t, d) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    ev("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: j.model, content: [], stop_reason: null, usage: { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } });
    if (answer) { ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }); ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: answer } }); ev("content_block_stop", { index: 0 }); }
    ev("message_delta", { delta: { stop_reason: refusal ? "refusal" : "end_turn" }, usage: { output_tokens: 500 } });
    ev("message_stop", {}); res.end();
  });
  return new Promise(r => srv.listen(port, "127.0.0.1", () => r({ srv, calls, url: `http://127.0.0.1:${srv.address().port}` })));
}
if (process.argv[1] && process.argv[1].endsWith("mock-anthropic.mjs")) startMock(+process.argv[2] || 0).then(m => console.log("mock on", m.url));

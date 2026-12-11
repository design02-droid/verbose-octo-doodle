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
    const prompt = ((j.messages?.[0]?.content || []).filter(b => b.type === "text").pop() || {}).text || "";
    const boq = boqAnswer(prompt);
    const answer = refusal ? "" : boq ? "```json\n" + JSON.stringify(boq) + "\n```" : "Here you go:\n```json\n" + JSON.stringify({ ok: true, model: j.model, max_tokens: j.max_tokens, images: imgs.map(i => i.source.media_type), fallbacks: j.fallbacks || null, system: (j.system || "").slice(0, 40) }) + "\n```";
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

/* Deterministic answers to the BOQ Analyzer's own prompts, so the real pipeline can run in tests.
   Product choice always takes the app's own top-ranked DATABOOK candidate – the mock never makes up a product. */
function between(t, a, b) { const i = t.indexOf(a); if (i < 0) return null; const j = t.indexOf(b, i + a.length); return t.slice(i + a.length, j < 0 ? undefined : j); }
function typeOf(d) { d = d.toLowerCase();
  if (/strip|tape/.test(d)) return "strip"; if (/600\s*x\s*600|panel/.test(d)) return "panel_600x600"; if (/flood/.test(d)) return "floodlight";
  if (/downlight/.test(d)) return /surface/.test(d) ? "downlight_surface" : "downlight_recessed"; if (/bulkhead/.test(d)) return "bulkhead"; return ""; }
export function boqAnswer(p) {
  if (p.includes("list EVERY line that is a light fitting")) {
    const file = p.slice(p.indexOf("FILE:") + 5); const lines = [];
    for (const row of file.split(/\n/)) { const c = csv(row); if (c.length >= 4 && /^\d+$/.test(c[0].trim()) && c[1].trim()) lines.push({ sn: c[0].trim(), description: c[1].trim(), area: (c[2] || "").trim(), qty: (c[3] || "").trim(), unit: (c[4] || "").trim() }); }
    return { customer: "Test Customer LLC", project: "TEST TOWER", lines };
  }
  if (p.includes("You are consolidating the LIGHT FIXTURES")) {
    let groups = []; try { groups = JSON.parse(between(p, "lines = how many client lines it holds): ", "\nLEGEND")); } catch {}
    return { customer: "Test Customer LLC", project: "TEST TOWER", fixtures: groups.map(g => ({ sn: g.items.split(",")[0], type_ref: (g.description.match(/^([A-Z]+\d*)\b/) || [])[1] || "", description: g.description, key_spec: g.description, area: g.areas, qty: g.qty, unit: g.unit,
      category: /exit/i.test(g.description) ? "exit" : /emergency/i.test(g.description) ? "emergency" : "luminaire", groups: [g.gid], refs: [], flags: [], source: "BOQ" })), exit_total: { qty: "", note: "" } };
  }
  if (p.includes("Convert each BOQ line into a structured technical requirement")) {
    let lines = []; try { lines = JSON.parse(between(p, "BOQ LINES: ", "\nReply with only JSON")); } catch {}
    return { reqs: lines.map(l => { const d = l.description || ""; const w = d.match(/(\d+(?:\.\d+)?)\s*W/i), ip = d.match(/IP\s?(\d{2})/i), k = d.match(/(\d{4})\s*K/);
      return { sn: l.sn, fixture_type: typeOf(d), mounting: /recessed/i.test(d) ? "recessed" : /surface/i.test(d) ? "surface" : "", watt: w ? +w[1] : null, watt_op: "eq", per_metre: /\/m\b/.test(d), not_in_range: "", lumen: null, lumen_min: null, lumen_max: null, efficacy_min: null,
        ip: ip ? "IP" + ip[1] : "", ik: null, cct: k ? [+k[1]] : [], cri_min: /CRI\s*>\s*80/i.test(d) ? 80 : null, ugr_max: /UGR\s*<\s*19/.test(d) ? 19 : null,
        emergency: /emergency/i.test(d) ? { required: true, duration_h: 3 } : { required: false } }; }) };
  }
  if (p.includes("choose products ONLY from its candidate list")) {
    let lines = []; try { lines = JSON.parse(between(p, "\nLINES: ", "\nReply with only JSON")); } catch {}
    return { sel: lines.map(l => ({ sn: l.sn, best: l.candidates[0]?.id || "", alternative: l.candidates[1]?.id || "", closest: "", rationale: "Top-ranked DATABOOK candidate for type, wattage and IP (test run).", assumptions: [] })), notes: [] };
  }
  if (p.includes("Extract the LIGHTING requirements")) return { fittings: [], rooms: [], general: [], excluded: [], heights: [] };
  return null;
}
function csv(line) { const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out; }

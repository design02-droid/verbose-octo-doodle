// sample.json(prompt, { images, signal, modelTier, cache }) – the AI call, through the company server (never Anthropic directly).
const IMG = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function parseJSON(text) {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch (e) {}
  const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));     // text around the JSON
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
  throw { code: "invalid_json", message: "The AI answer could not be read as JSON." };
}

class Ai {
  constructor(server) { this.server = server; this.running = new Map(); }
  async json(reqId, { prompt, images, modelTier, cache }) {
    const ctl = new AbortController(); this.running.set(reqId, ctl);
    try {
      const imgs = (images || []).map(im => {
        if (!IMG.has(im.type)) throw { code: "image_rejected", message: "Only PNG, JPEG, WebP or GIF pictures can be read." };
        return { media_type: im.type, data: Buffer.from(im.bytes).toString("base64") };
      });
      const r = await this.server.post("/ai/json", { prompt: String(prompt || ""), images: imgs, modelTier: modelTier === "high" ? "high" : "default", cache: !!cache }, { signal: ctl.signal });
      return parseJSON(r.text);
    } catch (e) {
      if (ctl.signal.aborted) throw { code: "cancelled" };
      if (e && e.code === "unavailable") throw { code: "upstream_error", message: e.message };
      throw e && e.code ? e : { code: "upstream_error", message: String(e && e.message || e) };
    } finally { this.running.delete(reqId); }
  }
  abort(reqId) { const c = this.running.get(reqId); if (c) c.abort(); }
}
module.exports = { Ai, parseJSON };

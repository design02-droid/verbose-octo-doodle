// AI proxy: the Anthropic key lives only here. Logs usage per person and enforces optional monthly limits.
import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "./config.js";
import type { Store } from "./store.js";
import type { User } from "./auth.js";

const SYSTEM = "You are the analysis engine of the Hansagreen LED BOQ Analyzer. Answer with one JSON value only – no prose before or after it and no code fences. Use only facts from the files and text you are given; never invent product codes, specifications or prices.";
const CONTEXT_WINDOW = 1_000_000;

export class AiError extends Error { constructor(public code: string, message: string, public status = 502) { super(message); } }
export interface AiRequest { prompt: string; images?: { media_type: string; data: string }[]; modelTier?: string; cache?: boolean }

export function monthStart(d = new Date()) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); }

export function makeAi(cfg: Config, store: Store) {
  const A = cfg.anthropic;
  const client = A.apiKey ? new Anthropic({ apiKey: A.apiKey, baseURL: A.baseUrl || undefined, maxRetries: 2, timeout: 15 * 60 * 1000 }) : null;
  const price = (model: string) => A.pricing[model] || A.pricing[A.models.default] || { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

  async function checkLimits(user: User) {
    if (!A.monthlyLimitUsd && !A.perUserMonthlyLimitUsd) return;
    const rows = await store.usageSince(monthStart());
    const team = rows.reduce((s, r) => s + r.cost, 0), mine = rows.find(r => r.userId === user.id)?.cost || 0;
    if (A.monthlyLimitUsd && team >= A.monthlyLimitUsd) throw new AiError("rate_limited", `The team's monthly AI limit ($${A.monthlyLimitUsd}) is reached. The master account can raise it in the server config.`, 429);
    if (A.perUserMonthlyLimitUsd && mine >= A.perUserMonthlyLimitUsd) throw new AiError("rate_limited", `Your monthly AI limit ($${A.perUserMonthlyLimitUsd}) is reached.`, 429);
  }

  return async function json(user: User, req: AiRequest, signal: AbortSignal): Promise<{ text: string; model: string; usage: any }> {
    if (!client) throw new AiError("upstream_error", "The AI key is not set on the company server (ANTHROPIC_API_KEY).", 503);
    await checkLimits(user);
    const model = req.modelTier === "high" ? A.models.high : A.models.default;
    const images = (req.images || []).map(i => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type as any, data: i.data } }));
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: [...images, { type: "text", text: String(req.prompt || "") }] }];
    const params: any = { model, max_tokens: A.maxTokens, system: SYSTEM, messages };
    if (req.cache) params.cache_control = { type: "ephemeral" };
    if (A.fallbacks) { params.betas = ["server-side-fallback-2026-07-01"]; params.fallbacks = "default"; }   // a safety decline is retried on a fallback model in the same call
    let msg: Anthropic.Beta.BetaMessage;
    try {
      msg = await client.beta.messages.stream(params, { signal }).finalMessage();   // streamed: no HTTP timeout on long answers
    } catch (e: any) {
      if (signal.aborted || e instanceof Anthropic.APIUserAbortError) throw new AiError("cancelled", "Stopped.", 499);
      if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.OverloadedError) throw new AiError("rate_limited", "The AI is busy – try again in a few minutes.", 429);
      if (e instanceof Anthropic.ContentTooLargeError) throw new AiError("prompt_too_large", "This part is too large for one pass.", 413);
      if (e instanceof Anthropic.BadRequestError) {
        // decide by measuring, not by matching the error text
        let tokens = 0; try { tokens = (await client.messages.countTokens({ model, system: SYSTEM, messages: messages as any })).input_tokens; } catch { /* keep 0 */ }
        if (tokens > CONTEXT_WINDOW - A.maxTokens) throw new AiError("prompt_too_large", "This part is too large for one pass.", 413);
        if (images.length) throw new AiError("image_rejected", "An image could not be read.", 400);
        throw new AiError("upstream_error", e.message, 502);
      }
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) { console.error("Anthropic key rejected:", e.message); throw new AiError("upstream_error", "The company AI key was rejected – tell the master account.", 502); }
      throw new AiError("upstream_error", e?.message || "AI service error", 502);
    }
    const u: any = msg.usage || {}, served = msg.model || model, p = price(served);
    const input = u.input_tokens || 0, output = u.output_tokens || 0, cw = u.cache_creation_input_tokens || 0, cr = u.cache_read_input_tokens || 0;
    const cost = (input * p.input + output * p.output + cw * p.cacheWrite + cr * p.cacheRead) / 1e6;
    await store.addUsage({ at: new Date().toISOString(), userId: user.id, model: served, input, output, cacheWrite: cw, cacheRead: cr, cost });
    if (msg.stop_reason === "refusal") throw new AiError("refused", "The AI declined this request.", 422);
    const text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    return { text, model: served, usage: { input, output, cacheWrite: cw, cacheRead: cr, cost, stop: msg.stop_reason } };
  };
}

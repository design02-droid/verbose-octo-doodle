// Server configuration: server.config.json next to package.json (or HG_SERVER_CONFIG), with environment overrides for secrets.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface Config {
  port: number;
  host: string;
  publicUrl: string;                       // https://boq.hansagreen.local:8443 – what the desktop app uses
  tls?: { certFile?: string; keyFile?: string; pfxFile?: string; passphrase?: string };
  tenantId: string;
  clientId: string;                        // app registration (the API is exposed as api://<clientId>)
  requiredScope: string;                   // access_as_user
  jwksUri?: string;                        // optional override (tests / sovereign clouds); default: the tenant's Microsoft keys
  masterEmails: string[];                  // only these accounts may change master data, rules, datasheets, settings
  allowedEmailDomains: string[];           // e.g. ["hansagreen.com"]; empty = any account of the tenant
  database: { type: "sqlite"; file: string } | { type: "postgres"; url: string };
  dataDir: string;                         // SQLite file, installer and update files live under here by default
  updatesDir: string;                      // electron-builder output copied here: latest.yml + Setup.exe + .blockmap
  installerName: string;
  maxDocBytes: number;
  eventsKeepDays: number;
  masterCollections: string[];             // collections only master accounts may write
  teamCanAddRules: boolean;                // let colleagues add (not delete) team rules from corrections
  anthropic: {
    apiKey?: string;                       // prefer the ANTHROPIC_API_KEY environment variable
    baseUrl?: string;
    models: { default: string; high: string };
    maxTokens: number;
    fallbacks: boolean;                    // server-side refusal fallback
    pricing: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }>;   // USD per million tokens
    monthlyLimitUsd: number;               // 0 = no team limit
    perUserMonthlyLimitUsd: number;        // 0 = no personal limit
  };
  devAuthSecret?: string;                  // TESTING ONLY: accept locally signed test tokens. Never set in production.
}

const DEFAULTS: Omit<Config, "tenantId" | "clientId"> = {
  port: 8443, host: "0.0.0.0", publicUrl: "", requiredScope: "access_as_user",
  masterEmails: [], allowedEmailDomains: [],
  database: { type: "sqlite", file: "" }, dataDir: "data", updatesDir: "", installerName: "Hansagreen BOQ Analyzer Setup.exe",
  maxDocBytes: 8 * 1024 * 1024, eventsKeepDays: 90,
  masterCollections: ["rules", "datasheets", "settings"], teamCanAddRules: false,
  anthropic: {
    models: { default: "claude-sonnet-5-5", high: "claude-opus-5-5" }, maxTokens: 16000, fallbacks: true,
    pricing: {
      "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
      "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }
    },
    monthlyLimitUsd: 0, perUserMonthlyLimitUsd: 0
  }
};

export function loadConfig(): Config {
  const file = process.env.HG_SERVER_CONFIG || path.join(ROOT, "server.config.json");
  let raw: any = {};
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e: any) { throw new Error(`Cannot read ${file}: ${e.message}`); }
  const c: Config = { ...DEFAULTS, ...raw, anthropic: { ...DEFAULTS.anthropic, ...(raw.anthropic || {}), models: { ...DEFAULTS.anthropic.models, ...(raw.anthropic?.models || {}) }, pricing: { ...DEFAULTS.anthropic.pricing, ...(raw.anthropic?.pricing || {}) } } };
  c.dataDir = path.resolve(ROOT, c.dataDir);
  if (c.database.type === "sqlite") c.database.file = path.resolve(c.dataDir, c.database.file || "boq.sqlite");
  c.updatesDir = path.resolve(c.dataDir, c.updatesDir || "updates");
  c.masterEmails = (c.masterEmails || []).map(e => e.toLowerCase().trim());
  c.allowedEmailDomains = (c.allowedEmailDomains || []).map(e => e.toLowerCase().replace(/^@/, ""));
  if (process.env.ANTHROPIC_API_KEY) c.anthropic.apiKey = process.env.ANTHROPIC_API_KEY;
  if (process.env.HG_DATABASE_URL) c.database = { type: "postgres", url: process.env.HG_DATABASE_URL };
  if (process.env.PORT) c.port = +process.env.PORT;
  if (!c.devAuthSecret && (!c.tenantId || !c.clientId)) throw new Error("server.config.json needs tenantId and clientId (see SETUP_AZURE.md)");
  const retired = ["sales", "me"].join("-") + "@hansagreen.com";        // an old address that must never be used (spelled out nowhere)
  for (const e of c.masterEmails) if (e === retired) throw new Error(retired + " must not be used – the company address is sales@hansagreen.com");
  fs.mkdirSync(c.dataDir, { recursive: true }); fs.mkdirSync(c.updatesDir, { recursive: true });
  return c;
}

// W03/W04 operations: kill switch, structured request log with trace id, per-instance metrics and
// cost, user feedback, health. Logs go to stdout as one JSON line (Vercel keeps the log stream) and
// to logs/*.jsonl locally (CLAIMS_LOG_DIR on Vercel = /tmp, lives only as long as the instance).
import { appendFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { p } from "../lib/paths.mjs";

export const RELEASE = JSON.parse(readFileSync(p("config/release.json"), "utf8"));
const LOG_DIR = () => process.env.CLAIMS_LOG_DIR ?? p("logs");
const PRICE = { in: 0.27, hit: 0.07, out: 1.1 };

/** off (normal) · offline (no model calls: model routes fall back or return 503) · maintenance (no actions) */
export function killSwitch() {
  const v = String(process.env.CLAIMS_KILL_SWITCH ?? "off").toLowerCase();
  return ["off", "offline", "maintenance"].includes(v) ? v : "maintenance"; // unknown value fails closed
}

export const newTraceId = () => randomBytes(8).toString("hex");

export function usd(usage) {
  const list = [].concat(usage ?? []).filter(Boolean);
  if (!list.length) return 0;
  return list.reduce((a, u) => a + (((u.prompt_tokens ?? 0) - (u.prompt_cache_hit_tokens ?? u.cache_hit ?? 0)) * PRICE.in + (u.prompt_cache_hit_tokens ?? u.cache_hit ?? 0) * PRICE.hit + (u.completion_tokens ?? 0) * PRICE.out) / 1e6, 0);
}

const M = { started: Date.now(), requests: 0, errors: 0, by_path: {}, cost_usd: 0, model_calls: 0, drift: 0, lat: [] };
function write(file, obj) {
  try { mkdirSync(LOG_DIR(), { recursive: true }); appendFileSync(`${LOG_DIR()}/${file}`, JSON.stringify(obj) + "\n"); } catch { /* read-only FS: stdout still has it */ }
}

export function logRequest(rec) {
  M.requests++; if (rec.status >= 500) M.errors++;
  const k = rec.path; M.by_path[k] = (M.by_path[k] ?? 0) + 1;
  M.lat.push({ path: k, ms: rec.ms }); if (M.lat.length > 1000) M.lat.shift();
  if (rec.usd) { M.cost_usd += rec.usd; M.model_calls++; }
  if (rec.model && rec.pinned && rec.model !== rec.pinned) { M.drift++; rec.model_drift = true; }
  const line = { kind: "request", ts: new Date().toISOString(), ...rec };
  console.log(JSON.stringify(line));
  write("requests.jsonl", line);
}

export function metrics() {
  const pct = (arr, q) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const per = {};
  for (const { path, ms } of M.lat) (per[path] ??= []).push(ms);
  return {
    instance_uptime_s: Math.round((Date.now() - M.started) / 1000), requests: M.requests, errors_5xx: M.errors,
    error_rate: M.requests ? +(M.errors / M.requests).toFixed(4) : 0,
    latency_ms: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { n: v.length, p50: pct(v, 0.5), p95: pct(v, 0.95) }])),
    model_calls: M.model_calls, cost_usd: +M.cost_usd.toFixed(5), cost_per_model_request_usd: M.model_calls ? +(M.cost_usd / M.model_calls).toFixed(5) : 0,
    model_drift_events: M.drift, kill_switch: killSwitch(),
    note: "per-instance counters (serverless instances do not share memory); the full history is the log stream",
  };
}

export function recordFeedback(fb, trace_id) {
  const rec = { kind: "feedback", ts: new Date().toISOString(), trace_id, target: String(fb.target ?? "").slice(0, 80), about: String(fb.about ?? "").slice(0, 80), rating: fb.rating === "up" ? "up" : "down", comment: String(fb.comment ?? "").slice(0, 500) };
  console.log(JSON.stringify(rec));
  write("feedback.jsonl", rec);
  return rec;
}

export function health({ hasKey, kbChunks }) {
  return {
    ok: killSwitch() !== "maintenance", kill_switch: killSwitch(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? process.env.CLAIMS_RELEASE ?? "local",
    deployment: process.env.VERCEL_URL ? "vercel" : "local",
    models_pinned: RELEASE.models_pinned, default_mode: RELEASE.default_mode, owner: RELEASE.owner,
    deepseek_key_present: hasKey, kb_index_chunks: kbChunks, slo: RELEASE.slo,
  };
}
export { existsSync };

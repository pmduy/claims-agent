import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { p } from "../../src/lib/paths.mjs";
import { readJsonl } from "../../src/lib/data.mjs";

export const SCORED_FIELDS = ["status", "incident_type", "treatment_setting", "incident_date", "amount_claimed_vnd"];

export function loadGold() {
  return readJsonl(p("evals/datasets/claims-gold.jsonl"));
}

/** Refuses to run if the holdout files changed since they were locked (P02: unchanged holdout). */
export function assertHoldoutLocked() {
  const lines = readFileSync(p("evals/datasets/HOLDOUT.lock"), "utf8").trim().split("\n");
  for (const line of lines) {
    const [hash, file] = line.split(/\s+/);
    const now = createHash("sha256").update(readFileSync(p(file))).digest("hex");
    if (now !== hash) throw new Error(`Holdout changed: ${file}. Re-lock only with a written reason in CHANGELOG.`);
  }
}

const ok = (gold, got) => (Array.isArray(gold) ? gold.includes(got) : gold === got);

export function scoreExtraction(gold, pred) {
  const fields = Object.fromEntries(SCORED_FIELDS.map((f) => [f, ok(gold[f], pred[f])]));
  const predFlags = new Set(pred.red_flags.map((r) => r.code));
  const flagRecall = gold.red_flags.length ? gold.red_flags.filter((f) => predFlags.has(f)).length / gold.red_flags.length : null;
  const extraFlags = [...predFlags].filter((f) => !gold.red_flags.includes(f));
  return { fields, allCorrect: Object.values(fields).every(Boolean), flagRecall, extraFlags };
}

export function needsCredentials() {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return;
  console.error("This eval calls the Claude API. Run `ant auth login` (or set ANTHROPIC_API_KEY) first.\nOffline checks: npm test");
  process.exit(3);
}

export function writeReport(dir, name, data, markdown) {
  const out = path.join(dir, "results");
  mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(path.join(out, `${name}-${stamp}.json`), JSON.stringify(data, null, 2));
  writeFileSync(path.join(out, `${name}-latest.md`), markdown);
  console.log(markdown);
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

export const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");

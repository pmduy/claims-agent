// Mutable claim state and audit log live in STATE_DIR (default ./state), never in data/ (read-only source).
import { readFileSync, writeFileSync, renameSync, appendFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { p } from "../lib/paths.mjs";

const dir = () => process.env.CLAIMS_STATE_DIR ?? p("state");

function readJson(name, fallback) {
  const f = path.join(dir(), name);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback;
}
function writeJson(name, value) {
  mkdirSync(dir(), { recursive: true });
  const f = path.join(dir(), name);
  writeFileSync(`${f}.tmp`, JSON.stringify(value, null, 2));
  renameSync(`${f}.tmp`, f); // atomic replace: a crash never leaves half a file
}

export const getClaimState = (id) => readJson("claims-state.json", {})[id] ?? { status: "new", history: [] };

/**
 * Runs `apply` once per idempotency key. A repeated key with the same arguments returns the first
 * result (replayed: true); with different arguments it is refused, so a retry can never do two things.
 */
export function idempotent(tool, key, args, apply) {
  const ledger = readJson("idempotency.json", {});
  const fingerprint = createHash("sha256").update(JSON.stringify({ tool, args })).digest("hex").slice(0, 16);
  const seen = ledger[key];
  if (seen) {
    if (seen.fingerprint !== fingerprint) {
      return { error: `idempotency_key "${key}" was already used for a different ${seen.tool} call. Use a new key for a new action, or resend the exact same arguments to get the first result.` };
    }
    return { ...seen.result, replayed: true };
  }
  const result = apply();
  ledger[key] = { tool, fingerprint, result, at: new Date().toISOString() };
  writeJson("idempotency.json", ledger);
  return { ...result, replayed: false };
}

export function setClaimStatus(id, status, entry) {
  const all = readJson("claims-state.json", {});
  const cur = all[id] ?? { status: "new", history: [] };
  all[id] = { status, history: [...cur.history, { ...entry, from: cur.status, to: status, at: new Date().toISOString() }] };
  writeJson("claims-state.json", all);
  return all[id];
}

export function audit(entry) {
  mkdirSync(dir(), { recursive: true });
  appendFileSync(path.join(dir(), "audit.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
}

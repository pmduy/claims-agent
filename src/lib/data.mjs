// Read-only access to the synthetic claims and policies under data/.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { p } from "./paths.mjs";

export function readJsonl(file) {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/** Claims file: data/claims/claims.jsonl, or CLAIMS_DATA_FILE to test with your own (same format). */
export function claimsFile() {
  return process.env.CLAIMS_DATA_FILE ? path.resolve(process.env.CLAIMS_DATA_FILE) : p("data/claims/claims.jsonl");
}

export function loadClaims() {
  return readJsonl(claimsFile());
}

export function getClaim(claimId) {
  const claim = loadClaims().find((c) => c.claim_id === claimId);
  if (!claim) throw new Error(`Unknown claim id "${claimId}"`);
  return claim;
}

export function loadPolicy(policyId) {
  if (!/^POL-[A-Z]+-\d{3}$/.test(policyId)) throw new Error(`Invalid policy id "${policyId}"`);
  return JSON.parse(readFileSync(p("data/policies", `${policyId}.json`), "utf8"));
}

export function listPolicies() {
  return readdirSync(p("data/policies")).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
}

/** Short, stable policy context for prompts: no clause text, just the facts the extractor needs. */
export function policySummary(policy) {
  return [
    `policy_id: ${policy.policy_id}`,
    `product: ${policy.product}`,
    `period: ${policy.period.start} → ${policy.period.end}`,
    `sum_insured_vnd: ${policy.sum_insured_vnd}`,
    policy.vehicle ? `vehicle: ${policy.vehicle}` : null,
  ].filter(Boolean).join("\n");
}

#!/usr/bin/env node
// Read-only. Prints one claim, its policy summary and the clause index (id + title).
import { getClaim, loadPolicy, policySummary } from "../../../../src/lib/data.mjs";

const id = process.argv[2];
if (!/^CLM-\d{3}$/.test(id ?? "")) {
  console.error("usage: get_claim.mjs CLM-001");
  process.exit(2);
}
const claim = getClaim(id);
const policy = loadPolicy(claim.policy_id);
console.log(JSON.stringify({ claim, policy: policySummary(policy), clauses: policy.clauses.map((c) => `${c.id} — ${c.title}`) }, null, 2));

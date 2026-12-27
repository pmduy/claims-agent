#!/usr/bin/env node
// Read-only. Keyword search over one policy's clauses; prints full clause text with ids.
import { loadPolicy } from "../../../../src/lib/data.mjs";
import { searchClauses } from "../../../../src/lib/clauses.mjs";

const [policyId, ...q] = process.argv.slice(2);
if (!policyId || !q.length) {
  console.error('usage: find_clauses.mjs POL-AUTO-001 "từ khóa"');
  process.exit(2);
}
for (const c of searchClauses(loadPolicy(policyId), q.join(" "), 4)) {
  console.log(`[${c.id}] ${c.title} (hiệu lực ${c.effective_date}, điểm ${c.score})\n${c.text}\n`);
}

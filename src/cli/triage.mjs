#!/usr/bin/env node
// Usage: node src/cli/triage.mjs CLM-001 [--dry-run]
//   --dry-run  render the extraction prompt and print it with its template id/version/hash; no API call.
import { getClaim, loadPolicy } from "../lib/data.mjs";
import { extractPrompt } from "../lib/prompts.mjs";
import { triageClaim } from "../lib/triage.mjs";

const [claimId, ...flags] = process.argv.slice(2);
if (!claimId) {
  console.error("usage: triage <CLAIM_ID> [--dry-run]");
  process.exit(2);
}
if (flags.includes("--dry-run")) {
  const claim = getClaim(claimId);
  const pr = extractPrompt(claim, loadPolicy(claim.policy_id));
  console.log(`# ${pr.id}@${pr.version} #${pr.hash}\n\n## system\n${pr.system}\n\n## user\n${pr.user}`);
} else {
  const r = await triageClaim(claimId);
  console.log(JSON.stringify(r, null, 2));
}

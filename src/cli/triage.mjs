#!/usr/bin/env node
// Usage: node src/cli/triage.mjs CLM-001 [--provider deepseek|claude] [--json] [--dry-run]
//   default provider: LLM_PROVIDER or deepseek (needs DEEPSEEK_API_KEY, `npm run triage` reads .env).
//   --dry-run  print the Claude extraction prompt with template id/version/hash; no call.
import { getClaim, loadPolicy } from "../lib/data.mjs";
import { extractPrompt } from "../lib/prompts.mjs";
import { triageClaim } from "../lib/triage.mjs";

const args = process.argv.slice(2);
const claimId = args.find((a) => /^CLM-\d{3}$/.test(a));
if (!claimId) {
  console.error("usage: triage <CLAIM_ID> [--provider deepseek|claude] [--json] [--dry-run]");
  process.exit(2);
}
if (args.includes("--dry-run")) {
  const claim = getClaim(claimId);
  const pr = extractPrompt(claim, loadPolicy(claim.policy_id));
  console.log(`# ${pr.id}@${pr.version} #${pr.hash}\n\n## system\n${pr.system}\n\n## user\n${pr.user}`);
  process.exit(0);
}
const provider = args.includes("--provider") ? args[args.indexOf("--provider") + 1] : undefined;
const r = await triageClaim(claimId, { provider });
if (args.includes("--json")) {
  console.log(JSON.stringify(r, null, 2));
} else {
  const e = r.extraction ?? {};
  console.log([
    `${r.claim_id} (${r.policy_id}) — provider: ${r.provider}${r.failed ? ` → LỖI: ${r.failed}` : ""}`,
    `Tuyến: ${r.route} — ${r.reasons.join("; ")}`,
    `Sự việc: ${e.incident_type ?? "?"} · ${e.incident_date ?? "?"} · ${e.amount_stated ? `${e.amount_claimed_vnd.toLocaleString("vi-VN")} đ` : "không nêu số tiền"}`,
    `Quyết định sơ bộ: ${r.coverage?.decision ?? "chưa đánh giá"}${r.coverage ? ` — ${r.coverage.summary}` : ""}`,
    `Cờ: ${[...(e.red_flags ?? []).map((f) => f.code), ...(r.ruleCheck?.derivedFlags ?? []).map((f) => `${f.code}*`)].join(", ") || "không"}`,
    `Thiếu giấy tờ: ${(r.missingDocs ?? []).join(", ") || "không"}`,
  ].join("\n"));
}

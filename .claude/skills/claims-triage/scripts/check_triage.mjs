#!/usr/bin/env node
// Validates a triage file and writes the code-computed fields (route, missing_documents, checks).
// Writes only the file it was given. Exit 0 = valid, 1 = fix and re-run, 2 = usage error.
// --give-up: after the 2nd failed fix round, record the errors and route to adjuster_review.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getClaim, loadPolicy } from "../../../../src/lib/data.mjs";
import { ClaimExtraction, CoverageDecision } from "../../../../src/lib/schema.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments } from "../../../../src/lib/rules.mjs";
import { p } from "../../../../src/lib/paths.mjs";

const [file, flag] = process.argv.slice(2);
const abs = file && path.resolve(file);
if (!abs || !abs.startsWith(p("out", "triage") + path.sep) || !abs.endsWith(".json")) {
  console.error("usage: check_triage.mjs out/triage/CLM-001.json [--give-up]  (only files under out/triage/)");
  process.exit(2);
}
const doc = JSON.parse(readFileSync(abs, "utf8"));
const errors = [];
const claim = getClaim(doc.claim_id);
const policy = loadPolicy(claim.policy_id);

const ex = ClaimExtraction.safeParse(doc.extraction);
if (!ex.success) errors.push(...ex.error.issues.map((i) => `extraction.${i.path.join(".")}: ${i.message}`));
let cov = { success: true, data: null };
if (doc.coverage != null) {
  cov = CoverageDecision.safeParse(doc.coverage);
  if (!cov.success) errors.push(...cov.error.issues.map((i) => `coverage.${i.path.join(".")}: ${i.message}`));
} else if (ex.success && ex.data.status === "ok") {
  errors.push("coverage: required when extraction.status is ok");
}

let ruleCheck = { violations: [], derivedFlags: [] }, coverageCheck = { violations: [] }, missing = [];
if (ex.success) {
  ruleCheck = checkExtraction(ex.data, { claim, policy });
  missing = missingDocuments(ex.data, claim, policy);
  // Format errors the agent can fix; business-rule findings are facts about the claim, not agent mistakes.
  errors.push(...ruleCheck.violations.filter((v) => ["quote_not_in_source", "bad_date_format", "status_inconsistent", "amount_without_statement"].includes(v.code)).map((v) => `extraction: ${v.code} — ${v.detail}`));
}
if (cov.success && cov.data) {
  coverageCheck = checkCoverage(cov.data, policy.clauses);
  errors.push(...coverageCheck.violations.map((v) => `coverage: ${v.code} — ${v.detail}`));
  if (cov.data.decision === "insufficient_evidence" && !cov.data.summary.startsWith("Chưa đủ căn cứ để kết luận.")) {
    errors.push('coverage.summary: must start with "Chưa đủ căn cứ để kết luận."');
  }
}

if (errors.length && flag !== "--give-up") {
  console.error(`✗ ${errors.length} lỗi:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
const routed = errors.length
  ? { route: "adjuster_review", reasons: [`kiểm tra tự động thất bại sau 2 vòng sửa: ${errors.length} lỗi`] }
  : computeRoute({ extraction: ex.data, coverage: cov.data, ruleCheck, coverageCheck, missingDocs: missing });
const out = { ...doc, missing_documents: missing, checks: { rule_violations: ruleCheck.violations, derived_flags: ruleCheck.derivedFlags, open_errors: errors }, ...routed };
writeFileSync(abs, JSON.stringify(out, null, 2));
console.log(`✓ ${doc.claim_id}: route = ${routed.route} (${routed.reasons.join("; ")})`);

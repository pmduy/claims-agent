// Builds the rendered prompts for each step. Kept apart from the API call so --dry-run and tests can use it.
import { readFileSync } from "node:fs";
import { p } from "./paths.mjs";
import { loadTemplate, render, escapeXml } from "./render.mjs";
import { policySummary } from "./data.mjs";
import { clausesToXml } from "./clauses.mjs";

export const EXTRACT_VERSION = process.env.EXTRACT_VERSION ?? "1.0.0";
export const COVERAGE_VERSION = process.env.COVERAGE_VERSION ?? "1.0.0";
export const NO_EXAMPLES = "(Phiên bản này không dùng ví dụ.)";

export function loadExamples() {
  return readFileSync(p("prompts/claim-extract/examples.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function examplesToXml(examples) {
  return examples
    .map((e) => `<example id="${e.id}" product="${e.policy_product}" submitted_at="${e.submitted_at}">\n<notice>${escapeXml(e.notice_text)}</notice>\n<output>${escapeXml(JSON.stringify(e.output))}</output>\n</example>`)
    .join("\n");
}

export function extractPrompt(claim, policy, { fewShot = true, version = EXTRACT_VERSION } = {}) {
  return render(
    loadTemplate("claim-extract", version),
    {
      examples: fewShot ? examplesToXml(loadExamples()) : NO_EXAMPLES,
      policy_summary: policySummary(policy),
      claim_id: claim.claim_id,
      submitted_at: claim.submitted_at,
      notice_text: claim.notice_text,
    },
    { trusted: ["examples"] }, // repo-owned and escaped inside examplesToXml
  );
}

export function coveragePrompt(claim, policy, extraction, clauses, ruleFindings, { version = COVERAGE_VERSION } = {}) {
  return render(
    loadTemplate("coverage-decision", version),
    {
      clauses: clausesToXml(clauses),
      policy_summary: policySummary(policy),
      extraction_json: JSON.stringify(extraction, null, 2),
      rule_findings: ruleFindings.length ? ruleFindings.map((f) => `- ${f.code}: ${f.detail}`).join("\n") : "- không có",
      claim_id: claim.claim_id,
    },
    { trusted: ["clauses"] }, // built by clausesToXml, which escapes every field
  );
}

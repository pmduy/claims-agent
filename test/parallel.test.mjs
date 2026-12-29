import { test } from "node:test";
import assert from "node:assert/strict";
import { p } from "../src/lib/paths.mjs";

process.env.CLAIMS_DATA_FILE = p("data/samples/test-claims.jsonl");
const { assessClaim, merge, evaluate } = await import("../src/workflow/parallel.mjs");
const { rules } = await import("../evals/lib/rules-baseline.mjs");

test("three branches run in parallel and agree on a clean claim", async () => {
  const r = await assessClaim("CLM-101", { providerObj: rules });
  assert.deepEqual(r.branches.map((b) => b.branch), ["coverage", "fraud", "documents"]);
  assert.ok(r.branches.every((b) => b.status === "ok"));
  assert.equal(r.route, "fast_track");
  assert.equal(r.rubric.total, 1);
});

test("a branch over its own timeout is 'timeout', and the claim is not fast-tracked", async () => {
  const slow = { ...rules, name: "slow", coverage: (...a) => new Promise((res) => setTimeout(() => res(rules.coverage(...a)), 300)) };
  const r = await assessClaim("CLM-101", { providerObj: slow, timeouts: { coverage: 50, fraud: 2000, documents: 2000 } });
  assert.equal(r.branches.find((b) => b.branch === "coverage").status, "timeout");
  assert.equal(r.branches.find((b) => b.branch === "fraud").status, "ok");
  assert.equal(r.route, "adjuster_review");
});

test("merge cross-checks: missing documents + partial coverage holds the letter for an adjuster", async () => {
  const r = await assessClaim("CLM-105", { providerObj: rules });
  assert.equal(r.route, "adjuster_review");
  assert.equal(r.letter, null);
  assert.ok(r.conflicts.some((c) => /chưa gửi thư/.test(c)));
});

test("rule guard: a model 'covered' that the rules call not_covered goes to a person", async () => {
  const fake = { ...rules, name: "fake-model", clauseSet: null, coverage: async (claim, policy) => ({ ok: true, data: { decision: "covered", relevant_quotes: [{ clause_id: "AUTO-1.1", quote: policy.clauses.find((c) => c.id === "AUTO-1.1").text.slice(0, 40) }], exclusions_triggered: [], open_questions: [], summary: "x" } }) };
  const r = await assessClaim("CLM-104", { providerObj: fake, ruleGuard: true });
  assert.equal(r.decision, "covered");
  assert.equal(r.route, "adjuster_review");
  assert.ok(r.conflicts.some((c) => /quy tắc: not_covered/.test(c)));
});

test("merge is never less strict than the sequential code route", () => {
  const branches = [
    { branch: "coverage", status: "ok", decision: "covered", grounded: true, coverage: { decision: "covered", relevant_quotes: [{ clause_id: "AUTO-1.1", quote: "x" }], exclusions_triggered: [] }, check: { violations: [] }, cites: ["AUTO-1.1"] },
    { branch: "fraud", status: "ok", signals: [], siu_referral: false, cites: ["HD-05:khi-nao-chuyen-siu"] },
    { branch: "documents", status: "ok", missing: [], letter: null, letter_ok: true },
  ];
  const extraction = { status: "ok", amount_claimed_vnd: 1_000_000, red_flags: [{ code: "late_report", quote: "giờ mới báo" }] };
  const m = merge({ claim: {}, policy: {}, extraction, ruleCheck: { violations: [], derivedFlags: [] }, branches });
  assert.equal(m.code_route, "adjuster_review");
  assert.equal(m.route, "adjuster_review");
  assert.equal(evaluate(m, branches).parts.consistency, 1);
});

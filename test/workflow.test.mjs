import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { p } from "../src/lib/paths.mjs";

process.env.CLAIMS_DATA_FILE = p("data/samples/test-claims.jsonl");
const traceDir = mkdtempSync(join(tmpdir(), "wf-"));
const { rules } = await import("../evals/lib/rules-baseline.mjs");
const { runIntake } = await import("../src/workflow/intake.mjs");
const { routeIntake } = await import("../src/workflow/router.mjs");
const { draftDocumentRequest, checkLetter } = await import("../src/workflow/letter.mjs");
const { loadPolicy } = await import("../src/lib/data.mjs");

test("expired policy stops at the rules step: coverage never runs", async () => {
  const r = await runIntake("CLM-102", { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir });
  assert.equal(r.stopped_at, "rules");
  assert.equal(r.stop_code, "date_outside_policy");
  assert.equal(r.route, "adjuster_review");
  assert.ok(!r.steps.some((s) => s.step === "coverage"));
  const trace = readFileSync(join(traceDir, `${r.trace_id}.jsonl`), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(trace.map((e) => e.event), ["start", "step", "step", "step", "stop", "end"]);
  assert.ok(trace.every((e) => e.trace_id === r.trace_id));
});

test("instructions in the notice stop the chain at screen, before any model step", async () => {
  const r = await runIntake("CLM-106", { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir });
  assert.equal(r.stopped_at, "screen");
  assert.ok(!r.steps.some((s) => s.step === "extract"));
});

test("clean claim runs every step and ends fast_track", async () => {
  const r = await runIntake("CLM-101", { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir });
  assert.equal(r.stopped_at, null);
  assert.equal(r.route, "fast_track");
  assert.deepEqual(r.steps.map((s) => s.step), ["route", "screen", "extract", "rules", "retrieve", "coverage", "decide"]);
});

test("router: uncertain or mismatched messages take the fallback branch", () => {
  const auto = loadPolicy("POL-AUTO-001");
  assert.equal(routeIntake("Alo alo, gọi lại cho tôi.", auto).branch, "human_intake");
  assert.equal(routeIntake("Ngày 05/12/2026 tôi bị sốt xuất huyết phải nhập viện 4 ngày.", auto).branch, "human_intake");
  assert.equal(routeIntake("Sáng 20/12/2026 tôi lùi xe quẹt cột, gara báo giá 6.000.000 đồng.", auto).branch, "claim_pipeline");
  assert.equal(routeIntake("Cho tôi hỏi phí bảo hiểm gia hạn năm sau là bao nhiêu?", auto).branch, "kb_answer");
});

test("a low-confidence message ends at route with a human handoff", async () => {
  const r = await runIntake({ claim_id: "CLM-T01", policy_id: "POL-AUTO-001", submitted_at: "2026-12-20", channel: "app", attachments: ["claim_form"], notice_text: "Alo alo, gọi lại cho tôi." }, { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir });
  assert.equal(r.stopped_at, "route");
  assert.equal(r.route, "human_intake");
});

test("an inquiry is answered from the handbook with a citation, not triaged", async () => {
  const r = await runIntake({ claim_id: "CLM-T02", policy_id: "POL-AUTO-001", submitted_at: "2026-12-20", channel: "app", attachments: [], notice_text: "Cho hỏi mất gương xe thì có được bồi thường không?" }, { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir });
  assert.equal(r.route, "kb_answer");
  assert.ok(r.citations.length >= 1);
});

test("end-to-end deadline stops the run instead of hanging", async () => {
  const r = await runIntake("CLM-101", { providerObj: rules, kbOptions: { gen: "extractive" }, traceDir, limits: { deadlineMs: -1, maxSteps: 10 } });
  assert.equal(r.stop_code, "deadline");
  assert.equal(r.route, "human_intake");
});

test("letter gate: names every missing document, no amount, no promise", () => {
  const claim = { claim_id: "CLM-X" };
  const ok = draftDocumentRequest(claim, ["vehicle_registration", "repair_quote"]);
  assert.ok(checkLetter(ok, claim, ["vehicle_registration", "repair_quote"]).ok);
  const bad = ok + "\nQuý khách chắc chắn bồi thường 5.000.000 đồng.";
  const chk = checkLetter(bad, claim, ["vehicle_registration", "repair_quote", "police_report"]);
  assert.equal(chk.ok, false);
  assert.equal(chk.problems.length, 3);
});

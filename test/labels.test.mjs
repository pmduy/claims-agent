import test from "node:test";
import assert from "node:assert/strict";
import { DOCS, INCIDENTS, ROUTES, DECISIONS, CHECKS, vi, errVi, labelsJs } from "../src/web/labels.mjs";
import { DOCUMENTS, INCIDENT_TYPES, RED_FLAGS, CoverageDecision } from "../src/lib/schema.mjs";
import { readFileSync } from "node:fs";

test("every code the schema or the rules can emit has a Vietnamese name", () => {
  for (const d of DOCUMENTS) assert.ok(DOCS[d], d);
  for (const t of INCIDENT_TYPES) assert.ok(INCIDENTS[t], t);
  for (const d of CoverageDecision.shape.decision.options) assert.ok(DECISIONS[d], d);
  for (const f of RED_FLAGS.filter((f) => f !== "other")) assert.ok(CHECKS[f], f);
  const rules = readFileSync("src/lib/rules.mjs", "utf8") + readFileSync("src/orch/orchestrator.mjs", "utf8");
  for (const [, c] of rules.matchAll(/code: "([a-z_]+)"/g)) assert.ok(CHECKS[c], c);
  for (const [, c] of rules.matchAll(/route: "([a-z_]+)"/g)) assert.ok(ROUTES[c], c);
});

test("vi replaces codes and dates inside a sentence and leaves ids alone", () => {
  assert.equal(vi("thiếu giấy tờ: vehicle_registration, repair_quote"), "thiếu giấy tờ: đăng ký xe, báo giá sửa chữa");
  assert.equal(vi("cờ đỏ: possible_injection, late_report"), "cờ đỏ: lời khai có câu lệnh chèn vào hệ thống, báo muộn");
  assert.equal(vi("CLM-106, POL-AUTO-001, [AUTO-2.1] ngày 2026-12-01"), "CLM-106, POL-AUTO-001, [AUTO-2.1] ngày 01/12/2026");
  assert.equal(vi("2026-12-05 ∉ 2025-11-01..2026-10-31"), "xảy ra 05/12/2026, ngoài thời hạn hợp đồng 01/11/2025 đến 31/10/2026");
  assert.equal(vi("constructor"), "constructor");
});

test("an empty DeepSeek balance is explained, not shown as http_402", () => {
  assert.match(errVi("http_402"), /hết tiền/);
  assert.doesNotMatch(vi("Không trả lời được: facts cho CLM-101 thất bại (http_402)"), /http_|facts/);
});

test("the page bundle behaves like the module", () => {
  const f = new Function(`${labelsJs()} return [vi("claim_form"), name("DOCS","claim_form"), errVi("timeout")]`)();
  assert.deepEqual(f, ["đơn yêu cầu", "Đơn yêu cầu", errVi("timeout")]);
});

test("technical words the model writes are put in plain Vietnamese", () => {
  const t = vi("worker coverage kết luận covered; payout_vnd = 0; checks ghi date_outside_policy; CLM-101: trạng thái new");
  assert.doesNotMatch(t, /worker|coverage|payout|checks|_|\bnew\b/);
  assert.equal(vi("một hồ sơ, một khía cạnh (documents): một worker là đủ"), "một hồ sơ, một khía cạnh (kiểm giấy tờ): một phần việc là đủ");
});

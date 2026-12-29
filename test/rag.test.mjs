import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkDocs } from "../src/rag/corpus.mjs";
import { search } from "../src/rag/index.mjs";
import { answer, verify, NOT_FOUND } from "../src/rag/answer.mjs";
import { agenticSearch, splitQuestion } from "../src/rag/agentic.mjs";

test("every chunk keeps its source: id, doc, title, date, product, file", () => {
  const chunks = chunkDocs();
  assert.ok(chunks.length > 50);
  for (const c of chunks) for (const k of ["id", "doc_id", "doc_title", "section", "effective_date", "product", "source", "text"]) assert.ok(c[k], `${c.id} missing ${k}`);
  assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length, "chunk ids are unique");
});

test("a newer rule marks the chunk it supersedes", () => {
  const old = chunkDocs().find((c) => c.id === "HD-01:thoi-han-phan-hoi-dau-tien");
  assert.equal(old.superseded_by, "HD-02");
});

test("hybrid retrieval puts the right chunk in the top 3, with only k chunks", () => {
  const r = search("Dấu hiệu thủy kích là gì?", { k: 3 });
  assert.equal(r.results.length, 3);
  assert.equal(r.results[0].id, "HD-03:nhan-dien-thuy-kich");
});

test("product filter drops other-product chunks, keeps 'all' docs", () => {
  const r = search("thời hạn thông báo", { k: 10, product: "health" });
  assert.ok(r.results.every((c) => c.product === "health" || c.product === "all"));
});

test("asOf filter drops a rule not yet in force", () => {
  const r = search("thời hạn phản hồi đầu tiên", { k: 10, asOf: "2026-11-01" });
  assert.ok(!r.results.some((c) => c.doc_id === "HD-02"));
});

test("extractive baseline cites a retrieved chunk and passes the code check", async () => {
  const r = await answer("Thẩm định viên được duyệt chi tới bao nhiêu?", { gen: "extractive" });
  assert.ok(r.found);
  assert.match(r.answer, /\[HD-08:han-muc-phe-duyet\]/);
  assert.ok(r.verify.ok, r.verify.problems.join("; "));
});

test("conflict: the answer uses the most recent rule", async () => {
  const r = await answer("Phải phản hồi khách hàng lần đầu trong bao lâu?", { gen: "extractive" });
  assert.match(r.answer, /8 giờ/);
  assert.match(r.answer, /HD-02/);
});

test("out-of-scope question gets the exact not-found sentence, no model call", async () => {
  let called = false;
  const r = await answer("Mức phạt khi lái xe vượt đèn đỏ theo luật giao thông là bao nhiêu?", { gen: "deepseek", chat: async () => { called = true; } });
  assert.equal(r.answer, NOT_FOUND);
  assert.equal(called, false);
});

test("verify catches invented quotes, unknown ids and numbers not in the source", () => {
  const chunks = search("Thẩm định viên được duyệt chi tới bao nhiêu?").results;
  const bad = verify({ found: true, quotes: [{ id: "HD-08:han-muc-phe-duyet", quote: "Thẩm định viên duyệt đến 80.000.000 đồng" }], answer: "Đến 80.000.000 đồng [HD-99:x]" }, chunks);
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((p) => /not verbatim/.test(p)));
  assert.ok(bad.problems.some((p) => /HD-99/.test(p)));
  assert.ok(bad.problems.some((p) => /80000000/.test(p)));
});

test("model generator: a failed check gets one repair round, then is marked ungrounded", async () => {
  let calls = 0;
  const chat = async () => { calls++; return { ok: true, text: JSON.stringify({ found: true, quotes: [{ id: "X:y", quote: "bịa" }], answer: "bịa [X:y]" }), usage: {} }; };
  const r = await answer("Thẩm định viên được duyệt chi tới bao nhiêu?", { gen: "deepseek", chat });
  assert.equal(calls, 2);
  assert.equal(r.ungrounded, true);
  assert.equal(r.verify.ok, false);
});

test("agentic search splits sub-questions and stops on enough sources or budget", () => {
  assert.equal(splitQuestion("Mất gương có được đền không, và phải báo trong mấy ngày?").length, 2);
  const r = agenticSearch("Mất gương có được đền không, và phải báo trong mấy ngày?", { stop: { minSources: 2, budget: 6, minScore: 0.55 } });
  assert.ok(r.searches <= 6);
  for (const s of r.subs) assert.ok(["enough_sources", "budget_spent", "no_better_query"].includes(s.stop));
  const tight = agenticSearch("Mất gương có được đền không, và phải báo trong mấy ngày?", { stop: { minSources: 9, budget: 1, minScore: 0.55 } });
  assert.equal(tight.searches, 1);
});

test("a stalled model call is retried once, then reported as an error (no made-up answer)", async () => {
  let n = 0;
  const r = await answer("Thẩm định viên được duyệt chi tới bao nhiêu?", { chat: async () => { n++; return { ok: false, reason: "timeout" }; } });
  assert.equal(n, 2);
  assert.equal(r.error, "timeout");
  assert.equal(r.found, false);
});

test("the waiting-period clause always reaches the coverage step", async () => {
  const { clausesForClaim } = await import("../src/lib/clauses.mjs");
  const { loadPolicy } = await import("../src/lib/data.mjs");
  assert.ok(clausesForClaim(loadPolicy("POL-HEALTH-001"), { incident_type: "inpatient" }, "nhập viện vì sốt xuất huyết").some((c) => c.id === "HLT-1.2"));
});

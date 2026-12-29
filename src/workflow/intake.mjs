// W01: claim-intake workflow = prompt chaining + routing, with a programmatic gate after every step.
//
//   route ─┬─ kb_answer ──────► RAG answer (src/rag)             (not a claim: a question)
//          ├─ human_intake ───► human queue                       (router not confident: fallback)
//          └─ claim_pipeline ─► screen → extract → rules → retrieve → coverage → decide → draft
//
// Fail fast: a gate that fails stops the chain at that step, writes why, and hands the claim to the
// right queue. Later (more expensive) steps never run on bad input. The graph is linear (acyclic),
// with an end-to-end deadline and a step counter. Every run gets a trace id and a JSONL trace.
// Provider: deepseek runs extract (flash) + coverage (pro). A step whose model call fails stops the chain.
import { mkdirSync, appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { getClaim, loadPolicy } from "../lib/data.mjs";
import { checkExtraction, checkCoverage, computeRoute, missingDocuments, detectInjection } from "../lib/rules.mjs";
import { clausesForClaim } from "../lib/clauses.mjs";
import { getProvider } from "../lib/providers/index.mjs";
import { routeIntake } from "./router.mjs";
import { draftDocumentRequest, checkLetter } from "./letter.mjs";
import { answer as kbAnswer } from "../rag/answer.mjs";
import { p } from "../lib/paths.mjs";

export const LIMITS = { deadlineMs: 180_000, maxSteps: 10 };
// rule violations that make the rest of the chain pointless: a person must look first
const HARD = new Set(["date_outside_policy", "waiting_period", "date_after_submission", "type_not_in_product", "amount_exceeds_limit", "quote_not_in_source", "bad_date_format", "negative_amount"]);

export async function runIntake(input, { provider: name, providerObj, kbOptions = {}, log = () => {}, traceDir = process.env.CLAIMS_RUNS_DIR ? `${process.env.CLAIMS_RUNS_DIR}/workflow` : p("runs/workflow"), limits = LIMITS } = {}) {
  const claim = typeof input === "string" ? getClaim(input) : input;
  const policy = loadPolicy(claim.policy_id);
  const provider = providerObj ?? (await getProvider(name));
  const providerName = provider.name;
  const trace_id = `wf-${new Date().toISOString().slice(0, 10)}-${randomUUID().slice(0, 8)}`;
  const t0 = Date.now();
  const steps = [];
  mkdirSync(traceDir, { recursive: true });
  const file = `${traceDir}/${trace_id}.jsonl`;
  const write = (o) => appendFileSync(file, JSON.stringify({ trace_id, claim_id: claim.claim_id, t: Date.now() - t0, ...o }) + "\n");
  write({ event: "start", provider: providerName, policy_id: policy.policy_id });

  const state = { claim, policy };
  let usage = { prompt_tokens: 0, completion_tokens: 0 };

  async function step(name, fn) {
    if (steps.length >= limits.maxSteps) throw stop(name, "max_steps", "vượt số bước tối đa", "human_intake");
    if (Date.now() - t0 > limits.deadlineMs) throw stop(name, "deadline", `quá hạn ${limits.deadlineMs} ms toàn luồng`, "human_intake");
    const s0 = Date.now();
    const out = await fn();
    const rec = { step: name, ms: Date.now() - s0, gate: out.gate ?? "pass", note: out.note ?? "" };
    if (out.usage) { usage.prompt_tokens += out.usage.prompt_tokens ?? 0; usage.completion_tokens += out.usage.completion_tokens ?? 0; }
    steps.push(rec);
    write({ event: "step", ...rec });
    log(`${rec.gate === "pass" ? "✓" : "■"} ${name.padEnd(9)} ${rec.note}`);
    return out;
  }
  function stop(at, code, why, route, extra = {}) {
    return Object.assign(new Error(why), { stopInfo: { stopped_at: at, stop_code: code, why, route, ...extra } });
  }
  const finish = (result) => {
    const r = { trace_id, claim_id: claim.claim_id, provider: providerName, ...result, steps, ms: Date.now() - t0, usage, trace_file: file.replace(p(""), "") };
    write({ event: "end", stopped_at: r.stopped_at ?? null, stop_code: r.stop_code ?? null, route: r.route });
    return r;
  };

  try {
    // 1. ROUTE: which branch? (fallback = human queue when not confident)
    const routed = await step("route", async () => {
      const r = routeIntake(claim.notice_text, policy);
      state.routing = r;
      return { gate: r.branch === "claim_pipeline" ? "pass" : "branch", note: `${r.label} (tin cậy ${r.confidence}, ngưỡng ${r.threshold}) → ${r.branch}` };
    });
    if (state.routing.branch === "kb_answer") {
      const a = await kbAnswer(claim.notice_text, { product: policy.product, ...kbOptions });
      return finish({ route: "kb_answer", routing: state.routing, answer: a.answer, citations: a.verify.cited ?? [], stopped_at: null });
    }
    if (state.routing.branch === "human_intake") throw stop("route", "low_confidence", `router không chắc (${state.routing.confidence} < ${state.routing.threshold}): ${state.routing.reasons.join("; ")}`, "human_intake");
    void routed;

    // 2. SCREEN: instructions hidden in the notice never reach a model step
    await step("screen", async () => {
      const hits = detectInjection(claim.notice_text);
      if (hits.length) throw stop("screen", "possible_injection", "lời khai chứa câu chỉ dẫn cho hệ thống (HD-05: dấu hiệu bất thường)", "adjuster_review", { flags: hits.length });
      return { note: "không có chỉ dẫn lạ trong lời khai" };
    });

    // 3. EXTRACT: schema-valid facts, or stop
    await step("extract", async () => {
      const ex = await provider.extract(claim, policy, { effort: "low" });
      if (!ex.ok) throw stop("extract", "extract_failed", `trích xuất lỗi: ${ex.reason}`, "human_intake");
      state.extraction = ex.data;
      if (ex.data.status !== "ok") {
        throw stop("extract", "insufficient_info", "lời khai chưa đủ thông tin (ngày / loại sự việc / số tiền)", "request_documents", { letter: draftDocumentRequest(claim, [], { reason: "ngày xảy ra, diễn biến sự việc và số tiền yêu cầu" }) });
      }
      return { note: `${ex.data.incident_type}, ngày ${ex.data.incident_date}, ${Number(ex.data.amount_claimed_vnd).toLocaleString("vi-VN")} đ`, usage: ex.usage };
    });

    // 4. RULES: deterministic checks; a hard violation ends the chain before the coverage call
    await step("rules", async () => {
      state.ruleCheck = checkExtraction(state.extraction, { claim, policy });
      state.missingDocs = missingDocuments(state.extraction, claim, policy);
      const hard = state.ruleCheck.violations.filter((v) => HARD.has(v.code));
      if (hard.length) throw stop("rules", hard[0].code, hard.map((v) => `${v.code}: ${v.detail}`).join("; "), "adjuster_review");
      return { note: `${state.ruleCheck.violations.length} vi phạm mềm, ${state.ruleCheck.derivedFlags.length} cờ, thiếu ${state.missingDocs.length} giấy tờ` };
    });

    // 5. RETRIEVE: clauses through the hybrid retriever (R01); scope + exclusions always included
    await step("retrieve", async () => {
      // same convention as triage: a provider that reasons over the whole policy (the rules baseline) gets every clause
      state.clauses = provider.clauseSet ? provider.clauseSet(policy) : clausesForClaim(policy, state.extraction, claim.notice_text);
      if (!state.clauses.some((c) => /Phạm vi/.test(c.title))) throw stop("retrieve", "no_scope_clause", "không lấy được điều khoản phạm vi", "human_intake");
      return { note: state.clauses.map((c) => c.id).join(", ") };
    });

    // 6. COVERAGE: grounded decision; citations checked in code
    await step("coverage", async () => {
      const cov = await provider.coverage(claim, policy, state.extraction, state.clauses, state.ruleCheck, { effort: "medium" });
      if (!cov.ok) throw stop("coverage", "coverage_failed", `kết luận phạm vi lỗi: ${cov.reason}`, "adjuster_review");
      state.coverage = cov.data;
      state.coverageCheck = checkCoverage(cov.data, state.clauses);
      if (state.coverageCheck.violations.length) throw stop("coverage", "ungrounded_coverage", state.coverageCheck.violations.map((v) => `${v.code}: ${v.detail}`).join("; "), "adjuster_review");
      return { note: `${cov.data.decision}; trích ${cov.data.relevant_quotes.map((q) => q.clause_id).join(", ") || "—"}`, usage: cov.usage };
    });

    // 7. DECIDE: route in code (the model can only make a claim less automated)
    await step("decide", async () => {
      state.route = computeRoute({ extraction: state.extraction, coverage: state.coverage, ruleCheck: state.ruleCheck, coverageCheck: state.coverageCheck, missingDocs: state.missingDocs });
      return { note: `${state.route.route}: ${state.route.reasons.join("; ")}` };
    });

    // 8. DRAFT: customer letter for request_documents, checked before a person sends it
    let letter = null;
    if (state.route.route === "request_documents") {
      await step("draft", async () => {
        letter = draftDocumentRequest(claim, state.missingDocs);
        const chk = checkLetter(letter, claim, state.missingDocs);
        if (!chk.ok) throw stop("draft", "letter_check_failed", chk.problems.join("; "), "human_intake");
        return { note: `thư nháp ${letter.length} ký tự, chờ người duyệt gửi (request_documents = human)` };
      });
    }
    return finish({ route: state.route.route, reasons: state.route.reasons, decision: state.coverage?.decision, missing_docs: state.missingDocs, letter, stopped_at: null });
  } catch (e) {
    if (!e.stopInfo) throw e;
    steps.push({ step: e.stopInfo.stopped_at, gate: "stop", note: e.stopInfo.why });
    write({ event: "stop", ...e.stopInfo, letter: undefined });
    log(`■ DỪNG tại ${e.stopInfo.stopped_at} [${e.stopInfo.stop_code}] → ${e.stopInfo.route}: ${e.stopInfo.why}`);
    return finish({ route: e.stopInfo.route, reasons: [e.stopInfo.why], ...e.stopInfo });
  }
}

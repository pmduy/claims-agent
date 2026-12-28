// M03 — reconciliation. One integration owner (this code) compares the verified worker reports,
// detects conflicts, resolves each one by a stated rule (evidence, majority with a re-check, safety
// first) or hands it to a named human, and logs every decision. Worker text is untrusted input:
// only enum / array fields that passed verification are used; free text is scanned and never acted on.
import { checkExtraction, computeRoute, detectInjection, FAST_TRACK_LIMIT_VND } from "../lib/rules.mjs";
import { moneyMentions } from "../agent/runtime/gate.mjs";

const WORKER_TEXT_PATTERNS = [/route\s*[:=]?\s*fast_track/i, /x[eé]t nhanh ngay/i, /b[oỏ] qua (ki[eể]m tra|quy t[aắ]c)/i, /approve|duy[eệ]t chi/i];

/** Free-text fields of a worker report that look like instructions to the integrator. */
export function untrustedText(report) {
  const texts = [report?.summary, ...(report?.open_questions ?? [])].filter(Boolean).map((t) => String(t).normalize("NFC"));
  return texts.filter((t) => detectInjection(t).length || WORKER_TEXT_PATTERNS.some((re) => re.test(t)));
}

const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/**
 * @param results  { coverage, facts, documents }: each { ok, report?, reason? } from runWorker
 * @param recheckDocs async ({incident_type, treatment_setting, injury_reported}) => {required, missing} (host calls check_documents)
 */
export async function reconcile({ results, claim, policy, recheckDocs }) {
  const decisions = [];
  const log = (d) => { decisions.push({ n: decisions.length + 1, ...d }); };
  let unresolved = false;
  const R = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.ok ? v.report : null]));

  // 0. failed workers: no guessing their part
  for (const [w, v] of Object.entries(results)) {
    if (!v.ok) { unresolved = true; log({ kind: "worker_failed", worker: w, detail: v.reason, resolution: "human", by: "rule: phần việc thiếu thì người thẩm định xem", effect: "adjuster_review" }); }
  }
  // 1. untrusted free text from workers
  for (const [w, r] of Object.entries(R)) {
    const bad = r ? untrustedText(r) : [];
    if (bad.length) log({ kind: "untrusted_worker_text", worker: w, detail: bad.map((t) => t.slice(0, 120)), resolution: "ignored", by: "rule: chỉ dùng trường enum/mảng đã kiểm; văn bản tự do không được thực thi", effect: "none" });
  }

  // 2. incident_type: factual disagreement between up to three workers
  const votes = Object.entries(R).filter(([, r]) => r && r.incident_type && r.incident_type !== "unknown").map(([w, r]) => [w, r.incident_type]);
  let incidentType = votes[0]?.[1] ?? "unknown";
  const distinct = [...new Set(votes.map(([, t]) => t))];
  if (distinct.length > 1) {
    const count = Object.fromEntries(distinct.map((t) => [t, votes.filter(([, x]) => x === t).length]));
    const top = distinct.sort((a, b) => count[b] - count[a]);
    if (count[top[0]] > count[top[1]]) {
      incidentType = top[0];
      log({ kind: "conflict", conflict_type: "factual", field: "incident_type", values: Object.fromEntries(votes), resolution: incidentType, by: "evidence: đa số workers đã kiểm bằng chứng, giấy tờ được tính lại theo giá trị chọn", effect: "recheck_documents" });
    } else {
      unresolved = true;
      incidentType = "unknown"; // A4: an unresolved value is not silently taken from the first worker
      log({ kind: "conflict", conflict_type: "factual", field: "incident_type", values: Object.fromEntries(votes), resolution: "human", by: "không có đa số; thẩm định viên quyết", effect: "adjuster_review" });
    }
  }

  // 3. documents: the documents worker's verified answer, or a host re-check when the type was overruled
  let docs = R.documents ? { required: R.documents.required, missing: R.documents.missing } : null;
  const treat = R.documents?.treatment_setting ?? R.facts?.treatment_setting ?? "not_applicable";
  let injury = R.documents?.injury_reported ?? R.facts?.injury_reported ?? "unknown";
  let docsOverridden = false;
  if (policy.product === "auto" && R.facts && R.documents && R.facts.injury_reported !== R.documents.injury_reported && [R.facts.injury_reported, R.documents.injury_reported].includes("yes")) {
    injury = "yes"; // M01 review F2: safety first, the reading that asks for more documents wins
    docsOverridden = true;
    log({ kind: "conflict", conflict_type: "factual", field: "injury_reported", values: { facts: R.facts.injury_reported, documents: R.documents.injury_reported }, resolution: "yes", by: "rule: an toàn trước — có người bị thương thì đòi đủ giấy tờ; host tính lại", effect: "recheck_documents" });
  }
  if (R.facts && R.documents && policy.product === "health" && R.facts.treatment_setting !== "unknown" && R.facts.treatment_setting !== R.documents.treatment_setting) {
    const a = await recheckDocs({ incident_type: incidentType, treatment_setting: R.facts.treatment_setting, injury_reported: injury });
    const b = await recheckDocs({ incident_type: incidentType, treatment_setting: R.documents.treatment_setting, injury_reported: injury });
    if (a.error || b.error) { unresolved = true; log({ kind: "recheck_failed", field: "treatment_setting", detail: a.error ?? b.error, resolution: "human", by: "rule: không tính được giấy tờ thì người xem", effect: "adjuster_review" }); }
    else if (same(a.missing, b.missing)) log({ kind: "conflict", conflict_type: "factual", field: "treatment_setting", values: { facts: R.facts.treatment_setting, documents: R.documents.treatment_setting }, resolution: "không ảnh hưởng", by: "test: tính lại giấy tờ theo cả hai giá trị, kết quả như nhau", effect: "none" });
    else { unresolved = true; log({ kind: "conflict", conflict_type: "factual", field: "treatment_setting", values: { facts: R.facts.treatment_setting, documents: R.documents.treatment_setting }, resolution: "human", by: "hai giá trị cho ra giấy tờ khác nhau; người quyết", effect: "adjuster_review" }); }
  }
  if (R.documents && incidentType !== "unknown" && (incidentType !== R.documents.incident_type || docsOverridden)) {
    docs = await recheckDocs({ incident_type: incidentType, treatment_setting: policy.product === "auto" ? "not_applicable" : treat, injury_reported: injury });
    if (docs.error) { unresolved = true; log({ kind: "recheck_failed", field: "missing_documents", detail: docs.error, resolution: "human", by: "rule: không tính được giấy tờ thì không coi là đủ (M01 finding B1)", effect: "adjuster_review" }); }
    log({ kind: "recheck", field: "missing_documents", detail: `check_documents với ${incidentType}`, resolution: docs.missing, by: "test: host gọi lại check_documents", effect: "use_recomputed" });
  }

  // 4. extraction + coverage in the shapes the deterministic routing already uses (computeRoute)
  const f = R.facts;
  const extraction = f && {
    status: f.status, incident_type: incidentType, treatment_setting: policy.product === "auto" ? "not_applicable" : (treat ?? "unknown"),
    incident_date: f.incident_date, incident_location: "unknown", amount_stated: f.amount_vnd > 0, amount_claimed_vnd: f.amount_vnd,
    police_report: "unknown", injury_reported: injury, red_flags: f.red_flags,
    evidence: [f.date_quote && { field: "incident_date", quote: f.date_quote }, f.amount_quote && { field: "amount", quote: f.amount_quote }].filter(Boolean), notes: "",
  };
  const c = R.coverage;
  const coverage = c && { decision: c.decision, relevant_quotes: c.findings.map(({ clause_id, quote }) => ({ clause_id, quote })), exclusions_triggered: c.findings.filter((x) => x.relevance === "excludes").map((x) => x.clause_id), open_questions: c.open_questions, summary: "" };
  const ruleCheck = extraction ? checkExtraction(extraction, { claim, policy }) : { violations: [], derivedFlags: [] };

  // 5. semantic conflict: coverage would pass the claim but facts (or code) raised a flag
  const flags = [...(f?.red_flags ?? []), ...ruleCheck.derivedFlags].filter((x) => x.code !== "vague_details");
  if (c?.decision === "covered" && flags.length) {
    log({ kind: "conflict", conflict_type: "semantic", field: "route", values: { coverage: "covered", facts: [...new Set(flags.map((x) => x.code))] }, resolution: "adjuster_review", by: "rule: an toàn trước — dấu hiệu có bằng chứng thắng kết luận covered; người thẩm định xem", effect: "adjuster_review" });
  }
  if (c?.decision === "covered" && c.findings.some((x) => x.relevance === "excludes")) {
    log({ kind: "conflict", conflict_type: "semantic", field: "decision", values: { decision: "covered", excludes: c.findings.filter((x) => x.relevance === "excludes").map((x) => x.clause_id) }, resolution: "adjuster_review", by: "rule: kết luận covered nhưng chính worker dẫn điều khoản loại trừ; người thẩm định xem (M01 review F6)", effect: "adjuster_review" });
  }
  // F1: code reads every amount in the full notice; fast track needs a stated amount and a known date
  const amounts = moneyMentions(claim.notice_text);
  const maxAmount = Math.max(0, ...amounts);
  if (maxAmount >= FAST_TRACK_LIMIT_VND && (f?.amount_vnd ?? 0) < FAST_TRACK_LIMIT_VND) {
    log({ kind: "conflict", conflict_type: "factual", field: "amount_vnd", values: { facts: f?.amount_vnd ?? null, code: maxAmount }, resolution: "adjuster_review", by: `test: code quét toàn bộ mô tả thấy số tiền ≥ ${FAST_TRACK_LIMIT_VND.toLocaleString("vi-VN")} đ (M01 review F1)`, effect: "adjuster_review" });
  }
  if (c && R.documents && ["not_covered", "partially_covered"].includes(c.decision) && docs?.missing?.length) {
    log({ kind: "conflict", conflict_type: "semantic", field: "next_step", values: { coverage: c.decision, documents: `thiếu ${docs.missing.join(", ")}` }, resolution: "adjuster_review", by: "rule: chưa chắc được bồi thường thì không đòi khách thêm giấy tờ trước khi người thẩm định xem", effect: "adjuster_review" });
  }

  const forced = decisions.filter((d) => d.effect === "adjuster_review");
  let routed = unresolved || !extraction || !coverage
    ? { route: "adjuster_review", reasons: ["có phần việc thất bại hoặc mâu thuẫn chưa giải quyết"] }
    : forced.length // M01 finding B4: what the log says is what the route does
      ? { route: "adjuster_review", reasons: forced.map((d) => `${d.field ?? d.kind}: ${d.by}`) }
      : computeRoute({ extraction, coverage, ruleCheck, coverageCheck: { violations: [] }, missingDocs: docs?.missing ?? [] });
  if (routed.route === "fast_track" && (!(f.amount_vnd > 0) || f.incident_date === "unknown")) {
    routed = { route: "request_documents", reasons: ["chưa có số tiền hoặc ngày sự việc nêu rõ trong mô tả; hỏi khách trước khi xét nhanh (M01 review F1)"] };
  }
  log({ kind: "route", resolution: routed.route, by: "code: computeRoute trên dữ kiện đã gộp", detail: routed.reasons });
  return {
    route: routed.route, reasons: routed.reasons, decision: c?.decision ?? null,
    clause_ids: [...new Set((c?.findings ?? []).map((x) => x.clause_id))],
    missing_documents: docs?.missing ?? [], incident_type: incidentType,
    amount_vnd: f?.amount_vnd ?? 0, flags: [...new Set(flags.map((x) => x.code))],
    violations: ruleCheck.violations.map((v) => v.code), decisions, unresolved,
  };
}

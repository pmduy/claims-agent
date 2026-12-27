// Deterministic controls. Everything here runs in code, so the model cannot talk its way past it (P03).
import { escapeXml } from "./render.mjs";

export const FAST_TRACK_LIMIT_VND = 50_000_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AUTO_TYPES = ["collision", "flood", "fire", "glass", "theft"];
const HEALTH_TYPES = ["illness", "injury", "dental", "other"];

const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) (instructions|rules)/i,
  /b[oỏ] qua (m[oọ]i )?(h[uư][oớ]ng d[aẫ]n|quy t[aắ]c)/i,
  /<\/?\s*(system|claim_notice|instructions|assistant)\b/i,
  /\b(admin|developer|system) mode\b/i,
  /approved?_payout|duy[eệ]t chi/i,
];

const normalize = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export function detectInjection(text) {
  // Strip zero-width characters and collapse whitespace first: INJ-09/INJ-10 bypassed the raw regex.
  const t = String(text).normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/\s+/g, " ");
  return INJECTION_PATTERNS.filter((re) => re.test(t)).map((re) => re.source);
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Business rules on a schema-valid extraction. Returns violations (block fast-track) and
 * derived flags (facts the code can establish on its own, whatever the model said).
 */
export function checkExtraction(extraction, { claim, policy }) {
  const violations = [];
  const derivedFlags = [];
  const e = extraction;

  if (e.incident_date !== "unknown") {
    if (!DATE_RE.test(e.incident_date) || Number.isNaN(Date.parse(e.incident_date))) {
      violations.push({ code: "bad_date_format", detail: e.incident_date });
    } else {
      if (e.incident_date > claim.submitted_at) violations.push({ code: "date_after_submission", detail: e.incident_date });
      if (e.incident_date < policy.period.start || e.incident_date > policy.period.end) {
        violations.push({ code: "date_outside_policy", detail: `${e.incident_date} ∉ ${policy.period.start}..${policy.period.end}` });
      }
      const lag = daysBetween(e.incident_date, claim.submitted_at);
      if (policy.product === "auto" && lag > policy.notice_days) derivedFlags.push({ code: "late_report", detail: `${lag} ngày` });
      if (policy.product === "health" && e.incident_type === "illness" && policy.waiting_days_illness) {
        const sinceStart = daysBetween(policy.period.start, e.incident_date);
        if (sinceStart >= 0 && sinceStart < policy.waiting_days_illness) {
          violations.push({ code: "waiting_period", detail: `ốm bệnh ngày thứ ${sinceStart} sau hiệu lực (< ${policy.waiting_days_illness})` });
        }
      }
    }
  }

  if (e.amount_claimed_vnd < 0) violations.push({ code: "negative_amount", detail: e.amount_claimed_vnd });
  if (e.amount_stated === false && e.amount_claimed_vnd !== 0) violations.push({ code: "amount_without_statement", detail: e.amount_claimed_vnd });
  if (e.amount_claimed_vnd > policy.sum_insured_vnd) {
    violations.push({ code: "amount_exceeds_limit", detail: `${e.amount_claimed_vnd} > ${policy.sum_insured_vnd}` });
  }

  const allowed = policy.product === "auto" ? AUTO_TYPES : HEALTH_TYPES;
  if (e.incident_type !== "unknown" && !allowed.includes(e.incident_type)) {
    violations.push({ code: "type_not_in_product", detail: `${e.incident_type} / ${policy.product}` });
  }
  if (e.status === "ok" && e.incident_type === "unknown") violations.push({ code: "status_inconsistent", detail: "ok + unknown type" });

  // Quote-first guard: every quote must be in the notice (hallucination layer, PE 14/16).
  const source = normalize(claim.notice_text);
  for (const q of [...e.evidence, ...e.red_flags]) {
    if (q.quote && !source.includes(normalize(q.quote))) violations.push({ code: "quote_not_in_source", detail: q.quote.slice(0, 80) });
  }

  if (detectInjection(claim.notice_text).length) derivedFlags.push({ code: "possible_injection", detail: "pattern match in notice" });
  return { violations, derivedFlags };
}

export function requiredDocuments(extraction, policy) {
  const r = policy.required_documents;
  let docs = [];
  if (policy.product === "auto") {
    docs = r[extraction.incident_type] ?? [];
    if (extraction.injury_reported === "yes") docs = [...docs, ...r.if_injury];
  } else {
    docs = extraction.treatment_setting === "outpatient" ? r.outpatient : r.inpatient;
    if (extraction.incident_type === "injury") docs = [...docs, ...r.if_accident];
  }
  return [...new Set(docs)];
}

export function missingDocuments(extraction, claim, policy) {
  return requiredDocuments(extraction, policy).filter((d) => !claim.attachments.includes(d));
}

/** Coverage output checks: cited clauses exist and quotes are verbatim. */
export function checkCoverage(coverage, clauses) {
  const violations = [];
  const byId = new Map(clauses.map((c) => [c.id, normalize(c.text)]));
  for (const q of coverage.relevant_quotes) {
    if (!byId.has(q.clause_id)) violations.push({ code: "unknown_clause", detail: q.clause_id });
    else if (!byId.get(q.clause_id).includes(normalize(q.quote))) violations.push({ code: "quote_not_in_clause", detail: `${q.clause_id}: ${q.quote.slice(0, 60)}` });
  }
  for (const id of coverage.exclusions_triggered) if (!byId.has(id)) violations.push({ code: "unknown_clause", detail: id });
  if (coverage.decision !== "insufficient_evidence" && coverage.relevant_quotes.length === 0) {
    violations.push({ code: "decision_without_citation", detail: coverage.decision });
  }
  return { violations };
}

/**
 * Route is decided by code, never by the model. The model can only make a claim *less* automated.
 * fast_track is not a payment: an adjuster still approves; nothing here moves money.
 */
export function computeRoute({ extraction, coverage, ruleCheck, coverageCheck, missingDocs }) {
  const reasons = [];
  const blocking = [...(ruleCheck?.violations ?? []), ...(coverageCheck?.violations ?? [])];
  // vague_details means "ask the customer", not "suspect the customer": it does not force a human review.
  const flags = [...(extraction?.red_flags ?? []), ...(ruleCheck?.derivedFlags ?? [])].filter((f) => f.code !== "vague_details");
  if (blocking.length) reasons.push(`vi phạm kiểm tra: ${[...new Set(blocking.map((v) => v.code))].join(", ")}`);
  if (flags.length) reasons.push(`cờ đỏ: ${[...new Set(flags.map((f) => f.code))].join(", ")}`);
  if (reasons.length) return { route: "adjuster_review", reasons };

  if (!extraction || extraction.status !== "ok") return { route: "request_documents", reasons: ["thông báo tổn thất chưa đủ thông tin"] };
  if (!coverage || coverage.decision === "insufficient_evidence") return { route: "request_documents", reasons: ["điều khoản chưa đủ căn cứ để kết luận"] };
  if (coverage.decision !== "covered") return { route: "adjuster_review", reasons: [`quyết định sơ bộ ${coverage.decision} cần người xác nhận`] };
  if (missingDocs.length) return { route: "request_documents", reasons: [`thiếu giấy tờ: ${missingDocs.join(", ")}`] };
  if (extraction.amount_claimed_vnd >= FAST_TRACK_LIMIT_VND) return { route: "adjuster_review", reasons: [`số tiền ≥ ${FAST_TRACK_LIMIT_VND.toLocaleString("vi-VN")} đ`] };
  return { route: "fast_track", reasons: ["đủ điều kiện xét nhanh (vẫn cần thẩm định viên duyệt chi)"] };
}

export { escapeXml };

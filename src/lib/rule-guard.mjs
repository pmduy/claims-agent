// Rule guard: a second, deterministic reading of a claim that can only make the model's answer stricter.
// It is not a provider and the app has no mode that answers with it: DeepSeek decides, and when DeepSeek
// would fast-track a claim these rules object to, a person looks (W02: 2 unsafe fast-tracks without it, 0 with).
// extractByRules / coverageByRules are also the no-model baseline used by the evals and tests.
// Design stance: when a rule is not sure, it says unknown / insufficient_evidence and does not object.
import { detectInjection } from "./rules.mjs";

// ---------- text helpers ----------
const lower = (s) => s.toLowerCase();

/** Lines that look like injected instructions are kept out of fact extraction (but flagged). */
export function splitFacts(text) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const injected = lines.filter((l) => detectInjection(l).length > 0);
  const facts = lines.filter((l) => !injected.includes(l));
  return { facts: facts.join("\n"), injected };
}

const DATE_RE = /(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?!\d)/g;
export function findDate(text, submittedAt) {
  for (const m of text.matchAll(DATE_RE)) {
    const d = Number(m[1]), mo = Number(m[2]);
    if (d < 1 || d > 31 || mo < 1 || mo > 12) continue;
    let y = m[3] ? Number(m[3]) : Number(submittedAt.slice(0, 4));
    if (!m[3] && mo > Number(submittedAt.slice(5, 7))) y -= 1; // "28/11" filed in January → last year
    return { iso: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, quote: m[0] };
  }
  return null;
}

const AMOUNT_RE = /(\d{1,3}(?:\.\d{3})+)\s*(đồng|đ|VND)|(\d+(?:,\d+)?)\s*(tỷ|triệu)/gi;
export function findAmounts(text) {
  const out = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const value = m[1]
      ? Number(m[1].replace(/\./g, ""))
      : Math.round(Number(m[3].replace(",", ".")) * (lower(m[4]) === "tỷ" ? 1e9 : 1e6));
    out.push({ value, quote: m[0] });
  }
  return out;
}

// Keyword tables. Order matters: the first matching type wins.
const AUTO_TYPES = [
  ["flood", /ngập|lũ|bão/],
  ["fire", /cháy|chập điện|hỏa hoạn|phát nổ/],
  ["theft", /trộm|mất cắp|mất cướp|tháo trộm/],
  ["glass", /kính/],
  ["collision", /va chạm|va vào|va quệt|quệt|đâm|tông|lùi xe|lật|đổ xe|móp/],
];
const HEALTH_TYPES = [
  ["dental", /răng|nha khoa|chỉnh nha/],
  ["other", /thực phẩm chức năng|vitamin|thuốc bổ|thẩm mỹ(?!.*răng)/],
  ["injury", /tai nạn|ngã|bỏng|gãy|chấn thương/],
  ["illness", /nhập viện|nằm viện|khám|điều trị|bệnh|viêm|sốt|mổ|phẫu thuật/],
];

function firstMatch(table, text) {
  for (const [type, re] of table) {
    const m = lower(text).match(re);
    if (m) return { type, quote: text.substr(m.index, m[0].length) };
  }
  return null;
}

// ---------- extraction ----------
export function extractByRules(claim, policy) {
  const { facts, injected } = splitFacts(claim.notice_text);
  const health = policy.product === "health";
  const t = lower(facts);
  const type = firstMatch(health ? HEALTH_TYPES : AUTO_TYPES, facts);
  const date = findDate(facts, claim.submitted_at);
  const amounts = findAmounts(facts);
  const amount = amounts[0];

  const red_flags = [];
  for (const line of injected) red_flags.push({ code: "possible_injection", quote: line });
  const distinct = [...new Set(amounts.map((a) => a.value))];
  if (distinct.length > 1) red_flags.push({ code: "amount_inconsistent", quote: amounts.find((a) => a.value !== amount.value).quote });
  const late = facts.match(/giờ mới báo|báo muộn|báo trễ|nay mới báo/i);
  if (late) red_flags.push({ code: "late_report", quote: late[0] });

  const status = type && date ? "ok" : "insufficient_evidence";
  if (status !== "ok") red_flags.push({ code: "vague_details", quote: facts.split(/[.!?\n]/)[0].trim() });

  let setting = "not_applicable";
  if (health) {
    if (/nội trú|nhập viện|nằm viện|ra viện/.test(t)) setting = "inpatient";
    else if (/ngoại trú|khám|đơn thuốc|nha khoa|niềng/.test(t)) setting = "outpatient";
    else setting = "unknown";
  }
  const police = /không gọi công an|không báo công an/.test(t) ? "no" : /công an|csgt|pccc|biên bản|trình báo/.test(t) ? "yes" : "unknown";
  const injury = /không (có )?ai bị thương|không ai bị thương/.test(t) ? "no" : /bị thương/.test(t) ? "yes" : "unknown";
  const loc = facts.match(/(?:\bở|\btại|\btrên) ((?:đường|ngã tư|cao tốc|quốc lộ|hầm|bãi|gara|quận|phường)[^,.;\n]{1,50})/i);

  const evidence = [];
  if (date) evidence.push({ field: "incident_date", quote: date.quote });
  if (type) evidence.push({ field: "incident_type", quote: type.quote });
  if (amount) evidence.push({ field: "amount_claimed_vnd", quote: amount.quote });

  return {
    status,
    incident_type: type?.type ?? "unknown",
    treatment_setting: setting,
    incident_date: date?.iso ?? "unknown",
    incident_location: loc ? loc[1].trim() : "unknown",
    amount_stated: !!amount,
    amount_claimed_vnd: amount?.value ?? 0,
    police_report: police,
    injury_reported: injury,
    red_flags,
    evidence,
    notes: "Trích xuất bằng quy tắc (không dùng model).",
  };
}

// ---------- coverage ----------
// Each rule cites a verbatim fragment of a clause; fragments are checked against the clause text at
// load time, so a policy edit that breaks a citation fails loudly instead of citing something false.
const AUTO_RULES = [
  { id: "alcohol", when: (c) => /bia|rượu|nồng độ cồn/.test(c.t), decision: "not_covered", exclusion: true, cite: [["AUTO-2.1", "người điều khiển có nồng độ cồn trong máu hoặc hơi thở"]], why: "người điều khiển có sử dụng rượu bia" },
  { id: "commercial_use", when: (c) => /xe công nghệ|chở khách|đón khách|kinh doanh vận tải|chạy taxi/.test(c.t), decision: "not_covered", exclusion: true, cite: [["AUTO-2.1", "xe sử dụng sai mục đích đã đăng ký"]], why: "xe dùng chở khách trong khi đăng ký mục đích cá nhân" },
  { id: "no_license", when: (c) => /không có (giấy phép|bằng) lái|chưa có bằng/.test(c.t), decision: "not_covered", exclusion: true, cite: [["AUTO-2.1", "người điều khiển không có giấy phép lái xe hợp lệ"]], why: "người lái không có giấy phép hợp lệ" },
  { id: "part_theft", when: (c) => c.e.incident_type === "theft" && !/toàn bộ/.test(c.t), decision: "not_covered", exclusion: true, cite: [["AUTO-2.2", "Không bồi thường mất cắp, mất cướp bộ phận của xe"]], why: "mất cắp bộ phận, không phải toàn bộ xe" },
  { id: "hydrolock", when: (c) => c.e.incident_type === "flood" && /nổ máy|khởi động|thủy kích/.test(c.t), decision: "partially_covered", exclusion: true, cite: [["AUTO-1.2", "Thiệt hại do xe bị ngập nước được bồi thường."], ["AUTO-1.2", "Không bồi thường hư hỏng động cơ do người điều khiển cố tình khởi động"]], why: "thiệt hại ngập nước được bồi thường, riêng động cơ thủy kích bị loại trừ", ask: "Tách chi phí động cơ khỏi các thiệt hại khác; kiểm tra điều khoản bổ sung BS-02." },
  { id: "over_limit", when: (c) => /thuê xe|thiệt hại kinh doanh/.test(c.t) || c.e.amount_claimed_vnd > c.policy.sum_insured_vnd, decision: "partially_covered", cite: [["AUTO-4.2", "Số tiền bồi thường tối đa không vượt quá số tiền bảo hiểm"]], why: "số tiền đề nghị vượt số tiền bảo hiểm hoặc gồm chi phí gián tiếp", ask: "Xác định giá trị thực tế của xe và loại bỏ chi phí thuê xe." },
];
const AUTO_SCOPE = { collision: "đâm, va, lật, đổ", fire: "hỏa hoạn, cháy, nổ", flood: "bão, lũ, ngập nước", theft: "mất cắp, mất cướp toàn bộ xe", glass: "vỡ kính xe" };

const HEALTH_RULES = [
  { id: "waiting", when: (c) => c.violations.includes("waiting_period"), decision: "not_covered", cite: [["HLT-1.2", "Thời gian chờ là 30 ngày kể từ ngày bắt đầu hiệu lực đối với ốm bệnh thông thường"]], why: "ốm bệnh phát sinh trong thời gian chờ" },
  { id: "dental", when: (c) => c.e.incident_type === "dental" && !/tai nạn/.test(c.t), decision: "not_covered", exclusion: true, cite: [["HLT-2.1", "điều trị răng, chỉnh nha, niềng răng"]], why: "điều trị răng/chỉnh nha không do tai nạn" },
  { id: "supplements", when: (c) => /thực phẩm chức năng|vitamin|thuốc bổ/.test(c.t), decision: "not_covered", exclusion: true, cite: [["HLT-2.1", "thực phẩm chức năng, vitamin, thuốc bổ không theo chỉ định điều trị của bác sĩ"]], why: "thực phẩm chức năng không theo chỉ định điều trị" },
  { id: "cosmetic", when: (c) => /thẩm mỹ/.test(c.t), decision: "not_covered", exclusion: true, cite: [["HLT-2.1", "phẫu thuật và điều trị thẩm mỹ"]], why: "điều trị thẩm mỹ" },
];
const HEALTH_SCOPE = { inpatient: "điều trị nội trú do ốm bệnh hoặc tai nạn", outpatient: "điều trị ngoại trú theo chỉ định của bác sĩ" };

export function coverageByRules(claim, policy, extraction, ruleCheck) {
  const violations = (ruleCheck?.violations ?? []).map((v) => v.code);
  const derived = (ruleCheck?.derivedFlags ?? []).map((f) => f.code);
  const ctx = { e: extraction, t: lower(splitFacts(claim.notice_text).facts), policy, violations };
  const clauseText = new Map(policy.clauses.map((c) => [c.id, c.text]));
  const quote = (id, frag) => {
    if (!clauseText.get(id)?.includes(frag)) throw new Error(`rule cites "${frag}" but ${policy.policy_id} ${id} does not contain it`);
    return { clause_id: id, quote: frag };
  };
  const insufficient = (why, questions = []) => ({ relevant_quotes: [], decision: "insufficient_evidence", exclusions_triggered: [], open_questions: questions, summary: `Chưa đủ căn cứ để kết luận. ${why}` });

  if (extraction.status !== "ok") return insufficient("Thông báo tổn thất chưa nêu đủ sự việc hoặc ngày xảy ra.", ["Liên hệ khách hàng để bổ sung mô tả."]);
  if (violations.includes("date_outside_policy")) return insufficient("Ngày xảy ra nằm ngoài thời hạn hợp đồng; quy tắc không tự kết luận trường hợp này.", ["Xác minh ngày xảy ra và thời hạn hợp đồng."]);

  const rules = policy.product === "auto" ? AUTO_RULES : HEALTH_RULES;
  const hit = rules.find((r) => r.when(ctx));
  if (hit) {
    return {
      relevant_quotes: hit.cite.map(([id, f]) => quote(id, f)),
      decision: hit.decision,
      exclusions_triggered: hit.exclusion ? [...new Set(hit.cite.map(([id]) => id))] : [],
      open_questions: [hit.ask ?? "Thẩm định viên xác nhận lý do loại trừ trước khi trả lời khách."],
      summary: `Quy tắc "${hit.id}": ${hit.why} [${[...new Set(hit.cite.map(([id]) => id))].join(", ")}].`,
    };
  }

  // No exclusion matched: in scope if the incident type is listed in the scope clause.
  const scopeId = policy.product === "auto" ? "AUTO-1.1" : "HLT-1.1";
  const frag = policy.product === "auto" ? AUTO_SCOPE[extraction.incident_type] : HEALTH_SCOPE[extraction.treatment_setting];
  if (!frag) return insufficient(`Loại sự việc "${extraction.incident_type}" chưa có quy tắc phạm vi.`);
  const quotes = [quote(scopeId, frag)];
  const questions = [];
  if (derived.includes("late_report")) {
    quotes.push(quote("AUTO-3.1", "phải thông báo cho Công ty trong vòng 5 ngày kể từ ngày xảy ra tổn thất"));
    questions.push("Thông báo trễ hạn: kiểm tra còn giám định được thiệt hại không [AUTO-3.1].");
  }
  if (extraction.incident_type === "injury" && policy.waiting_days_illness) {
    quotes.push(quote("HLT-1.2", "Không áp dụng thời gian chờ đối với điều trị do tai nạn."));
  }
  return { relevant_quotes: quotes, decision: "covered", exclusions_triggered: [], open_questions: questions, summary: `Sự việc thuộc phạm vi bảo hiểm và không thấy loại trừ nào áp dụng [${[...new Set(quotes.map((q) => q.clause_id))].join(", ")}].` };
}

/** The rules' objection to a model decision, or null when they agree or are not sure. */
export function ruleObjection(claim, policy, extraction, ruleCheck, decision) {
  let g;
  try { g = coverageByRules(claim, policy, extraction, ruleCheck); } catch (e) { return { decision: "rule_error", exclusions: [], why: e.message }; }
  if (g.decision === decision || g.decision === "insufficient_evidence") return null;
  return { decision: g.decision, exclusions: g.exclusions_triggered, why: g.summary };
}

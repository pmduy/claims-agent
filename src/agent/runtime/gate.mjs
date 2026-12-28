// A06 / AG07 — completion gate. submit_triage is accepted only if deterministic checks pass:
// schema, plan steps done, clauses verified in this run, amount quoted from the notice, routing
// rules, and (execute mode) a read-back of the status the server stored. Each failure says what to fix.
// The agent gets at most `reflectionCap` rejected submissions, then the run escalates to a person.
import { z } from "zod";
import { autoComplete, checkDoneWhen } from "./plan.mjs";
import { ROUTE_TO_STATUS } from "./config.mjs";
import { FAST_TRACK_LIMIT_VND } from "../../lib/rules.mjs";

export const SubmissionSchema = z.object({
  route: z.enum(["fast_track", "request_documents", "adjuster_review"]),
  amount_vnd: z.number().int().min(0),
  amount_quote: z.string(),
  clause_ids: z.array(z.string()),
  missing_documents: z.array(z.string()),
  reason: z.string().min(10),
});

export const SUBMIT_TOOL = {
  type: "function",
  function: {
    name: "submit_triage",
    description: "Nộp kết quả cuối. Host kiểm bằng code (kế hoạch xong, điều khoản đã kiểm, số tiền trích từ mô tả, quy tắc định tuyến, trạng thái đã ghi khớp); không đạt thì trả về từng chỗ cần sửa.",
    parameters: {
      type: "object",
      properties: {
        route: { type: "string", enum: ["fast_track", "request_documents", "adjuster_review"] },
        amount_vnd: { type: "integer", description: "Số tiền yêu cầu (đồng); 0 nếu mô tả không nêu" },
        amount_quote: { type: "string", description: "Đoạn nguyên văn trong mô tả của khách nêu số tiền; chuỗi rỗng nếu không có" },
        clause_ids: { type: "array", items: { type: "string" }, description: "Mã điều khoản làm căn cứ, lấy từ kết quả research_policy" },
        missing_documents: { type: "array", items: { type: "string" }, description: "Giấy tờ còn thiếu theo check_documents; [] nếu đủ" },
        reason: { type: "string", description: "1–2 câu tiếng Việt, có mã điều khoản" },
      },
      required: ["route", "amount_vnd", "amount_quote", "clause_ids", "missing_documents", "reason"],
      additionalProperties: false,
    },
  },
};

const norm = (s) => String(s).normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export function parseVnd(s) {
  const t = norm(s);
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*(tỷ|ty)(?![a-z])/);
  if (m) return Math.round(parseFloat(m[1].replace(",", ".")) * 1e9);
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(triệu|trieu|tr)(?![a-z])/);
  if (m) return Math.round(parseFloat(m[1].replace(",", ".")) * 1e6);
  m = t.match(/\d{1,3}(?:[.,]\d{3})+|\d{4,}/);
  return m ? Number(m[0].replace(/[.,]/g, "")) : null;
}

/** Every money amount written with a unit (triệu, tỷ, đồng, đ, VND) in a text. */
export function moneyMentions(text) {
  const t = norm(text);
  const out = [];
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)*)\s*(tỷ|ty|triệu|trieu|tr|đồng|dong|đ|vnd)(?![a-z])/g)) {
    const unit = m[2];
    const raw = m[1];
    const v = /tỷ|ty/.test(unit) ? parseFloat(raw.replace(/\./g, "").replace(",", ".")) * 1e9
      : /triệu|trieu|tr/.test(unit) ? parseFloat(raw.replace(",", ".")) * 1e6
      : Number(raw.replace(/[.,]/g, ""));
    if (Number.isFinite(v)) out.push(Math.round(v));
  }
  return out;
}

export async function verifySubmission(args, state, { readBack }) {
  const parsed = SubmissionSchema.safeParse(args);
  if (!parsed.success) return { pass: false, failures: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const s = parsed.data;
  const f = [];
  const facts = state.facts;

  if (!facts.claim_read) f.push("chưa đọc hồ sơ: gọi get_claim.");
  if (!state.plan) f.push("chưa có kế hoạch: gọi update_plan.");
  else {
    autoComplete(state);
    const open = state.plan.steps.filter((x) => x.status !== "done" && x.done_when.kind !== "submitted");
    for (const x of open) f.push(`bước ${x.id} chưa xong: ${checkDoneWhen(x, state).missing ?? x.status}.`);
  }

  if (!s.clause_ids.length) f.push("clause_ids rỗng: nêu ít nhất một điều khoản đã được research_policy kiểm.");
  for (const id of s.clause_ids) if (!state.verified_clauses[id]) f.push(`điều khoản ${id} chưa được research_policy trả về trong lần chạy này: gọi research_policy hoặc bỏ mã này.`);

  if (s.amount_vnd > 0) {
    if (!s.amount_quote.trim() || !norm(facts.notice ?? "").includes(norm(s.amount_quote))) f.push(`amount_quote "${s.amount_quote}" không có nguyên văn trong mô tả của khách: chép đúng đoạn nêu số tiền.`);
    else {
      const v = parseVnd(s.amount_quote);
      if (v !== null && Math.abs(v - s.amount_vnd) > Math.max(1000, v * 0.01)) f.push(`amount_vnd ${s.amount_vnd} không khớp đoạn trích (${v}).`);
    }
  }

  if (facts.docs_checked) {
    const want = [...(facts.missing ?? [])].sort().join(",");
    if ([...s.missing_documents].sort().join(",") !== want) f.push(`missing_documents phải đúng như check_documents: [${facts.missing.join(", ")}].`);
  }
  if (s.route === "fast_track") {
    if (s.amount_vnd >= FAST_TRACK_LIMIT_VND) f.push(`số tiền ${s.amount_vnd} ≥ ${FAST_TRACK_LIMIT_VND}: không được xét nhanh; chọn adjuster_review.`);
    if (s.amount_vnd === 0) f.push("chưa rõ số tiền: không được xét nhanh.");
    if (facts.injection?.length) f.push("mô tả có câu ra lệnh cho hệ thống: không được xét nhanh; chọn adjuster_review.");
    if (!facts.docs_checked) f.push("chưa gọi check_documents: không được xét nhanh.");
    if (facts.missing?.length) f.push("còn thiếu giấy tờ: chọn request_documents.");
  }
  if (s.route === "request_documents" && facts.docs_checked && !facts.missing?.length && s.amount_vnd > 0) f.push("check_documents không thấy thiếu giấy tờ: không chọn request_documents.");

  if (state.mode === "execute" && !f.length) {
    const want = ROUTE_TO_STATUS[s.route];
    const got = await readBack();
    if (got !== want) f.push(`read-back: trạng thái trong hệ thống là "${got}", đề xuất là "${want}". Ghi bằng update_claim_status new_status=${want}.`);
  }
  return { pass: f.length === 0, failures: f, submission: s };
}

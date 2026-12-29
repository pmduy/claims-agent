// Vietnamese wording for the internal codes. Display only: the API, rules, prompts and evals keep the
// codes, so nothing downstream depends on these sentences. labelsJs() ships the same functions to the page.
export const DOCS = { claim_form: "Đơn yêu cầu", photos: "Ảnh hiện trường", driver_license: "Giấy phép lái xe", vehicle_registration: "Đăng ký xe", repair_quote: "Báo giá sửa chữa", police_report: "Biên bản công an", discharge_paper: "Giấy ra viện", invoice: "Hóa đơn", itemized_bill: "Bảng kê chi phí", prescription: "Đơn thuốc", accident_report: "Biên bản tai nạn", other: "Giấy tờ khác" };
export const INCIDENTS = { collision: "Va chạm", flood: "Ngập nước", fire: "Cháy", glass: "Vỡ kính, gương", theft: "Mất cắp", illness: "Ốm bệnh", injury: "Tai nạn", dental: "Nha khoa", other: "Sự việc khác", unknown: "Chưa rõ sự việc" };
export const DOC_GROUPS = { ...INCIDENTS, if_injury: "Nếu có người bị thương", if_accident: "Nếu do tai nạn", inpatient: "Điều trị nội trú", outpatient: "Điều trị ngoại trú" };
export const ROUTES = { fast_track: "Đủ điều kiện xét nhanh", request_documents: "Yêu cầu khách bổ sung", adjuster_review: "Chuyển thẩm định viên", clarify: "Cần hỏi lại", lookup: "Tra cứu nhanh", single: "Một phần việc", orchestrate: "Chia thành nhiều phần việc" };
export const DECISIONS = { covered: "Thuộc phạm vi bảo hiểm", partially_covered: "Thuộc phạm vi một phần", not_covered: "Không thuộc phạm vi bảo hiểm", insufficient_evidence: "Chưa đủ căn cứ" };
export const STATUSES = { complete: "Hoàn tất", degraded: "Có phần việc chưa xong", partial: "Mới xong một phần", budget_exhausted: "Dừng vì hết ngân sách", needs_input: "Cần thêm thông tin", failed: "Chưa trả lời được", passed_evaluator: "Đã qua bước chấm", below_threshold: "Chưa đạt điểm chấm", unreviewed: "Chưa được chấm" };
export const CLAIM_STATES = { new: "mới nộp", triaged_fast_track: "đã xếp vào xét nhanh", documents_requested: "đã yêu cầu bổ sung giấy tờ", sent_to_adjuster: "đã chuyển thẩm định viên", approved: "đã duyệt", rejected: "đã từ chối" };
export const WORKERS = { facts: "đọc lời khai", coverage: "đối chiếu điều khoản", documents: "kiểm giấy tờ", policy_check: "kiểm hợp đồng" };
export const CHECKS = {
  waiting_period: "còn trong thời gian chờ", date_outside_policy: "sự việc nằm ngoài thời hạn hợp đồng", date_after_submission: "ngày xảy ra sau ngày nộp", bad_date_format: "ngày xảy ra không hợp lệ",
  submitted_after_policy_end: "nộp sau khi hợp đồng hết hạn", submitted_before_policy_start: "nộp trước khi hợp đồng có hiệu lực",
  negative_amount: "số tiền âm", amount_without_statement: "có số tiền nhưng lời khai không nêu", amount_exceeds_limit: "số tiền vượt giới hạn hợp đồng", type_not_in_product: "loại sự việc không thuộc sản phẩm này",
  status_inconsistent: "chưa rõ loại sự việc", quote_not_in_source: "trích dẫn không có trong lời khai", unknown_clause: "trích điều khoản không tồn tại", quote_not_in_clause: "trích dẫn không khớp điều khoản", decision_without_citation: "kết luận không có trích dẫn",
  late_report: "báo muộn", amount_inconsistent: "số tiền không khớp", vague_details: "lời khai mơ hồ", document_mismatch: "giấy tờ không khớp", possible_injection: "lời khai có câu lệnh chèn vào hệ thống",
  threshold_met: "đã đạt điểm", no_improvement: "không cải thiện thêm", max_rounds: "đã hết số vòng", enough_sources: "đủ nguồn", budget_spent: "hết lượt tìm", no_better_query: "không còn cách hỏi khác",
};
const lower = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[0].toLowerCase() + v.slice(1)]));
// Words replaced inside running text. Single English words that are also ordinary text (other, single…) stay out.
const { other: _d, ...docWords } = lower(DOCS);
const { other: _i, unknown: _u, ...incidentWords } = lower(INCIDENTS);
const TEXT = { ...lower(ROUTES), ...lower(DECISIONS), ...lower(STATUSES), ...incidentWords, ...docWords, ...WORKERS, ...CHECKS };
for (const k of ["single", "failed", "complete", "partial", "lookup", "facts", "coverage", "documents"]) delete TEXT[k];

/** Why a model call failed, in words the reader can act on. */
export function errVi(code) {
  const c = String(code ?? "");
  if (/402/.test(c)) return "Tài khoản DeepSeek đã hết tiền. Cần nạp thêm rồi thử lại.";
  if (/401|403/.test(c)) return "Khóa DeepSeek không hợp lệ hoặc đã bị thu hồi.";
  if (/429/.test(c)) return "DeepSeek đang nhận quá nhiều yêu cầu. Thử lại sau ít phút.";
  if (/timeout|abort/i.test(c)) return "DeepSeek trả lời quá chậm. Thử lại sau ít phút.";
  if (/5\d\d|network|fetch|breaker/i.test(c)) return "Không kết nối được DeepSeek. Thử lại sau ít phút.";
  if (/^(budget|token_budget)/.test(c)) return "Đã dùng hết ngân sách cho câu hỏi này.";
  return "DeepSeek trả về kết quả không dùng được. Thử lại sau ít phút.";
}
/** Replace every known code inside a sentence, and turn YYYY-MM-DD into DD/MM/YYYY. */
export function vi(text) {
  return String(text ?? "")
    .replace(/\(?\bhttp_(\d{3})\b\)?/g, (m, n) => "(" + errVi("http_" + n).replace(/\.$/, "") + ")")
    .replace(/(\d{4}-\d\d-\d\d) ∉ (\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)/g, "xảy ra $1, ngoài thời hạn hợp đồng $2 đến $3")
    .replace(/(\d{4}-\d\d-\d\d)\.\.(\d{4}-\d\d-\d\d)/g, "$1 đến $2")
    .replace(/(?<![\w-])(\d{4})-(\d\d)-(\d\d)(?![\w-])/g, "$3/$2/$1")
    .replace(/\b(?:estimate\.)?payout(?:_vnd)?\b(?: =)?/g, "ước tính chi trả").replace(/\b(?:estimate\.)?basis\b/g, "cách tính")
    .replace(/\b[Ww]orker (coverage|facts|documents|policy_check)\b/g, (m, w) => (m[0] === "W" ? "Bước " : "bước ") + L.WORKERS[w])
    .replace(/trạng thái ([a-z_]+)/g, (m, w) => (Object.hasOwn(L.CLAIM_STATES, w) ? "trạng thái " + L.CLAIM_STATES[w] : m))
    .replace(/\((coverage|facts|documents)((?:, (?:coverage|facts|documents))*)\)/g, (m) => m.replace(/[a-z]+/g, (w) => L.WORKERS[w])).replace(/một worker là đủ/g, "một phần việc là đủ").replace(/từ get_claim, không cần model/g, "từ dữ liệu, không cần AI")
    .replace(/Không trả lời được: (coverage|facts|documents) cho/g, (m, w) => "Không trả lời được: bước " + L.WORKERS[w] + " cho")
    .replace(/vi phạm kiểm tra:/g, "vướng điều kiện:").replace(/\(missing rỗng\)/g, "(không thiếu gì)").replace(/\bchecks? ghi\b/g, "phần kiểm tra ghi").replace(/không có checks? nào bị kích hoạt/g, "không có vấn đề nào")
    .replace(/(?<![\w-])[a-z]+(?:_[a-z]+)*(?![\w-])/g, (w) => (Object.hasOwn(L.TEXT, w) ? L.TEXT[w] : w));
}
const L = { CLAIM_STATES, DOCS, DOC_GROUPS, INCIDENTS, ROUTES, DECISIONS, STATUSES, WORKERS, CHECKS, TEXT };
export const labelsJs = () => `const L=${JSON.stringify(L)};\n${errVi}\n${vi}\nconst name=(m,k)=>L[m][k]||vi(k);`;

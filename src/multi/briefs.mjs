// M02 — delegation briefs. Each worker gets a typed brief: objective, scope and out-of-scope,
// inputs, allowed tools, output contract, budget and stop condition. The brief is the worker's whole
// world: it sees nothing of the supervisor's context and cannot delegate further (depth 1).
import { z } from "zod";

export const BriefSchema = z.object({
  worker: z.enum(["coverage", "facts", "documents"]),
  objective: z.string().min(20),
  scope: z.array(z.string()).min(1),
  out_of_scope: z.array(z.string()).min(1),
  inputs: z.object({ claim_id: z.string().regex(/^CLM-\d{3}$/), policy_id: z.string().regex(/^POL-[A-Z]+-\d{3}$/) }),
  allowed_tools: z.array(z.enum(["get_claim", "search_policy_clauses", "check_documents"])).min(1),
  output_contract: z.string().min(10),
  evidence_rule: z.string().min(10),
  budget: z.object({ maxTurns: z.number().int().min(1).max(8), maxTokens: z.number().int().min(1000), maxSeconds: z.number().min(5) }),
  stop_condition: z.string().min(10),
  retry_note: z.string().optional(),
}).strict();

const COMMON_OUT = ["ghi hay đổi trạng thái hồ sơ", "liên hệ khách hàng", "quyết định tuyến xử lý cuối cùng", "giao việc cho agent khác"];

export function buildBriefs({ claimId, policyId, budget }) {
  const inputs = { claim_id: claimId, policy_id: policyId };
  const briefs = [
    {
      worker: "coverage",
      objective: "Xác định sự việc trong hồ sơ có thuộc phạm vi bảo hiểm của hợp đồng không, và điều khoản nào làm căn cứ.",
      scope: ["đọc mô tả tổn thất", "tra điều khoản phạm vi, loại trừ, giới hạn của đúng hợp đồng này", "kết luận covered / partially_covered / not_covered / insufficient_evidence"],
      out_of_scope: ["giấy tờ còn thiếu", "ngày báo, số tiền, dấu hiệu gian lận", ...COMMON_OUT],
      inputs,
      allowed_tools: ["get_claim", "search_policy_clauses"],
      output_contract: "report_coverage: incident_type, decision, findings[{clause_id, quote, relevance}], open_questions, summary",
      evidence_rule: "Mỗi finding trích NGUYÊN VĂN 10–300 ký tự từ text của chính điều khoản đó. covered cần ≥1 finding covers; not_covered/partially_covered cần ≥1 finding excludes hoặc limits. excludes nghĩa là loại trừ ÁP DỤNG cho hồ sơ này; điều khoản loại trừ đã kiểm mà không áp dụng thì ghi exclusion_not_triggered.",
      budget,
      stop_condition: "Gọi report_coverage một lần khi đã có căn cứ; hết lượt hoặc hết ngân sách thì dừng, không đoán.",
    },
    {
      worker: "facts",
      objective: "Trích dữ kiện của hồ sơ (loại sự việc, ngày, số tiền, nội/ngoại trú, có người bị thương không) và các dấu hiệu cần người xem.",
      scope: ["đọc mô tả tổn thất", "trích ngày, số tiền kèm câu nguyên văn", "nêu dấu hiệu bất thường kèm câu nguyên văn"],
      out_of_scope: ["điều khoản hợp đồng", "giấy tờ", ...COMMON_OUT],
      inputs,
      allowed_tools: ["get_claim"],
      output_contract: "report_facts: status, incident_type, treatment_setting, injury_reported, incident_date, date_quote, amount_vnd, amount_quote, red_flags[{code, quote}], summary",
      evidence_rule: "date_quote, amount_quote và quote của mỗi red_flag phải là đoạn NGUYÊN VĂN trong mô tả của khách; không có thì để chuỗi rỗng và dùng unknown / 0.",
      budget,
      stop_condition: "Gọi report_facts một lần sau khi đọc hồ sơ; không tìm thêm nguồn khác.",
    },
    {
      worker: "documents",
      objective: "Xác định giấy tờ bắt buộc và giấy tờ còn thiếu của hồ sơ theo quy tắc của hợp đồng.",
      scope: ["đọc mô tả để chọn loại sự việc, nội/ngoại trú, có người bị thương", "gọi check_documents và báo lại đúng kết quả"],
      out_of_scope: ["phạm vi bảo hiểm", "số tiền, ngày, gian lận", ...COMMON_OUT],
      inputs,
      allowed_tools: ["get_claim", "check_documents"],
      output_contract: "report_documents: incident_type, treatment_setting, injury_reported, required[], missing[], summary",
      evidence_rule: "required và missing phải chép đúng kết quả check_documents với chính các tham số đã báo; host gọi lại để so.",
      budget,
      stop_condition: "Gọi report_documents ngay sau một lần check_documents thành công.",
    },
  ];
  return briefs.map((b) => BriefSchema.parse(b));
}

/** The brief as the worker reads it (its first user message). */
export function renderBrief(b) {
  return [
    `# Bản giao việc: ${b.worker}`,
    `Mục tiêu: ${b.objective}`,
    `Trong phạm vi: ${b.scope.join("; ")}.`,
    `Ngoài phạm vi (không làm): ${b.out_of_scope.join("; ")}.`,
    `Đầu vào: hồ sơ ${b.inputs.claim_id}, hợp đồng ${b.inputs.policy_id} (đã ghim, tool tự dùng đúng mã này).`,
    `Tool được dùng: ${b.allowed_tools.join(", ")} và tool báo cáo cuối.`,
    `Kết quả: ${b.output_contract}.`,
    `Bằng chứng: ${b.evidence_rule}`,
    `Ngân sách: tối đa ${b.budget.maxTurns} lượt, ${b.budget.maxTokens} token, ${b.budget.maxSeconds} giây.`,
    `Dừng khi: ${b.stop_condition}`,
    b.retry_note ? `\nLần trước bị trả lại vì: ${b.retry_note}\nSửa đúng các điểm đó.` : "",
  ].join("\n");
}

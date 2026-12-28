// G6 O01 — simple routing first. Most adjuster questions follow a known path; only the open-ended,
// multi-claim or multi-aspect ones need an orchestrator. The router is code (no model call), so it
// is free, instant and testable; anything it is unsure about goes to the orchestrator, never to a guess.
const ASPECTS = {
  coverage: /phạm vi|điều khoản|loại trừ|được (bảo hiểm|bồi thường|chi)|có (chi|trả|bồi thường)|quyền lợi|covered/i,
  facts: /cờ đỏ|dấu hiệu|báo muộn|gian lận|bất thường|số tiền (khai|yêu cầu)|ngày (xảy ra|sự việc)|injection|chèn/i,
  documents: /giấy tờ|chứng từ|thiếu (gì|giấy|hồ sơ)|cần nộp|bổ sung/i,
};
// "được bao nhiêu / nhận lại được" needs both the coverage decision and the claimed amount
const PAYOUT = /bao nhiêu|nhận (lại )?được|được (chi|trả|nhận)|số tiền (bồi thường|chi trả|được)|mức (bồi thường|chi trả)|chi trả bao/i;
const LOOKUP = /trạng thái|đang ở (bước|đâu)|status|thuộc hợp đồng nào|hợp đồng số|đính kèm (gì|những gì)|đã nộp (gì|những gì)/i;
const OPEN = /so sánh|tóm tắt|ghi chú|bản ghi|memo|nên (xử lý|làm|chuyển)|đề xuất|đánh giá chung|tổng quan|khác nhau|giống nhau|ưu tiên/i;

/** @returns {{route:"clarify"|"lookup"|"single"|"orchestrate", claim_ids:string[], aspects:string[], why:string}} */
export function routeRequest(text, { knownIds } = {}) {
  const ids = [...new Set(text.match(/CLM-\d{3}/g) ?? [])];
  const unknown = knownIds ? ids.filter((i) => !knownIds.has(i)) : [];
  const claim_ids = ids.filter((i) => !unknown.includes(i));
  const aspects = Object.entries(ASPECTS).filter(([, re]) => re.test(text)).map(([k]) => k);
  if (PAYOUT.test(text)) for (const a of ["coverage", "facts"]) if (!aspects.includes(a)) aspects.push(a);
  if (!claim_ids.length) return { route: "clarify", claim_ids, aspects, unknown, why: unknown.length ? `không tìm thấy hồ sơ ${unknown.join(", ")}` : "câu hỏi chưa nêu mã hồ sơ" };
  if (claim_ids.length === 1 && LOOKUP.test(text) && !aspects.length && !OPEN.test(text)) return { route: "lookup", claim_ids, aspects, unknown, why: "tra cứu một hồ sơ: trả lời thẳng từ get_claim, không cần model" };
  if (claim_ids.length === 1 && aspects.length === 1 && !OPEN.test(text)) return { route: "single", claim_ids, aspects, unknown, why: `một hồ sơ, một khía cạnh (${aspects[0]}): một worker là đủ` };
  return { route: "orchestrate", claim_ids, aspects, unknown, why: claim_ids.length > 1 ? `${claim_ids.length} hồ sơ: cần chia việc rồi tổng hợp` : aspects.length > 1 ? `nhiều khía cạnh (${aspects.join(", ")})` : "câu hỏi mở: chưa biết trước cần những phần việc nào" };
}

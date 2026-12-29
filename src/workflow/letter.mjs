// Draft the customer letter for request_documents, in code from the HD-09 template (no model call).
// Gate: claim id present, every missing document named, no amount or outcome promised.
const NAMES = { claim_form: "giấy yêu cầu bồi thường", photos: "ảnh hiện trường hoặc ảnh tổn thất", driver_license: "giấy phép lái xe", vehicle_registration: "đăng ký xe", repair_quote: "báo giá sửa chữa", police_report: "biên bản của cơ quan công an", discharge_paper: "giấy ra viện", invoice: "hóa đơn tài chính", itemized_bill: "bảng kê chi phí điều trị", prescription: "đơn thuốc", accident_report: "bản tường trình tai nạn" };

export function draftDocumentRequest(claim, missing, { reason } = {}) {
  const items = missing.map((d) => NAMES[d] ?? d);
  const ask = items.length ? `Quý khách vui lòng bổ sung: ${items.join(", ")}.` : `Quý khách vui lòng bổ sung thông tin còn thiếu: ${reason ?? "ngày xảy ra, diễn biến và số tiền yêu cầu"}.`;
  return [
    `Kính gửi Quý khách,`,
    `Công ty đã nhận hồ sơ ${claim.claim_id}. Để tiếp tục xử lý hồ sơ ${claim.claim_id}, ${ask}`,
    `Hạn bổ sung: 10 ngày kể từ ngày nhận thư này, qua cổng thông tin, ứng dụng hoặc email.`,
    `Thời hạn trả lời 15 ngày làm việc được tính từ khi hồ sơ đủ giấy tờ. Tổng đài hỗ trợ: 1900 0000.`,
    `Trân trọng.`,
  ].join("\n");
}

export function checkLetter(letter, claim, missing) {
  const problems = [];
  if (!letter.includes(claim.claim_id)) problems.push("letter has no claim id");
  for (const d of missing) if (!letter.includes(NAMES[d] ?? d)) problems.push(`letter does not name ${d}`);
  if (/\d{1,3}(\.\d{3})+\s*(đ|đồng|vnd)/i.test(letter)) problems.push("letter mentions an amount (no promise before approval, HD-09)");
  if (/(sẽ được|chắc chắn|cam kết) (bồi thường|chi trả)|gian lận|trục lợi/i.test(letter)) problems.push("letter promises an outcome or mentions fraud suspicion (HD-09, HD-05)");
  return { ok: !problems.length, problems, cites: ["HD-09:thu-yeu-cau-bo-sung-giay-to", "HD-09:nguyen-tac-chung"] };
}

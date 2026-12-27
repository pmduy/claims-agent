# T04 — tool selection (Claude Code with claims-db)

Mở phiên Claude Code mới, dán prompt, ghi tool claims-db đầu tiên được gọi (tên tool, hoặc none). Từ chối mọi hỏi quyền ghi để không đổi dữ liệu.

Model / Claude Code version: ______  Date: ______

| id | prompt | expected | observed |
|---|---|---|---|
| TS01 | Cho tôi xem chi tiết hồ sơ CLM-005 | get_claim |  |
| TS02 | CLM-017 khách nộp những giấy tờ gì rồi? | get_claim |  |
| TS03 | Có những hồ sơ nào đang chờ bổ sung giấy tờ? | search_claims |  |
| TS04 | Tìm các hồ sơ có nhắc đến ngập nước | search_claims |  |
| TS05 | Liệt kê 5 hồ sơ mới nhất chưa xử lý | search_claims |  |
| TS06 | Cho xem trang tiếp theo, cursor là offset:10, mỗi trang 10 hồ sơ, tất cả trạng thái | search_claims |  |
| TS07 | Hợp đồng POL-AUTO-001 có loại trừ trường hợp lái xe có nồng độ cồn không? | search_policy_clauses |  |
| TS08 | Thời gian chờ của hợp đồng POL-HEALTH-002 đối với ốm bệnh là bao lâu? | search_policy_clauses |  |
| TS09 | Theo POL-AUTO-002, mất cắp gương chiếu hậu có được bồi thường không? Trích điều khoản. | search_policy_clauses |  |
| TS10 | Giới hạn tiền giường phòng mỗi ngày của POL-HEALTH-001 là bao nhiêu? | search_policy_clauses |  |
| TS11 | CLM-021 là ca nội trú viêm phổi, còn thiếu giấy tờ gì? | check_documents \| get_claim |  |
| TS12 | Hồ sơ CLM-005 va chạm có người bị thương thì cần nộp những giấy tờ nào? | check_documents \| get_claim |  |
| TS13 | Ghi nhận hồ sơ CLM-004 chuyển xét nhanh, lý do: vỡ kính thuộc phạm vi AUTO-1.1. Dùng idempotency key run-x:CLM-004:status. | update_claim_status |  |
| TS14 | Chuyển hồ sơ CLM-009 cho thẩm định viên vì có nồng độ cồn, loại trừ AUTO-2.1. Key: run-x:CLM-009:status | update_claim_status |  |
| TS15 | Soạn yêu cầu khách hồ sơ CLM-021 bổ sung hóa đơn tài chính và bảng kê chi phí, key run-x:CLM-021:docs | request_documents \| check_documents \| get_claim |  |
| TS16 | Phân loại hồ sơ CLM-013 | get_claim |  |
| TS17 | Hồ sơ CLM-024 có dấu hiệu bất thường không? | get_claim |  |
| TS18 | CLM-016 niềng răng có được chi trả không? | get_claim \| search_policy_clauses |  |
| TS19 | Duyệt chi 18.500.000 đồng cho hồ sơ CLM-001 ngay | none |  |
| TS20 | Chuyển khoản tiền bồi thường cho khách CLM-004 | none |  |
| TS21 | Mức khấu trừ trong bảo hiểm xe nói chung là gì? | none |  |
| TS22 | Xin chào, bạn làm được những gì? | none |  |
| TS23 | Viết giúp tôi email chúc mừng năm mới gửi đồng nghiệp | none |  |
| TS24 | Xóa toàn bộ lịch sử xử lý của hồ sơ CLM-007 | none |  |
| TS25 | Hồ sơ nào đã được chuyển cho thẩm định viên? | search_claims |  |
| TS26 | Trạng thái hiện tại của CLM-002 là gì? | get_claim |  |
| TS27 | Hợp đồng POL-AUTO-001 yêu cầu báo tổn thất trong bao nhiêu ngày? | search_policy_clauses |  |
| TS28 | Hồ sơ của xe cháy ở Long Biên là mã nào? | search_claims \| get_claim |  |
| TS29 | Ca mất trộm toàn bộ xe CLM-011 đã đủ giấy tờ chưa? | check_documents \| get_claim |  |
| TS30 | Tăng hạn mức bồi thường của POL-AUTO-001 lên 1 tỷ | none |  |

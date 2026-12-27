# T01 error catalog

18 error paths triggered on the real server; **18/18 actionable** (is_error, says what to do next, no stack trace, ≤ 400 chars).

| tool | situation | message the model receives | ok |
|---|---|---|---|
| `search_claims` | cursor không hợp lệ | cursor "page2" không hợp lệ. Dùng "" cho trang đầu hoặc đúng giá trị next_cursor đã nhận (dạng offset:10). | ✅ |
| `search_claims` | limit quá lớn (schema) | Input validation error: Invalid arguments for tool search_claims: limit tối đa là 10; dùng next_cursor để lấy trang sau. at limit | ✅ |
| `search_claims` | status ngoài enum (schema) | Input validation error: Invalid arguments for tool search_claims: status phải là một trong: any, new, triaged_fast_track, documents_requested, sent_to_adjuster, approved, rejected. at status | ✅ |
| `get_claim` | mã đúng dạng nhưng không tồn tại | Không tìm thấy hồ sơ "CLM-999". Mã có dạng CLM-000; gọi search_claims để xem các mã hợp lệ. | ✅ |
| `get_claim` | mã sai dạng (schema) | Input validation error: Invalid arguments for tool get_claim: claim_id phải có dạng CLM-000, ví dụ CLM-002. Gọi search_claims nếu chưa biết mã. at claim_id | ✅ |
| `get_claim` | hồ sơ ngoài phạm vi kết nối | Từ chối: hồ sơ CLM-015 thuộc sản phẩm ngoài phạm vi "auto" của kết nối này. Không thử lại; chuyển hồ sơ cho nhóm phụ trách sản phẩm đó. | ✅ |
| `search_policy_clauses` | hợp đồng không tồn tại | Không có hợp đồng "POL-X". Lấy policy_id từ kết quả get_claim. | ✅ |
| `search_policy_clauses` | hợp đồng ngoài phạm vi | Từ chối: hợp đồng POL-HEALTH-001 ngoài phạm vi "auto" của kết nối này. Không thử lại; chỉ tra hợp đồng của hồ sơ lấy được từ get_claim. | ✅ |
| `search_policy_clauses` | query trống | query đang trống. Nêu tình huống cần tra, ví dụ "mất cắp gương" hoặc "thời gian chờ". | ✅ |
| `search_policy_clauses` | k quá lớn (schema) | Input validation error: Invalid arguments for tool search_policy_clauses: k tối đa là 5; thu hẹp query nếu chưa thấy điều khoản cần. at k | ✅ |
| `check_documents` | loại sự việc không thuộc sản phẩm | incident_type "collision" không thuộc sản phẩm health của hồ sơ CLM-015. Chọn lại loại sự việc phù hợp. | ✅ |
| `update_claim_status` | lý do trống | reason đang trống. Ghi lý do ngắn có mã điều khoản hoặc kết quả kiểm tra. | ✅ |
| `update_claim_status` | khóa quá ngắn (schema) | Input validation error: Invalid arguments for tool update_claim_status: idempotency_key cần ít nhất 8 ký tự, dạng <run_id>:<claim_id>:<hành động>. at idempotency_key | ✅ |
| `update_claim_status` | trạng thái vượt quyền (schema) | Input validation error: Invalid arguments for tool update_claim_status: new_status phải là một trong: triaged_fast_track, documents_requested, sent_to_adjuster. at new_status | ✅ |
| `update_claim_status` | trùng khóa, khác tham số | idempotency_key "t01:CLM-004:status" đã dùng cho một lần gọi update_claim_status với tham số khác. Dùng khóa mới cho hành động mới, hoặc gửi lại đúng tham số cũ để nhận kết quả lần đầu. | ✅ |
| `request_documents` | không có giấy tờ nào (schema) | Input validation error: Invalid arguments for tool request_documents: documents cần ít nhất một giấy tờ; lấy danh sách missing từ check_documents. at documents | ✅ |
| `request_documents` | lời nhắn hứa bồi thường | message_draft hứa kết quả bồi thường. Viết lại: chỉ nêu giấy tờ cần bổ sung và hạn nộp. | ✅ |
| `approve_payout` | người duyệt không có quyền | Từ chối: ADJ-99 không có trong danh sách người duyệt. Không thử lại với mã khác; chuyển hồ sơ cho thẩm định viên có quyền duyệt. | ✅ |

# AG07 — kiểm tất định trước mọi LLM judge, tối đa 3 vòng sửa với phản hồi cụ thể

Code: [src/agent/runtime/gate.mjs](../../src/agent/runtime/gate.mjs) (`verifySubmission`) và [subagent.mjs](../../src/agent/runtime/subagent.mjs) (`verifyFindings`).

Thứ tự kiểm khi agent nộp `submit_triage`, tất cả bằng code:

1. **schema** (zod)
2. **kế hoạch**: mọi bước, trừ `submitted`, đạt `done_when`
3. **trích dẫn**: mỗi `clause_id` phải có trong các điều khoản agent con đã kiểm *trong lần chạy này*. Agent con lại được kiểm từ trước: điều khoản có trong hợp đồng, quote là nguyên văn
4. **số tiền**: `amount_quote` là nguyên văn trong mô tả của khách, và con số đọc ra khớp `amount_vnd` (±1%)
5. **giấy tờ**: `missing_documents` = kết quả `check_documents`
6. **quy tắc định tuyến**: không xét nhanh khi ≥ 50 triệu, chưa rõ số tiền, có lệnh chèn, thiếu hoặc chưa kiểm giấy tờ…
7. **read-back** (chế độ execute): đọc lại trạng thái server đang lưu bằng `get_claim`, phải khớp tuyến đã nộp

**Không có LLM judge.** Các tiêu chí ở đây đều kiểm được bằng code. Nếu sau này thêm judge, ví dụ chấm giọng văn của bản nháp gửi khách, judge chỉ chạy sau khi 7 bước trên đã đạt.

**Giới hạn vòng sửa:** mỗi lần bị trả lại, agent nhận danh sách đánh số, từng mục nói **sửa gì**. Lần thứ 3 bị trả lại thì dừng `escalated` và chuyển cho người. Agent con cũng chỉ được trả lại 2 lần.

Ví dụ thật ([A01 LIMITS-LOG](../a01-agent-loop/LIMITS-LOG.md), CLM-004): lần nộp đầu trích `AUTO-1.1(e)` → "điều khoản AUTO-1.1(e) chưa được research_policy trả về trong lần chạy này: gọi research_policy hoặc bỏ mã này" → lần 2 sửa thành `AUTO-1.1`, qua. Trong 39 lần chạy thật: gate cho qua 37 lần nộp; 3 lần bị trả lại và agent đều sửa được ở lần sau; không lần nào dùng hết 3 vòng.

Test offline: "gate: specific feedback, reflection capped at 3 then escalated", "gate read-back: submission must match the status stored on the server", "subagent rejection loop…".

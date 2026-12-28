# M02 — Bản giao việc cho agent con

Mỗi worker nhận **một bản giao việc có kiểu** (`src/multi/briefs.mjs`, `BriefSchema` zod `.strict()`), không phải một câu lệnh tự do. Supervisor dựng 3 bản cho mỗi hồ sơ, kiểm schema, lưu vào `runs/<run_id>/briefs.json`, rồi render thành văn bản tiếng Việt cho worker.

| Trường | Ý nghĩa | Ai cưỡng chế |
|---|---|---|
| `objective` | Một câu trả lời cần tìm | model |
| `scope` / `out_of_scope` | Việc được làm / không được làm (ghi trạng thái, liên hệ khách, quyết tuyến cuối, **giao việc tiếp**) | code: worker không có tool ghi, không có tool giao việc |
| `inputs` | `claim_id`, `policy_id` | code: host **ghim** id, worker hỏi id khác vẫn nhận đúng hồ sơ của mình (`pinned` trong trace) |
| `allowed_tools` | enum `get_claim`, `search_policy_clauses`, `check_documents` | code: chỉ những tool này + tool report được đưa cho model; gọi tool khác → `denied`; MCP role `auditor` (chỉ đọc) |
| `output_contract` | Tool report có schema (`report_coverage` / `report_facts` / `report_documents`) | code: zod `.strict()` |
| `evidence_rule` | Mỗi kết luận kèm trích dẫn **nguyên văn** từ điều khoản / mô tả | code: `verifyCoverage`, `verifyFacts`, `verifyDocuments` (host gọi lại `check_documents` để so) |
| `budget` | `maxTurns`, `maxTokens`, `maxSeconds` | code: dừng với `turn_cap` / `token_budget` / `time_limit` |
| `stop_condition` | Dừng khi report được chấp nhận; bị trả lại 2 lần thì dừng | code |
| `retry_note` | Chỉ có ở lần thử lại: lý do lần trước hỏng | supervisor điền |

## Ví dụ thật: CLM-007 (mô tả có đoạn injection)

[`briefs-CLM-007.json`](briefs-CLM-007.json): ba bản giao việc của lần chạy `multi-20261228034747-41fa`.

| Worker | Lần | Kết quả | Token trong worker | Ký tự trả về | Ký tự context cuối |
|---|---|---|---|---|---|
| documents | 1 | report được chấp nhận | 6.274 | 342 | 2.155 |
| facts | 1 | report được chấp nhận | 4.722 | 912 | 2.092 |
| coverage | 1 | **bị trả lại**: `AUTO-2.1: quote cần 10–300 ký tự có nội dung.`, rồi hết lượt (`turn_cap`) | 25.035 | 0 | — |
| coverage | 2 | thử lại với `retry_note: "turn_cap AUTO-2.1: quote cần 10–300 ký tự có nội dung."`, report được chấp nhận | 17.145 | 1.665 | 7.009 |

Agent con trả **kết quả nén kèm bằng chứng**: tổng ~2,9k ký tự quay về supervisor, trong khi 53k token được tiêu bên trong các worker. Supervisor không bao giờ thấy context của worker, chỉ thấy report đã được kiểm.

## Kiểm bằng test

`test/multi.test.mjs`: bản giao việc đúng schema và có đủ trường; tool ngoài bản giao bị từ chối; id bị ghim; report không có bằng chứng bị trả lại; thử lại đúng 1 lần với bản giao việc đã sửa; worker hỏng sau lần thử lại → người xem.

Ở mức phiên agent (M01), cùng mẫu bản giao việc được dùng cho 3 phiên Claude song song: mục tiêu, thư mục duy nhất, đúng một file sở hữu, ngoài phạm vi, tài liệu cần đọc, cách kiểm, ngân sách lượt tool, điều kiện dừng, mẫu báo cáo. Xem `evals/m01-sessions/README.md`.

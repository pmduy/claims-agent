# AG04 / PE11 — tool shaping for the agent (bằng chứng)

> One tool per user intent, paginated or truncated output with readable identifiers, an idempotency key on every write, and only the tools the task needs.

| Yêu cầu | Trong claims-db ([src/mcp/server.mjs](../../src/mcp/server.mjs)) | Kiểm bằng |
|---|---|---|
| **Một tool cho một ý định** | 7 tool, mỗi tool một việc của người dùng: tìm hồ sơ (`search_claims`), xem một hồ sơ (`get_claim`), tra điều khoản (`search_policy_clauses`), kiểm giấy tờ (`check_documents`), ghi tuyến (`update_claim_status`), xin bổ sung (`request_documents`), duyệt chi (`approve_payout`). Không có tool "làm mọi thứ" hay tool CRUD chung | T01 lint ([LINT.md](../t01-tool-design/LINT.md)); T04: tool đọc chọn đúng 60/60 ([README](../t04-tool-selection/README.md)) |
| **Phân trang** | `search_claims`: `limit` 1–10, trả `next_cursor` (`offset:10`); cursor sai → lỗi chỉ cách dùng | `test/mcp.test.mjs` "pagination returns readable ids and a next_cursor"; [ERRORS.md](../t01-tool-design/ERRORS.md) |
| **Cắt bớt + id đọc được** | Mô tả khách cắt ở 1.500 ký tự, điều khoản ở 800, kèm lời chỉ tới resource `claim://<id>` để đọc đủ. Id là `CLM-002`, `POL-AUTO-001`, `AUTO-1.2` — không phải UUID | `truncate()` trong server.mjs; [CLIENT-LOG.md](../t02-mcp/CLIENT-LOG.md) |
| **Idempotency key trên mọi lần ghi** | `update_claim_status`, `request_documents`, `approve_payout` đều bắt buộc `idempotency_key` (≥ 8 ký tự, dạng `<run>:<claim>:<hành động>`). Cùng key + cùng tham số → trả kết quả cũ, không ghi lần hai; cùng key + tham số khác → từ chối | `test/mcp.test.mjs` "idempotency: same key replays, different args refused, history written once"; AG03 run log: model tự đặt key theo mẫu |
| **Chỉ tool cần cho việc** | Danh sách tool theo role: `triage_agent` 6 tool (không có `approve_payout`), `auditor` 4 tool chỉ đọc, `adjuster` 7. Scope `auto`/`health` thu hẹp thêm theo sản phẩm | `test/mcp.test.mjs` "each role lists only the tools it needs", "auditor has no write tools at all"; T03 [RUN-LOG.md](../t03-denied/RUN-LOG.md) |
| Annotation cho host | `readOnlyHint` trên 4 tool đọc, `destructiveHint`/`idempotentHint` trên tool ghi; host dùng để quyết định hỏi quyền | `test/mcp.test.mjs` "read tools declare readOnlyHint, writes do not" |

Chạy: `npm test` (không cần API).

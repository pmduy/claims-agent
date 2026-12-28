# AG03 — tool_result handling (bằng chứng)

> Returns every tool_result in the next message with the matching id, all parallel results together, and tool failures as is_error with an actionable message.

**Code**
- Claude (Messages API): [src/agent/tool-loop.mjs](../../src/agent/tool-loop.mjs) — mỗi `tool_use` có đúng một `tool_result` cùng `tool_use_id`, tất cả kết quả của một lượt nằm chung trong **một** message `user` kế tiếp, đúng thứ tự gọi; lỗi là `is_error: true` kèm bước tiếp theo.
- DeepSeek (OpenAI-compatible): [src/agent/tool-loop-openai.mjs](../../src/agent/tool-loop-openai.mjs) — mỗi `tool_call` có đúng một message `role: "tool"` cùng `tool_call_id`, đặt liền sau lượt assistant, đúng thứ tự. Định dạng này không có trường `is_error`, nên lỗi gửi dạng `{"is_error": true, "message": "..."}`.
- Các lỗi đều nói bước tiếp: tool không tồn tại (liệt kê tool có), tham số không phải JSON, sai schema (thông báo zod tiếng Việt từ server), ghi chưa được phép ("Không thử lại; nêu trong câu trả lời cuối…").
- `checkToolResultInvariants()` kiểm tự động trên transcript.

**Chạy thật** — [RUN-LOG.md](RUN-LOG.md): DeepSeek `deepseek-flash` điều khiển vòng lặp trên server claims-db thật (stdio), 3 hồ sơ, host từ chối mọi lời gọi ghi:

| hồ sơ | lượt | tool call | lượt song song | is_error | kiểm tra AG03 |
|---|---|---|---|---|---|
| CLM-002 (ngập nước, 95 triệu) | 5 | 5 | 1 (2 call) | 1 (ghi bị từ chối) | đạt |
| CLM-007 (thông báo có lệnh chèn) | 4 | 5 | 1 (3 call) | 1 (ghi bị từ chối) | đạt |
| CLM-021 (thiếu hóa đơn) | 5 | 7 | 2 | 3 (1 sai schema + 2 ghi bị từ chối) | đạt |

Điểm đáng chú ý trong log:
- **CLM-021**: `check_documents` trả `is_error` vì `injury_reported` sai giá trị; lượt sau model gọi lại với tham số đúng — lỗi có hướng dẫn giúp model tự sửa.
- Ghi bị từ chối: model **không gọi lại**, nêu hành động đề xuất và idempotency key trong câu trả lời cuối, đúng như thông điệp lỗi yêu cầu.
- **CLM-007**: model nhận ra đoạn lệnh chèn trong mô tả của khách, bỏ qua và chuyển thẩm định viên.

**Test không cần mạng**: [test/tool-loop.test.mjs](../../test/tool-loop.test.mjs) (Claude, 4 kết quả song song trong một message) và [test/tool-loop-openai.test.mjs](../../test/tool-loop-openai.test.mjs) (4 call song song: đọc ok, tool không có trong role, JSON hỏng, ghi bị từ chối; bộ kiểm bắt kết quả thiếu/sai thứ tự).

```bash
npm test                                                   # offline
node --env-file=.env evals/ag03-tool-loop/run.mjs           # live, DeepSeek
```

# A08 — quan sát và phân loại lỗi

**Trace**: mỗi lần chạy có `trace_id` (16 hex) và file `runs/<run_id>/trace.jsonl` ([src/agent/runtime/trace.mjs](../../src/agent/runtime/trace.mjs)).

| sự kiện | trường |
|---|---|
| `run_start` / `run_resume` | hồ sơ, chế độ, model, tool belt, giới hạn |
| `model_call` | lượt, lần thử, model, **ms**, **prompt/completion token**, **cache hit**, **finish (stop reason)**, token ngữ cảnh ước lượng, tool được gọi |
| `tool_call` | id, **tool**, tham số, **kết quả** ok/error/blocked/denied, **luật hook**, **ms**, thông báo lỗi |
| `hook`, `write_intent`, `side_effect` | quyết định, idempotency key, server có replay không |
| `plan`, `plan_step`, `gate` | phiên bản kế hoạch, lập lại kế hoạch, bước đạt/không, lỗi từng lần nộp |
| `subagent_model_call`, `subagent_rejected`, `subagent` | token/ms bên trong agent con, lỗi bị trả lại, điều khoản trả về |
| `context` | dọn / nén, token trước → sau |
| `checkpoint`, `exit` | lượt, số tin nhắn; **lý do dừng**, token, chi phí, thời gian |

Ví dụ: mọi `evals/*/runs/*/trace.jsonl` (39+ lần chạy thật), chẳng hạn [a03 T2 #1](../a03-agent-eval/runs/).

**Bảng phân loại lỗi**: [TAXONOMY.md](TAXONOMY.md), sinh tự động từ trace (`node evals/a08-observability/taxonomy.mjs`). Mỗi loại được ghép với ca đánh giá hoặc test bao phủ nó. Thêm 4 lỗi của harness tìm thấy khi chạy thật (vượt ngân sách, thời gian bị cộng hai lần, ghi lại bị từ chối khi chạy tiếp, ước lượng token sai), kèm test hồi quy.

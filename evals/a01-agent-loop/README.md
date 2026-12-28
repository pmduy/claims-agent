# A01 / AG02 — vòng lặp agent có giới hạn

Code: [src/agent/runtime/agent.mjs](../../src/agent/runtime/agent.mjs) (phần `// ---- the loop`). Giới hạn trong [config/agent.json](../../config/agent.json), ghi đè được bằng cờ CLI.

## Các lối ra, đều nằm trong code

| exit | khi nào | kiểm ở đâu |
|---|---|---|
| `finished` | `submit_triage` qua cổng hoàn thành | sau lượt tool |
| `step_cap` | số lượt ≥ `maxTurns` (14) | đầu mỗi lượt |
| `token_budget` | tổng token (agent chính + agent con) ≥ `maxTokens` (150k) | đầu mỗi lượt; agent con nhận số token còn lại |
| `cost_budget` | chi phí ước tính ≥ `maxCostUsd` ($0,05) | đầu mỗi lượt |
| `time_limit` | thời gian ≥ `maxSeconds` (240 s) | đầu mỗi lượt; timeout của mỗi lời gọi = thời gian còn lại; agent con nhận deadline |
| `no_progress` | `noProgressTurns` (3) lượt liền không có gì mới: không có lời gọi thành công mới, không xong bước, không đổi kế hoạch | sau mỗi lượt |
| `escalated` | agent gọi `escalate_to_human`, hoặc gate trả lại 3 lần, hoặc model dừng mà không nộp quá 3 lần | đường chuyển cho người |

## Từng stop reason của model

| `finish_reason` | xử lý |
|---|---|
| `tool_calls` | chạy tool, trả kết quả |
| `stop` (không gọi tool) | nhắc nộp `submit_triage`; quá 3 lần → `escalated` |
| `length` | không có tool: nhắc ngắn gọn một lần, lần hai → `max_tokens`; có tool: tham số hỏng được trả lỗi từng lời gọi |
| `content_filter` | → `content_filter` |
| `insufficient_system_resource` | → `api_error` |
| khác | → `unknown_stop_reason` (không bỏ qua im lặng) |
| lỗi API 401/402/403, thiếu key | → `auth_or_billing` ngay |
| timeout / mạng / 5xx | thử lại 1 lần, rồi → `api_error` (hoặc `time_limit` nếu đã hết giờ) |

Mỗi exit ghi vào `trace.jsonl` (sự kiện `exit`) và `state.json`.

## Log thật: [LIMITS-LOG.md](LIMITS-LOG.md)

| lần chạy | exit | lượt | token | thời gian |
|---|---|---|---|---|
| CLM-004 mặc định | `finished` (gate trả lại 1 lần vì trích `AUTO-1.1(e)`, agent sửa) | 13 | 103 810 | 30,0 s |
| CLM-002 `--max-turns 3` | `step_cap` | 3 | 28 754 | 10,9 s |
| CLM-021 `--max-tokens 12000` | `token_budget` | 2 | 16 483 | 6,4 s |
| CLM-005 `--max-seconds 12` | `time_limit` | 3 | 28 924 | 12,0 s |

Ngân sách token có thể vượt một chút: lượt thứ 2 có 2 agent con chạy song song, mỗi agent con được phép dùng phần token còn lại. Mức vượt không quá các lời gọi đang chạy dở trong lượt đó. Lần chạy đầu, trước khi sửa, đã vượt nhiều hơn (22 751 token, 23 s) vì agent con chưa nhận giới hạn của lần chạy cha. Lỗi và cách sửa ghi trong [A08](../a08-observability/TAXONOMY.md). Trace của các lần chạy trước khi sửa nằm trong [runs-before-fix/](runs-before-fix/).

Test offline cho mọi exit và stop reason: `test/agent-runtime.test.mjs` ("exits…", "no-progress…", "stop reasons…", "model stops without submitting…").

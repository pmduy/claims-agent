# Agent phân loại hồ sơ (module G4)

Code: [src/agent/runtime/](../src/agent/runtime/) · CLI: `npm run agent:run -- CLM-002` (cần `DEEPSEEK_API_KEY` trong `.env`) · cấu hình: [config/agent.json](../config/agent.json) · test offline: `npm test` (`test/agent-runtime.test.mjs`).

```
            ┌───────────────────────── host (agent.mjs) ─────────────────────────┐
 task ──▶   │ budgets ─▶ model call ─▶ stop reason ─▶ tool calls ─▶ results ─▶   │
            │   ▲         (DeepSeek)                  │  PreToolUse hooks        │
            │   │                                     │  host tools: plan, gate, │
            │   │                                     │  memory, research_policy ─┼─▶ agent con (ngữ cảnh riêng)
            │   │                                     ▼  MCP tools (stdio) ──────┼─▶ claims-db server
            │   └── checkpoint ◀── context mgmt ◀── progress check                │
            └──────────────────────────────────────────────────────────────────────┘
 exits: finished · step_cap · token_budget · cost_budget · time_limit · no_progress · escalated · max_tokens · content_filter · auth_or_billing · api_error · unknown_stop_reason
```

| file | việc |
|---|---|
| `agent.mjs` | vòng lặp, giới hạn, stop reason, gọi tool, tiến độ |
| `plan.mjs` | kế hoạch có kiểu, `done_when`, lập lại kế hoạch |
| `hooks.mjs` | luật bắt buộc trước mỗi lời gọi tool, idempotency key |
| `gate.mjs` | cổng hoàn thành: kiểm bằng code + read-back, giới hạn 3 vòng sửa |
| `context.mjs` | dọn kết quả tool cũ, nén ngữ cảnh, tiền tố ổn định |
| `memory.mjs` | bộ nhớ dài hạn theo tenant |
| `subagent.mjs` | agent con `research_policy` và phần kiểm output của nó |
| `checkpoint.mjs` | `state.json` sau mỗi lượt, `write-ahead.json` trước mỗi lần ghi |
| `trace.mjs` | `trace.jsonl` theo `trace_id` |

## AG01 — mức tự chủ và vì sao dùng agent

**Mức tự chủ: L3 có giới hạn** (thang L0 hỗ trợ → L1 gợi ý → L2 làm khi được duyệt → L3 tự làm trong rào chắn, người xử lý ngoại lệ → L4 chạy nền).

| hành động | mức | ai quyết |
|---|---|---|
| đọc hồ sơ, kiểm giấy tờ, tra điều khoản | L3 | agent |
| ghi tuyến phân loại (`update_claim_status`) — nội bộ, đổi lại được | L3 | agent, qua hook + gate; chế độ `plan` hạ xuống L2 (chỉ đề xuất) |
| gửi yêu cầu bổ sung cho khách (`request_documents`) — khách nhìn thấy | L2 | người duyệt từng lần |
| duyệt chi (`approve_payout`) — không đảo ngược | L0 | chỉ người; agent không có tool, hook chặn |

Không lên L4: mỗi lần chạy do người hoặc hàng đợi giao một hồ sơ; chưa có pass^k trên tập lớn để bỏ người khỏi vòng.

**Vì sao agent tốt hơn quy trình cố định cho việc này.** Quy trình cố định (`src/lib/triage.mjs`: trích xuất → đánh giá điều khoản → định tuyến bằng code) chạy một lượt, không tự lấy thêm thông tin. Hồ sơ khác nhau cần đường đi khác nhau: tuỳ loại sự việc mà cần giấy tờ khác nhau, có hồ sơ phải tra cả phạm vi lẫn loại trừ, có hồ sơ thiếu số tiền, và có lệnh chèn trong mô tả. Agent chọn bước theo hồ sơ và sửa khi tool báo lỗi, ví dụ `check_documents` sai tham số. Nó cũng làm luôn việc ghi tuyến và soạn yêu cầu. Trên cùng 8 hồ sơ ([A03](../evals/a03-agent-eval/RESULTS.md)):

| | quy trình cố định (DeepSeek flash + v4-pro) | agent (flash) |
|---|---|---|
| đúng tuyến | 6/8 (sai CLM-001, CLM-018: thiếu căn cứ → xin thêm giấy tờ) | 8/8, cả 3/3 lần mỗi hồ sơ (pass^3 100%) |
| thời gian / hồ sơ | ~53 s (v4-pro suy luận) | ~21 s |
| token / hồ sơ | ~4–6k | ~61k (83% là tiền tố cache) |
| ghi kết quả, soạn yêu cầu | không | có, qua hook và người duyệt |

Cái giá: agent tốn khoảng 10 lần token và có nhiều đường đi hơn để kiểm. Hồ sơ đơn giản, ít rủi ro vẫn có thể chạy quy trình cố định. Agent đáng dùng khi hồ sơ cần điều tra nhiều bước.

## Bằng chứng theo mục DoD

| mục | nơi |
|---|---|
| A01 / AG02 vòng lặp có giới hạn, mọi stop reason | [evals/a01-agent-loop/](../evals/a01-agent-loop/README.md) |
| A02 / A05 / AG09 kế hoạch + checkpoint, chạy tiếp, idempotency | [evals/a02-resume/](../evals/a02-resume/README.md) |
| A03 đánh giá pass@k / pass^k | [evals/a03-agent-eval/](../evals/a03-agent-eval/RESULTS.md) |
| A04 runtime, tool belt, chế độ plan/execute | [evals/a04-runtime/](../evals/a04-runtime/README.md) |
| A05 / AG05 ngân sách ngữ cảnh | [evals/a05-context/](../evals/a05-context/README.md) |
| A06 hook, quyền, người duyệt, cổng hoàn thành | [evals/a06-guardrails/](../evals/a06-guardrails/README.md) |
| A07 agent con | [evals/a07-subagent/](../evals/a07-subagent/SUBAGENT-LOG.md) |
| A08 trace + phân loại lỗi | [evals/a08-observability/](../evals/a08-observability/TAXONOMY.md) |
| AG06 kế hoạch có kiểu, lập lại kế hoạch | [evals/ag06-plan/](../evals/ag06-plan/README.md) |
| AG07 kiểm tất định trước, tối đa 3 vòng sửa | [evals/ag07-verify/](../evals/ag07-verify/README.md) |
| AG08 bộ nhớ dài hạn | [evals/ag08-memory/](../evals/ag08-memory/README.md) |

Mô phỏng trực quan để học: [docs/agent-sim.html](agent-sim.html).

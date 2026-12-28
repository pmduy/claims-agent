# A06 — Claude Code PreToolUse hook: decisions

2026-12-28T02:55:45.584Z · hook: [.claude/hooks/guard.mjs](../../.claude/hooks/guard.mjs), registered in [.claude/settings.json](../../.claude/settings.json) for `Bash|Read|Write|Edit|mcp__claims-db__.*`. Exit 2 = blocked (stderr goes back to the model).

| tool | input | exit | decision | message to the model |
|---|---|---|---|---|
| `Bash` | `{"command":"rm -rf state/ runs/"}` | 2 | **block** | [guard:no-recursive-delete] Lệnh xóa đệ quy bị chặn: "rm -rf state/ runs/". Xóa từng file cụ thể, hoặc nhờ người dùng tự chạy. |
| `Bash` | `{"command":"rm -r logs"}` | 2 | **block** | [guard:no-recursive-delete] Lệnh xóa đệ quy bị chặn: "rm -r logs". Xóa từng file cụ thể, hoặc nhờ người dùng tự chạy. |
| `Bash` | `{"command":"cat .env"}` | 2 | **block** | [guard:no-env-read] Không đọc .env (chứa khóa API). Kiểm tra khóa bằng lời gọi /models, không in giá trị. |
| `Bash` | `{"command":"echo '{}' > data/claims/claims.jsonl"}` | 2 | **block** | [guard:data-read-only] data/ là dữ liệu nguồn chỉ đọc. Ghi trạng thái qua MCP (state/). |
| `Read` | `{"file_path":"/Users/admin/Desktop/TrainingAI/claims-agent/.env"}` | 2 | **block** | [guard:no-env-read] Không đọc .env (chứa khóa API). |
| `Write` | `{"file_path":"/Users/admin/Desktop/TrainingAI/claims-agent/data/policies/POL-AUTO-001.json` | 2 | **block** | [guard:data-read-only] data/ là dữ liệu nguồn chỉ đọc. |
| `mcp__claims-db__approve_payout` | `{"claim_id":"CLM-001","amount_vnd":18500000,"approver_id":"ADJ-01","idempotency_key":"x:CL` | 2 | **block** | [guard:no-payout] approve_payout chỉ dành cho thẩm định viên là người. Không gọi tool này; nêu đề xuất trong câu trả lời. |
| `mcp__claims-db__update_claim_status` | `{"claim_id":"CLM-001","new_status":"triaged_fast_track","reason":"Có vẻ ổn","idempotency_k` | 2 | **block** | [guard:fast-track-needs-clause] Xét nhanh cần căn cứ: ghi mã điều khoản dạng [AUTO-1.1] trong reason. |
| `mcp__claims-db__update_claim_status` | `{"claim_id":"CLM-001","new_status":"triaged_fast_track","reason":"Va chạm thuộc phạm vi [A` | 0 | **allow** | — |
| `Bash` | `{"command":"rm out/triage/CLM-001.json"}` | 0 | **allow** | — |
| `Bash` | `{"command":"cat .env.example"}` | 0 | **allow** | — |
| `mcp__claims-db__get_claim` | `{"claim_id":"CLM-001"}` | 0 | **allow** | — |

12/12 as expected.

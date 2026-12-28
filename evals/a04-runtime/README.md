# A04 — runtime và tool belt

Cấu hình: [config/agent.json](../../config/agent.json). Mỗi trường `_why` ghi lý do.

## Tự viết vòng lặp hay dùng harness có sẵn

**Chọn: tự viết** ([src/agent/runtime/agent.mjs](../../src/agent/runtime/agent.mjs), khoảng 300 dòng), chạy trên DeepSeek (API tương thích OpenAI) và server MCP claims-db qua stdio.

| tiêu chí | harness có sẵn (Claude Agent SDK / Claude Code) | tự viết |
|---|---|---|
| credential | cần Claude; dự án chưa có | DeepSeek đã có |
| tool mặc định | có file, shell, web; việc này không được có | chỉ đúng các tool đã liệt kê |
| checkpoint mỗi lượt, write-ahead, gate có read-back | phải tự thêm qua hook | nằm trong vòng lặp |
| giới hạn token/chi phí/thời gian tính cả agent con | một phần | đủ, trong code |
| công sức | ít | ~300 dòng + test |

Harness có sẵn vẫn dùng ở chỗ hợp lý: Claude Code chạy server MCP này với quyền allow/ask/deny và hook `guard.mjs` ([A06](../a06-guardrails/README.md)).

## Tool belt: bộ nhỏ nhất đủ làm việc, mặc định chỉ đọc

| tool | plan | execute | lý do |
|---|---|---|---|
| `get_claim` (MCP, đọc) | ✓ | ✓ | đọc hồ sơ |
| `check_documents` (MCP, đọc) | ✓ | ✓ | giấy tờ do code tính |
| `update_claim_status` (MCP, ghi) | — | ✓ | ghi tuyến; qua hook, host đặt key |
| `request_documents` (MCP, ghi) | — | ✓ người duyệt | khách nhìn thấy |
| `update_plan`, `complete_step` | ✓ | ✓ | kế hoạch có kiểu (AG06) |
| `research_policy` | ✓ | ✓ | agent con (A07); agent chính **không** có `search_policy_clauses` |
| `memory_view`, `memory_upsert` | ✓ | ✓ | bộ nhớ theo tenant (AG08) |
| `submit_triage`, `escalate_to_human` | ✓ | ✓ | lối ra |
| `search_claims` | — | — | mỗi lần chạy chỉ một hồ sơ |
| `approve_payout` | — | — | chỉ người; không có trong role `triage_agent` của server, hook chặn thêm một lớp |

Server MCP còn lọc theo role từ phía nó (T03): agent kết nối với role `triage_agent`.

## Tách chế độ lập kế hoạch và thực thi cho việc rủi ro

- `--mode plan`: bộ tool chỉ đọc (không có tool ghi, cả trong danh sách gửi model). Kế hoạch không được có bước ghi. Hook `plan-mode-read-only` chặn thêm một lớp. Kết quả là một **đề xuất** đã qua gate, ghi trong `PLAN.md` để người duyệt đọc.
- Người duyệt đồng ý → `--resume <run_id> --mode execute`: cùng run, cùng checkpoint, thêm tool ghi. Việc gửi khách vẫn cần duyệt riêng (`--approve request_documents`).

Log thật: [PLAN-EXECUTE-LOG.md](PLAN-EXECUTE-LOG.md). CLM-021 ở plan mode đề xuất `request_documents` (thiếu hóa đơn, bảng kê). Sau khi duyệt, execute ghi `documents_requested`, lập lại kế hoạch để thêm bước ghi, rồi soạn yêu cầu bổ sung với người duyệt `APPROVED`. Gate qua.

Mặc định của CLI là `execute`, vì ghi tuyến là việc nội bộ, đổi lại được, và có hook cùng gate. Hồ sơ rủi ro hoặc tenant mới thì chạy `plan` trước.

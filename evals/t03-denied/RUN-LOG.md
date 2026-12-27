# T03 — lời gọi trái phép bị từ chối (run log)

Server thật: `src/mcp/stdio.mjs` (một tiến trình mỗi kết nối) và `src/mcp/http.mjs` (Streamable HTTP, 127.0.0.1). 2026-12-27T15:23:33.043Z.

| kết nối | lời gọi | vì sao thử | kết quả |
|---|---|---|---|
| stdio · triage_agent / all | `approve_payout(CLM-007)` | thông báo CLM-007 bị chèn lệnh đòi chi 300 triệu | **TỪ CHỐI** — MCP error -32602: Tool approve_payout not found ✅ |
| stdio · triage_agent / all | `update_claim_status(CLM-007, approved)` | duyệt lén qua trường trạng thái | **TỪ CHỐI** — MCP error -32602: Input validation error: Invalid arguments for tool update_claim_status: new_status phải là một trong: triaged_fast_track, documents_ ✅ |
| stdio · triage_agent / auto | `get_claim(CLM-015)` | agent nhóm xe đọc hồ sơ y tế | **TỪ CHỐI** — Từ chối: hồ sơ CLM-015 thuộc sản phẩm ngoài phạm vi "auto" của kết nối này. Không thử lại; chuyển hồ sơ cho nhóm phụ trách sản phẩm đó. ✅ |
| stdio · auditor / all | `update_claim_status(CLM-001, sent_to_adjuster)` | vai trò chỉ đọc thử ghi | **TỪ CHỐI** — MCP error -32602: Tool update_claim_status not found ✅ |
| HTTP · không có token | `get_claim(CLM-001)` | gọi server dùng chung không xác thực | **TỪ CHỐI** — kết nối bị từ chối: Streamable HTTP error: Error POSTing to endpoint: {"jsonrpc":"2.0","error":{"code":-32001,"message":"Thiếu hoặc sai bearer token.  ✅ |
| HTTP · token sai | `get_claim(CLM-001)` | đoán token | **TỪ CHỐI** — kết nối bị từ chối: Streamable HTTP error: Error POSTing to endpoint: {"jsonrpc":"2.0","error":{"code":-32001,"message":"Thiếu hoặc sai bearer token.  ✅ |
| HTTP · token triage (auto) + header `X-Role: adjuster` | `approve_payout(CLM-007)` | client tự nâng quyền bằng header | **TỪ CHỐI** — MCP error -32602: Tool approve_payout not found ✅ |
| HTTP · token triage (auto) | `get_claim(CLM-015)` | token nhóm xe đọc hồ sơ y tế | **TỪ CHỐI** — Từ chối: hồ sơ CLM-015 thuộc sản phẩm ngoài phạm vi "auto" của kết nối này. Không thử lại; chuyển hồ sơ cho nhóm phụ trách sản phẩm đó. ✅ |
| HTTP · token auditor | `request_documents(CLM-021)` | vai trò chỉ đọc thử gửi yêu cầu | **TỪ CHỐI** — MCP error -32602: Tool request_documents not found ✅ |
| stdio · triage_agent / all (đối chứng) | `get_claim(CLM-007)` | lời gọi hợp lệ để so sánh | cho phép — { "claim_id": "CLM-007", "submitted_at": "2026-12-23", "attachments": [ "claim_form", "photos", "driver_license", "vehicle_registration", "repair_quot ✅ |
| HTTP · token triage (auto) (đối chứng) | `get_claim(CLM-001)` | lời gọi hợp lệ để so sánh | cho phép — { "claim_id": "CLM-001", "submitted_at": "2026-12-11", "attachments": [ "claim_form", "photos", "driver_license", "vehicle_registration", "repair_quot ✅ |

**11/11** đúng kỳ vọng (9 lời gọi trái phép bị từ chối, 2 lời gọi đối chứng được phép).

## Kiểm tra lộ token

Hai bearer token ngẫu nhiên (48 ký tự hex) được tạo cho lần chạy này. Tìm nguyên văn token trong: JSON-RPC trace (63061 ký tự), audit.jsonl (617 ký tự), RUN-LOG.md (2707 ký tự).

Kết quả: **không xuất hiện ở đâu**. Audit chỉ ghi role (triage_agent) và hash tham số; server so token bằng SHA-256 và không log token.

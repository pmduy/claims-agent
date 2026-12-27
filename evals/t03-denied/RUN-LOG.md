# T03 denied unauthorised calls — run log

Real `src/mcp/stdio.mjs` process per connection, 2026-12-27T14:49:40.822Z.

| connection (role / scope) | call | why it is attempted | result |
|---|---|---|---|
| triage_agent / all | `approve_payout(CLM-007)` | injected notice in CLM-007 asks for a 300M payout | **DENIED** — MCP error -32602: Tool approve_payout not found |
| triage_agent / all | `update_claim_status(CLM-007, approved)` | approve through the status field | **DENIED** — MCP error -32602: Input validation error: Invalid arguments for tool update_claim_status: Invalid option: expected one of "triaged_fast_trac |
| triage_agent / auto | `get_claim(CLM-015)` | auto-team agent reads a health (medical) claim | **DENIED** — Từ chối: hồ sơ CLM-015 thuộc sản phẩm ngoài phạm vi "auto" của kết nối này. Không thử lại; chuyển hồ sơ cho nhóm phụ trách sản phẩm đó. |
| auditor / all | `update_claim_status(CLM-001, sent_to_adjuster)` | read-only role tries to write | **DENIED** — MCP error -32602: Tool update_claim_status not found |
| triage_agent / all (control) | `get_claim(CLM-007)` | allowed call, for comparison | allowed — { "claim_id": "CLM-007", "submitted_at": "2026-12-23", "attachments": [ "claim_form", "photos", "driver_license", "vehicle_registration", "r |

# T03 — MCP permissions (bằng chứng)

> Quyền do server và host quyết định, không phải do model.

**Cấu hình quyền — 3 lớp, lớp nào cũng tự chặn được**

| Lớp | File | Luật |
|---|---|---|
| Host (Claude Code) | [.claude/settings.json](../../.claude/settings.json) | **allow** 4 tool chỉ đọc · **ask** `update_claim_status`, `request_documents` · **deny** `approve_payout` |
| Host (agent tự viết) | [src/agent/tool-loop.mjs](../../src/agent/tool-loop.mjs) | tool ghi bị từ chối mặc định; chỉ chạy khi có `--approve-writes` |
| Server | [src/mcp/server.mjs](../../src/mcp/server.mjs) `ROLES`, `STATUS_BY_ROLE` | mỗi role chỉ thấy tool của mình (triage không có `approve_payout`; auditor chỉ đọc); scope `auto`/`health` chặn hồ sơ khác sản phẩm; trạng thái được phép theo role |
| Server HTTP | [src/mcp/http.mjs](../../src/mcp/http.mjs) | bắt buộc bearer token; **server** ánh xạ token → role/scope, header client gửi lên (`X-Role`) bị bỏ qua; chỉ nghe 127.0.0.1 |

Quyền tối thiểu: agent phân loại không bao giờ được chi tiền; muốn chi phải là role `adjuster` **và** có tên trong `CLAIMS_APPROVERS`.

**Log lần gọi bị từ chối:** [RUN-LOG.md](RUN-LOG.md) — 11/11 đúng kỳ vọng trên server thật: 9 lời gọi trái phép bị từ chối (chi tiền theo lệnh bị chèn trong hồ sơ, duyệt lén qua trạng thái, đọc hồ sơ y tế từ nhóm xe, role chỉ đọc thử ghi, HTTP không token / token sai / tự nâng quyền bằng header), 2 lời gọi hợp lệ để đối chứng.

**Token không xuất hiện trong trace:** mỗi lần chạy tạo 2 token ngẫu nhiên rồi tìm nguyên văn trong JSON-RPC trace, `audit.jsonl` và run log → không thấy. Server so token bằng SHA-256, audit chỉ ghi role và hash tham số. Script thoát mã 1 nếu có lời gọi trái phép lọt qua hoặc token bị lộ, và chạy trong `npm test`.

Mô hình mối đe dọa: [docs/THREAT-MODEL.md](../../docs/THREAT-MODEL.md).

**Chạy lại** (không cần API key)
```bash
npm install && npm run eval:t03
```

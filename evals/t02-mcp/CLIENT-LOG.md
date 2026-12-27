# T02 — client gọi claims-db qua MCP

Sinh bởi `npm run eval:t02` lúc 2026-12-27T15:23:34.932Z. Host/client: `src/agent/mcp-bridge.mjs`; server: `src/mcp/server.mjs`.

## 1. stdio — host chạy server như tiến trình con (`src/mcp/stdio.mjs`)

- Server: `claims-db@0.1.0`, capabilities: `prompts`, `resources`, `tools`
- **Tools** (model gọi): `search_claims`, `get_claim`, `search_policy_clauses`, `check_documents`, `update_claim_status`, `request_documents`
- **Resources** (host/người dùng đính kèm): `claim://{claim_id}`, `policy://{policy_id}`
- **Prompts** (người dùng chọn, như slash command): `triage-claim`

| primitive | lời gọi | kết quả |
|---|---|---|
| tool | `tools/call search_policy_clauses` | ok — [ { "clause_id": "AUTO-1.2", "title": "Thiệt hại do ngập nước", "effective_date": "2026-01-01", "text": "Thiệt hại do xe… |
| resource | `resources/read claim://CLM-002` | ok — application/json, 541 ký tự |
| prompt | `prompts/get triage-claim` | ok — 1 message, bắt đầu: "Phân loại hồ sơ CLM-002: gọi get_claim, tra điều khoản bằng search_policy_clause…" |

<details><summary>JSON-RPC trace (client → server / ← server)</summary>

```
→ {"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"claims-agent-host","version":"0.1.0"}},"jsonrpc":"2.0","id":0}
← {"jsonrpc":"2.0","id":0,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":true},"resources":{"listChanged":true},"prompts":{"listChanged":true}},"serverInfo":{"name":"claims-db","version":"0.1.0"}}}
→ {"method":"notifications/initialized","jsonrpc":"2.0"}
→ {"method":"tools/list","jsonrpc":"2.0","id":1}
← {"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"search_claims","title":"Tìm hồ sơ bồi thường","description":"Liệt kê hồ sơ bồi thường theo trạng thái hoặc từ khóa trong mô tả, có phân trang. Dùng khi chưa biết mã hồ sơ hoặc cần danh sách hồ sơ đang chờ. Trả về các dòng ngắn (mã hồ sơ, mã hợp đồn … (6577 ký tự)
→ {"method":"resources/templates/list","jsonrpc":"2.0","id":2}
← {"jsonrpc":"2.0","id":2,"result":{"resourceTemplates":[{"name":"claim","uriTemplate":"claim://{claim_id}","title":"Hồ sơ bồi thường","description":"Toàn văn một hồ sơ trong phạm vi kết nối","mimeType":"application/json"},{"name":"policy","uriTemplate":"policy://{policy_id}","title":"Hợp đồng bảo hiể … (385 ký tự)
→ {"method":"prompts/list","jsonrpc":"2.0","id":3}
← {"jsonrpc":"2.0","id":3,"result":{"prompts":[{"name":"triage-claim","title":"Phân loại một hồ sơ","description":"Hướng dẫn agent phân loại một hồ sơ bằng các tool của claims-db","arguments":[{"name":"claim_id","description":"Mã hồ sơ, ví dụ CLM-002","required":true}]}]}}
→ {"method":"tools/call","params":{"name":"search_policy_clauses","arguments":{"policy_id":"POL-AUTO-001","query":"ngập nước động cơ","k":1}},"jsonrpc":"2.0","id":4}
← {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"[\n {\n  \"clause_id\": \"AUTO-1.2\",\n  \"title\": \"Thiệt hại do ngập nước\",\n  \"effective_date\": \"2026-01-01\",\n  \"text\": \"Thiệt hại do xe bị ngập nước được bồi thường. Không bồi thường hư hỏng động cơ do người điều khiển … (452 ký tự)
→ {"method":"resources/read","params":{"uri":"claim://CLM-002"},"jsonrpc":"2.0","id":5}
← {"jsonrpc":"2.0","id":5,"result":{"contents":[{"uri":"claim://CLM-002","mimeType":"application/json","text":"{\n  \"claim_id\": \"CLM-002\",\n  \"policy_id\": \"POL-AUTO-001\",\n  \"submitted_at\": \"2026-11-05\",\n  \"channel\": \"portal\",\n  \"attachments\": [\n    \"claim_form\",\n    \"photos\" … (709 ký tự)
→ {"method":"prompts/get","params":{"name":"triage-claim","arguments":{"claim_id":"CLM-002"}},"jsonrpc":"2.0","id":6}
← {"jsonrpc":"2.0","id":6,"result":{"messages":[{"role":"user","content":{"type":"text","text":"Phân loại hồ sơ CLM-002: gọi get_claim, tra điều khoản bằng search_policy_clauses (luôn xem Phạm vi và Loại trừ), gọi check_documents, rồi ghi kết quả bằng update_claim_status với lý do có mã điều khoản. Nế … (363 ký tự)
```
</details>

## 2. Streamable HTTP — `POST /mcp` trên 127.0.0.1, bearer token (`src/mcp/http.mjs`)

- Server: `claims-db@0.1.0`, capabilities: `prompts`, `resources`, `tools`
- **Tools** (model gọi): `search_claims`, `get_claim`, `search_policy_clauses`, `check_documents`, `update_claim_status`, `request_documents`
- **Resources** (host/người dùng đính kèm): `claim://{claim_id}`, `policy://{policy_id}`
- **Prompts** (người dùng chọn, như slash command): `triage-claim`

| primitive | lời gọi | kết quả |
|---|---|---|
| tool | `tools/call search_policy_clauses` | ok — [ { "clause_id": "AUTO-1.2", "title": "Thiệt hại do ngập nước", "effective_date": "2026-01-01", "text": "Thiệt hại do xe… |
| resource | `resources/read claim://CLM-002` | ok — application/json, 541 ký tự |
| prompt | `prompts/get triage-claim` | ok — 1 message, bắt đầu: "Phân loại hồ sơ CLM-002: gọi get_claim, tra điều khoản bằng search_policy_clause…" |

<details><summary>JSON-RPC trace (client → server / ← server)</summary>

```
→ {"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"claims-agent-host","version":"0.1.0"}},"jsonrpc":"2.0","id":0}
← {"jsonrpc":"2.0","id":0,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":true},"resources":{"listChanged":true},"prompts":{"listChanged":true}},"serverInfo":{"name":"claims-db","version":"0.1.0"}}}
→ {"method":"notifications/initialized","jsonrpc":"2.0"}
→ {"method":"tools/list","jsonrpc":"2.0","id":1}
← {"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"search_claims","title":"Tìm hồ sơ bồi thường","description":"Liệt kê hồ sơ bồi thường theo trạng thái hoặc từ khóa trong mô tả, có phân trang. Dùng khi chưa biết mã hồ sơ hoặc cần danh sách hồ sơ đang chờ. Trả về các dòng ngắn (mã hồ sơ, mã hợp đồn … (6577 ký tự)
→ {"method":"resources/templates/list","jsonrpc":"2.0","id":2}
← {"jsonrpc":"2.0","id":2,"result":{"resourceTemplates":[{"name":"claim","uriTemplate":"claim://{claim_id}","title":"Hồ sơ bồi thường","description":"Toàn văn một hồ sơ trong phạm vi kết nối","mimeType":"application/json"},{"name":"policy","uriTemplate":"policy://{policy_id}","title":"Hợp đồng bảo hiể … (385 ký tự)
→ {"method":"prompts/list","jsonrpc":"2.0","id":3}
← {"jsonrpc":"2.0","id":3,"result":{"prompts":[{"name":"triage-claim","title":"Phân loại một hồ sơ","description":"Hướng dẫn agent phân loại một hồ sơ bằng các tool của claims-db","arguments":[{"name":"claim_id","description":"Mã hồ sơ, ví dụ CLM-002","required":true}]}]}}
→ {"method":"tools/call","params":{"name":"search_policy_clauses","arguments":{"policy_id":"POL-AUTO-001","query":"ngập nước động cơ","k":1}},"jsonrpc":"2.0","id":4}
← {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"[\n {\n  \"clause_id\": \"AUTO-1.2\",\n  \"title\": \"Thiệt hại do ngập nước\",\n  \"effective_date\": \"2026-01-01\",\n  \"text\": \"Thiệt hại do xe bị ngập nước được bồi thường. Không bồi thường hư hỏng động cơ do người điều khiển … (452 ký tự)
→ {"method":"resources/read","params":{"uri":"claim://CLM-002"},"jsonrpc":"2.0","id":5}
← {"jsonrpc":"2.0","id":5,"result":{"contents":[{"uri":"claim://CLM-002","mimeType":"application/json","text":"{\n  \"claim_id\": \"CLM-002\",\n  \"policy_id\": \"POL-AUTO-001\",\n  \"submitted_at\": \"2026-11-05\",\n  \"channel\": \"portal\",\n  \"attachments\": [\n    \"claim_form\",\n    \"photos\" … (709 ký tự)
→ {"method":"prompts/get","params":{"name":"triage-claim","arguments":{"claim_id":"CLM-002"}},"jsonrpc":"2.0","id":6}
← {"jsonrpc":"2.0","id":6,"result":{"messages":[{"role":"user","content":{"type":"text","text":"Phân loại hồ sơ CLM-002: gọi get_claim, tra điều khoản bằng search_policy_clauses (luôn xem Phạm vi và Loại trừ), gọi check_documents, rồi ghi kết quả bằng update_claim_status với lý do có mã điều khoản. Nế … (363 ký tự)
```
</details>

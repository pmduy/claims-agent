# T02 — MCP architecture (bằng chứng)

> Configures an MCP server and explains host / client / server, transports and primitives.

| Cần chứng minh | Ở đâu |
|---|---|
| MCP server | [src/mcp/server.mjs](../../src/mcp/server.mjs) — `claims-db`: 7 tool, 2 resource template, 1 prompt |
| Cấu hình cho host | [.mcp.json](../../.mcp.json) — Claude Code chạy server qua stdio với role `triage_agent` |
| Client gọi được server | [CLIENT-LOG.md](CLIENT-LOG.md) — log thật: client gọi server qua **stdio** và **Streamable HTTP**, mỗi lần đi qua đủ 3 primitive, kèm toàn bộ JSON-RPC (`initialize` → `tools/list` → `tools/call` → `resources/read` → `prompts/get`) |
| Ảnh client gọi server | [screenshots/client-stdio.jpg](screenshots/client-stdio.jpg), [screenshots/client-http.jpg](screenshots/client-http.jpg) — host web cục bộ ([web-client.mjs](web-client.mjs), `npm run demo:t02` → http://127.0.0.1:4545) làm MCP client, gọi server thật: initialize, liệt kê primitives, 3 tool call (1 lỗi `isError`), đọc resource, lấy prompt, kèm trace JSON-RPC |
| Host / client / server, transport, primitives | [docs/MCP.md](../../docs/MCP.md) |

### Ảnh chụp

**stdio**

![client qua stdio](screenshots/client-stdio.jpg)

**Streamable HTTP**

![client qua Streamable HTTP](screenshots/client-http.jpg)

**Tools / resources / prompts khác nhau ở ai kích hoạt**
- **Tool** — *model* quyết định gọi (`search_policy_clauses`, `get_claim`…); có tác dụng phụ thì phải qua quyền của host.
- **Resource** — *host hoặc người dùng* đính kèm dữ liệu đọc (`claim://CLM-002`, `policy://POL-AUTO-001`), model không tự gọi.
- **Prompt** — *người dùng* chọn một mẫu dựng sẵn, như slash command (`triage-claim`).

**stdio hay Streamable HTTP**
- **stdio** ([src/mcp/stdio.mjs](../../src/mcp/stdio.mjs)): server chạy cùng máy, một người dùng, host khởi động như tiến trình con. Không mở cổng mạng; role đặt qua biến môi trường.
- **Streamable HTTP** ([src/mcp/http.mjs](../../src/mcp/http.mjs)): server dùng chung cho nhiều host/người, hoặc chạy ở máy khác. Phải xác thực từng request (ở đây bearer token, thực tế là OAuth), dùng TLS khi ra ngoài localhost, và **server** quyết định role theo token, client không tự chọn được.

**Chạy lại** (không cần API key)
```bash
npm install && npm run eval:t02
```

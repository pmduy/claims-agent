# T01 — Tool schema design (bằng chứng)

> Designs tool schemas with clear names, descriptions, typed inputs and actionable errors.

7 tool của MCP server `claims-db` ([src/mcp/server.mjs](../../src/mcp/server.mjs)), kiểm tra tự động bằng `npm run eval:t01` (không cần API key).

| Tiêu chí | Cách chứng minh | Kết quả |
|---|---|---|
| Tên rõ ràng | snake_case, động từ + đối tượng (`search_claims`, `get_claim`, `check_documents`, `approve_payout`…) — lint kiểm tra | ✅ |
| Mô tả rõ | mỗi tool có "Dùng khi…" và "Trả về…", nêu giới hạn; mỗi tham số đều có mô tả | ✅ |
| Input có kiểu | zod → JSON Schema: enum, regex `^CLM-\d{3}$`, min/max, `additionalProperties: false`; ghi có `idempotency_key` | ✅ |
| Lỗi hành động được | 18 tình huống lỗi gọi trên server thật: `is_error`, nói rõ bước tiếp theo, không lộ stack trace, ≤ 400 ký tự | ✅ 18/18 |
| Annotation | `readOnlyHint` / `destructiveHint` / `idempotentHint` đúng với hành vi | ✅ |

**Kết quả**
- [CALL-LOG.md](CALL-LOG.md) — log thật qua stdio: 1 lần gọi đúng (`check_documents`) và 2 lần trả lỗi (`get_claim` mã không tồn tại; mã sai schema bị chặn trước khi chạy), đều `isError: true` kèm bước tiếp theo.
- Code định nghĩa tool: [src/mcp/server.mjs](../../src/mcp/server.mjs).
- [LINT.md](LINT.md) — 119/119 check đạt. Lần chạy đầu có 16 lỗi (thiếu mô tả tham số, thiếu "Dùng khi") → [LINT-before.md](LINT-before.md), đã sửa.
- [ERRORS.md](ERRORS.md) — danh mục lỗi 18/18 hành động được (lần đầu 15/18: lỗi idempotency bằng tiếng Anh, phạm vi chính sách và người duyệt không rõ bước tiếp → đã sửa).
- [docs/TOOLS.md](../../docs/TOOLS.md) — tài liệu tool sinh tự động từ `tools/list`.
- Test hồi quy: [test/evals-offline.test.mjs](../../test/evals-offline.test.mjs) chạy lint + error catalog trong `npm test`.

**Chạy lại**
```bash
npm install && npm run eval:t01
```

**Chưa đo:** độ chính xác chọn tool trước/sau (bộ tool thiết kế vs bộ "naive" [naive-tools.json](../t04-tool-selection/naive-tools.json)) cần model; làm tay qua [evals/manual/T04-tool-sheet.md](../manual/T04-tool-sheet.md) hoặc `npm run eval:t04 -- --tools naive` khi có API.

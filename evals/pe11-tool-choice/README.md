# PE11 — tool_choice auto + strict tools (bằng chứng)

> Uses tool_choice auto (or none) with strict tool use on models that reject forced tool choice, such as Claude Opus 5.5 and Sonnet 5.5.

**Code (Claude):**
- [src/agent/tool-loop.mjs](../../src/agent/tool-loop.mjs) gửi `tool_choice: { type: "auto" }` — không bao giờ `any`/`tool` (Opus 5.5/5.6 và Sonnet 5.5/5.6 trả 400 với forced tool choice). Muốn ép một bước thì hướng dẫn trong prompt, không ép bằng tham số.
- [src/agent/mcp-bridge.mjs](../../src/agent/mcp-bridge.mjs) `toClaudeTools()`: mỗi tool `strict: true`; `strictify()` đưa schema về dạng strict chấp nhận được (`additionalProperties: false`, mọi thuộc tính `required`, bỏ `minimum`/`maximum`/`pattern`/`$schema`). Các ràng buộc bị bỏ khỏi schema gửi model **vẫn được server kiểm** (zod trong server.mjs), nên không mất kiểm tra.
- Structured output ở bước trích xuất/đánh giá dùng `output_config.format` json_schema thay vì ép tool.

**Kiểm bằng:** [test/tool-loop.test.mjs](../../test/tool-loop.test.mjs) — "strict tool defs: additionalProperties false, all required, no min/max" và test vòng lặp khẳng định request gửi `tool_choice` auto + `strict: true`.

**DeepSeek:** vòng lặp OpenAI-compatible cũng chỉ dùng `tool_choice: "auto"` (test khẳng định ở mọi lượt), schema dạng strict như trên; strict do server DeepSeek ép chưa bật (đó là tính năng beta riêng), nên server claims-db vẫn là nơi kiểm tham số. Chạy thật: [AG03 RUN-LOG](../ag03-tool-loop/RUN-LOG.md), [T04](../t04-tool-selection/README.md).

**Chưa có:** một lần chạy thật trên Claude Opus/Sonnet 5.5+ (chưa có credential Claude). Khi có: `npm run agent -- CLM-002` hoặc `node evals/t04-tool-selection/run.mjs --trials 1`.

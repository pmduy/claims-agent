# H02: log nạp skill trong harness tự viết

```bash
node evals/h02-skills/run.mjs
```

Thư mục quét: `.claude/skills` (2 skill thật: `claims-triage`, `kb-lookup`) và `evals/h02-skills/fixtures/skills` (3 skill cố ý viết sai để thử lỗi). Trace JSONL: `evals/h02-skills/runs/demo/trace.jsonl` (18 sự kiện, trace id `h02demo0001`).

| sự kiện | cấp | skill | chi tiết |
|---|---|---|---|
| skill_error | 1 | Broken_Skill | {"level":1,"skill":"Broken_Skill","error":"name \"Broken_Skill\" is not kebab-case","action":"skipped: not offered to the model"} |
| skill_error | 1 | no-frontmatter | {"level":1,"skill":"no-frontmatter","error":"missing frontmatter","action":"skipped: not offered to the model"} |
| skill_error | 1 | wrong-name | {"level":1,"skill":"wrong-name","error":"name \"claims-helper\" does not match folder \"wrong-name\"; description contains XML tags","action":"skipped: not offered to the |
| skill_index | 1 | claims-triage, kb-lookup | {"level":1,"found":["claims-triage","kb-lookup"],"tokens":328} |
| task | — |  | {"task":"Xử lý giúp tôi hồ sơ CLM-002, xe bị ngập nước có được bồi thường không?"} |
| skill_selected | 1 | claims-triage | {"level":1,"task":"Xử lý giúp tôi hồ sơ CLM-002, xe bị ngập nước có được bồi thường không?","scores":[{"name":"claims-triage","score":0.4},{"name":"kb-lookup","score":0.0 |
| skill_loaded | 2 | claims-triage | {"level":2,"skill":"claims-triage","chars":2855,"tokens":816,"resources_listed":["scripts/get_claim.mjs","references/extraction-guide.md","scripts/find_clauses.mjs","refe |
| skill_resource | 3 | claims-triage | {"level":3,"skill":"claims-triage","file":"references/extraction-guide.md","chars":1306,"tokens":374} |
| skill_error | 3 | claims-triage | {"level":3,"skill":"claims-triage","file":"scripts/get_claim.mjs","error":"harness gives no shell tool: scripts cannot run","action":"denied by harness permissions"} |
| task | — |  | {"task":"Thẩm định viên được duyệt chi tối đa bao nhiêu, quy định thế nào?"} |
| skill_selected | 1 | kb-lookup | {"level":1,"task":"Thẩm định viên được duyệt chi tối đa bao nhiêu, quy định thế nào?","scores":[{"name":"kb-lookup","score":0.467},{"name":"claims-triage","score":0.067}] |
| skill_loaded | 2 | kb-lookup | {"level":2,"skill":"kb-lookup","chars":643,"tokens":184,"resources_listed":["references/citation-rules.md"],"resources_loaded":0} |
| skill_resource | 3 | kb-lookup | {"level":3,"skill":"kb-lookup","file":"references/citation-rules.md","chars":373,"tokens":107} |
| skill_error | 3 | kb-lookup | {"level":3,"skill":"kb-lookup","file":"../../../.env","error":"path escapes the skill folder","action":"denied by harness"} |
| task | — |  | {"task":"Viết giúp tôi một bài thơ về mùa xuân"} |
| skill_not_selected | 1 |  | {"level":1,"task":"Viết giúp tôi một bài thơ về mùa xuân","scores":[{"name":"kb-lookup","score":0},{"name":"claims-triage","score":-0.056}],"threshold":0.12,"picked":null |
| task | — |  | {"task":"(thử) nạp skill không tồn tại"} |
| skill_error | 2 | approve-payout | {"level":2,"skill":"approve-payout","error":"unknown skill","known":["claims-triage","kb-lookup"]} |

## Đọc log

- **Cấp 1 (metadata)**: `skill_index` chỉ đưa tên và mô tả của 2 skill hợp lệ vào context (~328 token). 3 skill lỗi bị bỏ qua, mỗi skill có một dòng `skill_error` nói rõ vì sao (tên không kebab-case, thiếu frontmatter, tên không khớp thư mục và mô tả chứa thẻ XML).
- **Chọn**: `skill_selected` ghi điểm của từng skill và ngưỡng. Câu hỏi về hồ sơ CLM-002 chọn `claims-triage`; câu hỏi quy định chọn `kb-lookup`; câu "bài thơ" không khớp skill nào (`skill_not_selected`), nên không nạp gì.
- **Cấp 2 (SKILL.md)**: `skill_loaded` chỉ xảy ra sau khi chọn; ghi số token của phần thân và danh sách file tham chiếu **chưa nạp** (`resources_loaded: 0`).
- **Cấp 3 (tài nguyên)**: `skill_resource` nạp đúng một file khi bước cần đến.
- **Skill không vượt quyền harness**: `scripts/get_claim.mjs` không chạy được vì harness này không có tool shell (`denied by harness permissions`). Đọc `../../../.env` bị chặn vì ra ngoài thư mục skill, và harness kiểm tra đường dẫn trước khi mở file.
- **Skill lỗi truy được trong log**: mọi lỗi là sự kiện `skill_error` có cấp, tên skill và lý do; `load_skill("approve-payout")` trả về danh sách skill có thật.

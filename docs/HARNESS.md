# Harness (Tuần 4 · H01, H02, AG18)

## H01: các thành phần của harness

"Model đề xuất, harness thực thi." Harness tự viết: `src/agent/runtime/` (vòng lặp agent G4) cộng `src/agent/runtime/skills.mjs` (mới).

| Thành phần | Ở đâu | Làm gì |
|---|---|---|
| Vòng lặp điều khiển | `agent.mjs` → `runAgent` | Mỗi lượt: kiểm ngân sách → gọi model → đọc stop reason → chạy tool → kiểm tiến triển → quản lý context → checkpoint. Stop reason quyết định đi tiếp hay dừng (finished, step_cap, token_budget, cost_budget, time_limit, no_progress, escalated…) |
| Danh sách tool và bộ thực thi | `agent.mjs` (`tools`, `runTool`), `mcp-bridge.mjs` | Tool theo chế độ (`plan` chỉ đọc, `execute` có ghi), lấy từ `config/agent.json`. Gọi host tool hoặc MCP; tool lạ trả lỗi kèm danh sách tool hợp lệ |
| Quản lý context | `context.mjs` | Cửa sổ 32k (ngân sách đặt ra), nén ở 75%, giữ 2 lượt gần nhất, xoá kết quả tool cũ thành bản tóm tắt |
| Bộ nạp skill | `skills.mjs` | 3 cấp: metadata → SKILL.md → tài nguyên (H02 bên dưới) |
| Quyền và hook | `hooks.mjs` (`preToolUse`), `config/agent.json` (`approval`) | allow / deny / ask cho từng lời gọi: `approve_payout` luôn bị từ chối; ghi cần có kế hoạch và đã đọc hồ sơ; xét nhanh cần đã kiểm giấy tờ, không có câu chỉ dẫn lạ, dưới 50 triệu; `request_documents` cần người duyệt; khoá idempotency do host đặt |
| Giới hạn | `config/agent.json` → `limits` | 14 lượt, 150k token, $0.05, 240 s, 3k token mỗi lần gọi, 3 lượt không tiến triển, 3 lần bị cổng trả lại |
| Trạng thái và bộ nhớ | `checkpoint.mjs`, `memory.mjs` | Checkpoint sau mỗi lượt (chạy tiếp được sau khi sập); bộ nhớ dài hạn theo tenant, không lưu dữ liệu cá nhân |
| Tracer | `trace.mjs` | Mỗi lần chạy một file JSONL: lời gọi model (token, cache, độ trễ, stop reason), lời gọi tool (kết quả, luật hook), sự kiện context, kế hoạch, cổng, lý do thoát |

### Model đề xuất / harness thực thi

| Model đề xuất | Harness làm |
|---|---|
| `update_claim_status(triaged_fast_track)` | `preToolUse` kiểm 4 điều kiện; thiếu một điều kiện là `deny` kèm lý do, model phải sửa |
| `approve_payout(...)` | Luôn `deny` (luật `no-payout`); server MCP vai trò `triage_agent` còn không đưa ra tool này (3 lớp chặn) |
| `request_documents(...)` | `ask`: người duyệt bấm đồng ý mới chạy; không đồng ý thì model ghi đề xuất vào submit |
| `submit_triage(...)` | `verifySubmission` đọc lại trạng thái từ server, kiểm trích dẫn và route; không đạt thì trả lại (tối đa 3 lần), rồi chuyển người |
| Gọi tool không có trong chế độ | Trả lỗi kèm danh sách tool của chế độ |
| Dừng mà chưa nộp | Nhắc lại; quá số lần thì `escalated` |

### Quyền trong harness có sẵn (Claude Code)

File `.claude/settings.json`:

- `allow`: 4 tool đọc của MCP `claims-db`.
- `ask`: `update_claim_status`, `request_documents`.
- `deny`: `approve_payout`.
- Hook `PreToolUse` → `.claude/hooks/guard.mjs`: chặn xoá đệ quy, ghi vào `data/`, đọc `.env`, `approve_payout`, xét nhanh không có mã điều khoản.

Đã thử:

- `evals/a06-guardrails/HOOK-LOG.md`: 12/12 quyết định đúng, chạy lại ngày 29/12 bằng đúng định dạng JSON mà Claude Code gửi cho hook.
- `evals/h01-harness/claude-code-init.json`: một phiên `claude -p` thật trong repo. Claude Code 2.1.150, `permissionMode: default`, MCP `claims-db` **connected**, metadata skill `claims-triage` đã nạp. Danh sách tool MCP được đưa ra **không có** `approve_payout`.
- **Giới hạn**: CLI `claude` trên máy chưa đăng nhập, nên phiên này dừng ở "Not logged in" sau sự kiện khởi động. Muốn có transcript đầy đủ (skill được chọn, deny/ask chạy thật), bạn chạy `claude` rồi `/login` một lần, sau đó chạy lại lệnh trong `evals/h01-harness/README.md`.

## H02: nạp skill 3 cấp

`src/agent/runtime/skills.mjs`. Log: `evals/h02-skills/SKILL-LOG.md` (chạy `node evals/h02-skills/run.mjs`).

| Cấp | Nạp gì | Khi nào | Chi phí context |
|---|---|---|---|
| 1. Metadata | `name` và `description` của mọi skill hợp lệ | Luôn luôn (system prompt) | 2 skill ≈ 328 token |
| 2. SKILL.md | Phần thân hướng dẫn | Chỉ khi skill được chọn (`load_skill`) | `claims-triage` ≈ 816 token |
| 3. Tài nguyên | `references/*`, `scripts/*`, mỗi lần một file | Khi một bước cần đến (`read_skill_file`) | ví dụ `extraction-guide.md` ≈ 374 token |

- Skill **chỉ làm được trong phạm vi harness cho phép**. Harness này không có tool shell, nên `scripts/get_claim.mjs` đọc được nhưng **không chạy được** (`denied by harness permissions`). Đọc file ngoài thư mục skill (`../../../.env`) bị chặn trước khi mở file.
- **Skill lỗi truy được trong log**: 3 skill cố ý viết sai (`evals/h02-skills/fixtures/skills`) mỗi skill có một dòng `skill_error`: tên không kebab-case, thiếu frontmatter, tên không khớp thư mục và mô tả có thẻ XML. Chúng không được đưa cho model. Nạp skill không tồn tại trả về danh sách skill có thật.
- Chọn skill: với model, model tự gọi `load_skill` dựa vào metadata. Bản offline dùng độ khớp từ với mô tả, trừ phần "Không dùng…", và có ngưỡng; câu "viết bài thơ" không khớp skill nào.
- Skill mới `kb-lookup` (tra cứu sổ tay) cạnh `claims-triage`; mô tả của hai skill loại trừ lẫn nhau, để model không chọn nhầm.

Test: `test/skills.test.mjs` (4).

## Khái niệm và định nghĩa (bằng lời của tôi)

- **Harness** là chương trình bao quanh model. Model chỉ sinh ra chữ, kể cả lời đề nghị gọi tool. Harness quyết định mọi thứ còn lại: model thấy gì (context), được đề nghị tool nào, lời đề nghị nào được chạy (quyền, hook), chạy tới đâu thì dừng (giới hạn), nhớ gì giữa các lượt (checkpoint, bộ nhớ), và ghi lại những gì (trace). Tóm tắt: model đề xuất, harness thực thi.
- **H01** là phần runtime đó. **H02** là cách một skill trở nên sống trong runtime:
  1. Harness **tìm thấy** skill bằng cách quét thư mục skill và kiểm metadata.
  2. Harness đưa tên và mô tả của mọi skill vào context (cấp 1).
  3. Harness **chọn** skill khi tác vụ khớp mô tả, rồi **nạp** SKILL.md (cấp 2).
  4. Khi skill cần, harness cho đọc từng file references/ hoặc chạy scripts/ (cấp 3). Việc này chỉ được phép nếu chính harness có quyền đó: harness của tôi không có shell, nên script bị từ chối.

## Khi nào cần harness, khi nào đóng gói skill

| Tình huống trong dự án bồi thường | Chọn | Vì sao |
|---|---|---|
| Phân loại một hồ sơ theo các bước cố định | **Workflow** (W01), chưa cần harness agent | Các bước biết trước, code kiểm từng bước, rẻ và dễ kiểm |
| Trả lời câu hỏi mở của thẩm định viên về nhiều hồ sơ | **Harness agent** (vòng lặp + tool + giới hạn) | Không biết trước cần gọi tool nào, bao nhiêu lần; cần ngân sách, quyền, trace |
| Có tool ghi (yêu cầu bổ sung giấy tờ) hoặc tool nguy hiểm (duyệt chi) | **Harness có quyền và hook** | Model không được tự quyết; cần ask/deny ở lớp thực thi |
| Cùng một quy trình được dùng lại ở nhiều nơi (Claude Code, agent tự viết) | **Đóng gói skill** (claims-triage, kb-lookup) | Một nguồn hướng dẫn duy nhất, chỉ nạp khi cần nên tiết kiệm context |
| Hướng dẫn ngắn, chỉ dùng ở một chỗ | Để trong prompt, không cần skill | Skill thêm chi phí quản lý mà không lợi gì |

## Case study

**H01: agent hỏi đáp trên dữ liệu bồi thường** (`src/agent/`). Thẩm định viên hỏi: "Hồ sơ nào của POL-AUTO-002 đang chờ giấy tờ? Gửi yêu cầu bổ sung giúp tôi." Harness kiểm soát:

- **Tool được đưa ra.** Chế độ plan chỉ có tool đọc. `approve_payout` không bao giờ xuất hiện.
- **Mỗi lời đề nghị tool.** Hook `request_documents` trả về ask, chờ người duyệt; khoá idempotency do host đặt, không phải model.
- **Giới hạn.** 14 lượt, $0.05, 3 lượt không tiến triển thì dừng.
- **Context.** Kết quả tool cũ bị nén thành bản tóm tắt.
- **Checkpoint.** Mỗi lượt, nên chạy tiếp được sau khi sập.
- **Trace.** Mỗi lần chạy một file JSONL.

**H02: skill kb-lookup trong Claude Code và trong bộ nạp tự viết** (`.claude/skills/kb-lookup`). Harness kiểm soát:

- **Skill lỗi.** Skill sai tên hoặc thiếu frontmatter không vào index; có sự kiện skill_error.
- **Chọn hay không chọn.** "Thời hạn phản hồi khách hàng" thì chọn kb-lookup; "viết bài thơ" thì không chọn skill nào.
- **Phần được nạp.** Chỉ nạp SKILL.md khi được chọn; `references/citation-rules.md` chỉ được đọc khi skill đã kích hoạt.
- **Ranh giới.** Đường dẫn `../../../.env` bị chặn. Script bị từ chối vì harness không có shell.
- **Quyền.** Skill không thể cho mình quyền mà harness không có.

Bằng chứng: `evals/h02-skills/SKILL-LOG.md` và `evals/h01-harness/claude-code-init.json`. Trong Claude Code, metadata của claims-triage được nạp; danh sách tool MCP không có approve_payout.

## AG18: vòng lặp tự viết so với framework

| Tiêu chí | Vòng lặp tự viết (dự án này) | Claude Agent SDK | LangGraph |
|---|---|---|---|
| Lưu trạng thái / chạy tiếp | Checkpoint JSON sau mỗi lượt, resume theo `run_id`, khoá idempotency cho lệnh ghi (đã thử sập rồi chạy tiếp, A02) | Session lưu và resume sẵn | Checkpointer (SQLite/Postgres), time-travel |
| Duyệt của người | `ask` trong hook, chế độ `plan` → `execute` | `canUseTool` / permission mode, hook | `interrupt()` tại node, resume bằng `Command` |
| Trace | JSONL tự viết, đủ dùng cho eval; không có giao diện | Hook và stream message; nối OpenTelemetry | LangSmith (dịch vụ trả phí) hoặc callback |
| Sandbox | Không có shell hay file tool, nên không cần sandbox; quyền nằm ở server MCP | Có Bash, Read, Write sẵn: phải cấu hình quyền và sandbox cẩn thận | Không có sandbox; tự lo |
| Model | Bất kỳ API tương thích OpenAI (DeepSeek), đổi provider dễ | Model Claude (cần credential Claude) | Bất kỳ model |
| Công sức | Khoảng 1.200 dòng tự bảo trì, tự sửa lỗi | Ít code nhất | Trung bình; phải học khái niệm graph |

**Chọn**: giữ vòng lặp tự viết cho dự án này, vì ba lý do:

1. Việc chỉ cần 4 tool MCP, cổng, hook và checkpoint, mà đã có và đã test.
2. Không có credential Claude cho runtime.
3. Agent SDK mang theo tool file/shell mà nghiệp vụ bồi thường không được phép có.

**Khi nào đổi**: khi cần duyệt của người qua nhiều ngày (LangGraph `interrupt` + Postgres checkpointer gọn hơn tự viết), hoặc khi đội chuyển sang Claude và cần tool file/code (Agent SDK). Cái giá phải trả là dữ liệu trace nằm ở dịch vụ khác và phải viết lại hook theo API của framework.

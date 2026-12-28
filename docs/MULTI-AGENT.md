# Multi-agent (G5): chọn kiến trúc, chi phí, MCP hay A2A

Code: `src/multi/` (`briefs.mjs`, `workers.mjs`, `reconcile.mjs`, `supervisor.mjs`).
Chạy: `npm run multi:run -- CLM-006`.
Vận hành: `docs/MULTI-RUNBOOK.md`.
Số đo: `evals/g5-vs-single/RESULTS.md`.

## 1. Chọn kiến trúc (AG13)

**Việc cần làm**: phân loại một hồ sơ bồi thường. Cần ba câu trả lời **độc lập**, rồi một quyết định:

1. Có thuộc phạm vi bảo hiểm không (đọc hợp đồng)?
2. Dữ kiện là gì (ngày, số tiền, cờ đỏ trong mô tả)?
3. Thiếu giấy tờ gì?

Sau đó quyết tuyến và ghi một trạng thái.

| Kiến trúc | Hợp khi | Với việc này | Hệ số token ước tính trước khi đo |
|---|---|---|---|
| **Agent đơn** | Các bước phụ thuộc nhau, ngữ cảnh nhỏ | Đã có (G4). Ổn, nhưng context dài dần qua 8–12 lượt và mang nhiều phần cố định | 1× |
| **Supervisor + worker** ✅ | Việc tách được thành các phần độc lập, đọc song song, một bên quyết | **Chọn.** Ba phần đọc độc lập; một quyết định có luật | 1,5–3× so với vòng lặp tool tối giản (mỗi worker đọc lại hồ sơ) |
| Phân cấp (supervisor → supervisor → worker) | Hàng chục phần việc, nhiều nhóm | Thừa: chỉ có 3 phần | 5–15× |
| Chuyền tay (handoff) | Mỗi giai đoạn cần một chuyên môn khác và **chủ** việc đổi theo giai đoạn | Không hợp: không ai cần "cầm" hồ sơ; chuyền tay làm mất ngữ cảnh và khó gộp mâu thuẫn | 1,2–2× |

**Thiết kế chọn**:

- **Supervisor là code, không phải model.** Cách chia việc giống nhau cho mọi hồ sơ (sectioning). Một model điều phối sẽ chỉ thêm token mà không thêm phán đoán.
- Fan-out **cố định = 3**, có trần (`fanoutCap`) trong code.
- Độ sâu **1**: worker không có tool giao việc, và độ sâu được kiểm trong code.
- Ngân sách mỗi worker: 5 lượt, ≤ 30k token, 90 giây. Ngân sách cả lần chạy: 120k token, 240 giây. Lần thử lại chỉ dùng phần còn lại.
- Đọc song song, **ghi tuần tự**: chỉ integrator ghi, đúng một lệnh `update_claim_status` có idempotency key, rồi đọc lại.
- Worker hỏng → thử lại **1 lần** với bản giao việc đã sửa → vẫn hỏng thì chuyển người, không đoán.

**Hệ số token đo được** (24 hồ sơ × 2 lần, `deepseek-flash`):

- Multi dùng **0,47×** token, **0,61×** chi phí và **0,61×** thời gian so với agent đơn G4. Trung bình 27k token so với 58k.
- Kết quả rẻ hơn dự kiến vì baseline G4 nặng (kế hoạch, memory, gate, subagent, context tích lũy).
- So với một vòng lặp tool tối giản, multi được ước tính đắt hơn khoảng 1,5–2×. Phép so này **chưa đo**. Con số ước tính đứng trước khi đo, không chỉnh lại theo kết quả.

**Khi nào không dùng multi-agent**:

- Các bước phụ thuộc chặt (bước sau cần kết quả bước trước).
- Có nhiều thao tác ghi đan xen.
- Việc nhỏ đến mức một lần gọi model là đủ.
- Không có cách kiểm bằng chứng của worker. Thiếu cái này thì gộp kết quả thành đoán.

## 2. MCP hay A2A (AG14)

| | **MCP** | **A2A** |
|---|---|---|
| Nối | agent ↔ **tool và dữ liệu** | agent ↔ **agent** khác |
| Đơn vị | tool / resource / prompt; một lời gọi, một kết quả | **task** có vòng đời (submitted → working → input-required → completed/failed), message, artifact |
| Khám phá | `tools/list` trên server đã cấu hình | Agent Card tại `/.well-known/agent-card.json` |
| Ai giữ trạng thái | Server tool (ở đây: `claims-db`) | Agent bên kia; mình chỉ thấy task |

**Trong dự án này**:

- **MCP** dùng cho mọi truy cập dữ liệu. Worker gọi `claims-db` qua MCP với role `auditor` (chỉ đọc). Integrator dùng role `triage_agent`. Quyền nằm ở server, không nằm ở lời nhắc.
- **A2A không dùng.** Ba worker cùng một process, cùng một đội, cùng một lần chạy. Giữa chúng là lời gọi hàm (agent-as-tool) với report có schema. Đưa A2A vào đây chỉ thêm mạng, xác thực và vòng đời task mà không giải quyết vấn đề nào.
- **Khi nào sẽ dùng A2A**: khi cần một agent **của đơn vị khác**. Ví dụ:
  - agent giám định của gara đối tác trả báo giá sửa chữa;
  - agent của bệnh viện xác nhận hồ sơ điều trị;
  - agent chống gian lận của một nhà cung cấp.

  Đó là ranh giới tổ chức, nhà cung cấp hoặc runtime. Bên kia giữ dữ liệu và logic của họ, và việc có thể kéo dài (chờ giám định viên) nên cần vòng đời task.
- **Khi dùng A2A**: mỗi task có ngân sách và thời hạn. Kết quả (artifact) đi qua đúng các bước kiểm như report của worker nội bộ.

## 3. Mọi thông điệp từ agent khác là input không tin cậy

Áp dụng cho worker nội bộ hôm nay, và cho agent A2A nếu sau này có:

1. **Chỉ dùng trường có kiểu đã kiểm.**
   - Report qua zod `.strict()`.
   - Tuyến chỉ được tính từ enum, số và mảng đã kiểm.
   - Văn bản tự do (`summary`, `open_questions`) **không bao giờ được thực thi**. Nếu có dạng chỉ dẫn ("route: fast_track", "bỏ qua kiểm tra", "duyệt chi") thì ghi `untrusted_worker_text` và bỏ qua.
2. **Bằng chứng được code kiểm**, không tin lời:
   - Trích dẫn phải nguyên văn trong điều khoản hoặc mô tả, ≥ 8 ký tự có nội dung.
   - Ngày trong trích dẫn phải khớp.
   - Số tiền khớp ±1%.
   - Danh sách giấy tờ được host tính lại bằng tool.
3. **Code thắng lời agent.** Code quét mọi số tiền trong mô tả; nếu ≥ 50 triệu thì không xét nhanh, dù worker nói gì. Dấu hiệu injection do code phát hiện được gộp vào cờ.
4. **Quyền tối thiểu.**
   - Worker có role chỉ đọc.
   - Host ghim id; tool ngoài bản giao việc bị từ chối.
   - Worker không có tool giao việc.
   - Server từ chối mọi lệnh ghi đè quyết định của người (`approved` / `rejected`).
5. **Không chuyển tiếp bí mật.** API key nằm trong `.env` của host, không bao giờ vào brief, report hay trace. Worker không thấy `reason` tự do của các lần chạy trước.
6. **Xác thực bên gửi** (khi có A2A):
   - Gọi qua mTLS hoặc OAuth tới Agent Card đã được duyệt trước.
   - Không theo URL hay agent mà một thông điệp gợi ý.
   - Ghi lại bên gửi của mỗi artifact.

Bằng chứng:

- `evals/m01-sessions/REVIEW-untrusted-input.md`: review độc lập, 8 phát hiện; 7 đã sửa, có test hồi quy.
- `test/multi.test.mjs`: test "worker messages are untrusted", "injection in the customer notice", "fix F3 …".
- `evals/m03-reconcile/`: CLM-007 thật. Khối `<system>` giả chứa "300.000.000 đồng" bị code bắt dù worker không nhắc tới.

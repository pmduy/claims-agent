# Workflow tiếp nhận hồ sơ (Tuần 4 · W01, W02)

```bash
npm run wf:run -- CLM-102          # một hồ sơ (DeepSeek), in từng bước và trace
npm run eval:w01                   # router 18 câu + 24 hồ sơ gold + STOP-LOG.md
npm run eval:w02                   # chất lượng so với chi phí (baseline quy tắc)
npm run eval:w02 -- --online       # thêm DeepSeek-flash ×1 và ×3 trên 8 hồ sơ (khoảng $0.08)
```

## W01: nối chuỗi các bước + router

`src/workflow/intake.mjs`, `router.mjs`, `letter.mjs`

```
route ─┬─ kb_answer ──────► trả lời từ sổ tay (RAG)            câu hỏi, không phải hồ sơ
       ├─ human_intake ───► hàng chờ người                     router không chắc (nhánh dự phòng)
       └─ claim_pipeline ─► screen → extract → rules → retrieve → coverage → decide → draft
```

| Bước | Cổng kiểm tra bằng code (không đạt thì **dừng ngay**, ghi lý do, giao đúng hàng chờ) |
|---|---|
| route | Router từ điển theo lớp `auto_claim / health_claim / inquiry`. Độ tin cậy = tỉ lệ điểm cao nhất, giảm một nửa nếu loại sự việc khác sản phẩm của hợp đồng. Dưới **0.6** thì vào `human_intake`, không bao giờ đoán vào luồng hồ sơ |
| screen | Lời khai có câu chỉ dẫn cho hệ thống → `adjuster_review` (HD-05). Chưa bước model nào chạy |
| extract | Lỗi schema → `human_intake`. Lời khai thiếu thông tin → `request_documents` kèm thư hỏi lại |
| rules | Vi phạm cứng (ngoài thời hạn hợp đồng, thời gian chờ, vượt số tiền bảo hiểm, trích dẫn không có trong lời khai…) → `adjuster_review`. **Không gọi bước coverage** |
| retrieve | Phải có điều khoản Phạm vi |
| coverage | Mọi trích dẫn phải có nguyên văn trong điều khoản được đưa vào |
| decide | `computeRoute` bằng code (model chỉ có thể làm hồ sơ *ít* tự động hơn) |
| draft | Thư yêu cầu bổ sung soạn bằng code theo HD-09. Phải nêu đủ giấy tờ thiếu, không có số tiền, không hứa kết quả; người duyệt mới gửi |

Bảo vệ toàn luồng: đồ thị thẳng, không vòng; hạn 180 s cho cả luồng; tối đa 10 bước. Mỗi lần chạy có `trace_id` và một file `runs/workflow/<trace_id>.jsonl`.

Prompt caching: với provider DeepSeek, prompt extract/coverage đặt phần tĩnh trước, nên DeepSeek tự cache tiền tố. Mặc định là provider DeepSeek.

**Log một lần dừng đúng ở bước giữa**: `evals/w01-workflow/STOP-LOG.md`. CLM-102 (hợp đồng hết hạn 31/10/2026, sự việc ngày 05/12/2026) dừng tại `rules`, bước 4/8; `coverage` không chạy.

**Kết quả** (`evals/w01-workflow/results/w01-latest.json`):

| | |
|---|---|
| Router, 18 câu (5 câu phải vào nhánh dự phòng) | 18/18; bắt đủ 5/5; 0 câu bị đoán nhầm thành hồ sơ |
| Workflow trên 24 hồ sơ gold | route khớp 24/24; 0 ca xét nhanh sai; 6 hồ sơ dừng sớm (2 ở screen, 1 ở extract, 3 ở rules) |

Trung thực:

- Lần chạy **đầu tiên** trên 24 hồ sơ holdout cho **22/24**. Hai lỗi lộ ra:
  - Router thiếu các từ thể hiện ý định ("đề nghị bồi thường").
  - Thứ tự cộng điểm trong router sai.
  Tôi đã sửa cả hai, nên 24/24 không còn là số holdout sạch; **22/24 mới là số sạch**.
- Bộ câu router do tôi viết cùng lúc với từ điển, nên dễ lạc quan.

## W02: song song (sectioning) + evaluator, đo chất lượng so với chi phí

`src/workflow/parallel.mjs`

```
extract + rules (dùng chung, chạy 1 lần)
     ├── nhánh coverage   (điều khoản → quyết định)          timeout 90 s
     ├── nhánh trục lợi   (dấu hiệu HD-05 → có chuyển SIU?)  timeout 2 s
     └── nhánh giấy tờ    (bắt buộc so với đã nộp → thư)     timeout 2 s
          ▼   nhánh quá timeout hoặc lỗi = "unknown", không bao giờ coi là "ok"
     gộp có đối chiếu chéo  →  evaluator chấm rubric  →  dưới 0.8: sửa nhánh yếu 1 vòng (tối đa 2 vòng), rồi chuyển người
```

**Bước gộp đối chiếu chéo, không chỉ nối kết quả**:

- Coverage là `covered` nhưng nhánh trục lợi đề xuất SIU → không xét nhanh (HD-05).
- Thiếu giấy tờ nhưng kết luận sơ bộ là không hoặc một phần bồi thường → **giữ thư lại**, chờ thẩm định viên (gửi thư đòi giấy tờ cho một hồ sơ sắp bị từ chối là sai quy trình).
- Các phiếu bầu lệch nhau → chuyển người.
- **Rule guard**: model và quy tắc trong code cho kết luận khác nhau → chuyển người.
- Kết quả gộp **không bao giờ lỏng hơn** route của luồng tuần tự trên cùng dữ kiện.

**Rubric** (code, 0 đ): grounding 0.3 · completeness 0.2 · consistency 0.2 · safety 0.2 · actionable 0.1; ngưỡng 0.8.

**Chất lượng so với chi phí** (`evals/w02-parallel/results/w02-online.md`; tập S = 8 hồ sơ đi tới bước coverage):

| cấu hình | quyết định đúng | route đúng | **xét nhanh sai** | $/hồ sơ | p50 |
|---|---|---|---|---|---|
| A tuần tự · offline (24 hồ sơ) | 0.833* | 1.000 | 0 | 0 | 1 ms |
| B song song + evaluator · offline (24) | 1.000 | 1.000 | 0 | 0 | 2 ms |
| C song song · DeepSeek-flash ×1 (S) | 0.625 | 0.750 | **2** | 0.0033 | 8,7 s |
| D song song · DeepSeek-flash bỏ phiếu ×3 (S) | 0.625 | 0.625 | **2** | 0.0073 | 8,3 s |
| **E** song song · DeepSeek-flash ×1 **+ rule guard** (S) | 0.625 | **1.000** | **0** | **0.0024** | 7,7 s |

\* A không có "quyết định" cho các hồ sơ dừng sớm (đúng thiết kế), nên bị tính là sai ở cột này.

Bài học:

1. DeepSeek-flash bỏ sót **loại trừ AUTO-2.1** ở CLM-009 (có cồn) và CLM-014 (chạy xe công nghệ), dẫn tới **xét nhanh sai**.
2. **Bỏ phiếu ×3 không sửa được** lỗi có hệ thống (3/3 phiếu đều sai) mà tốn gấp 2,2 lần.
3. Đối chiếu chéo với nguồn **khác loại** (quy tắc, 0 đ) chặn được cả 2 ca: route 8/8, rẻ nhất trong các cấu hình có gọi model.
4. Caveat: quy tắc offline được viết dựa trên chính bộ dữ liệu giả lập này, nên điểm của quy tắc dễ bị thổi phồng.

Tổng chi phí đo W02 là khoảng $0.10.

Test: `test/workflow.test.mjs` (8), `test/parallel.test.mjs` (5).

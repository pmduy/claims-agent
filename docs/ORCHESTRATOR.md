# Orchestrator (G6): routing trước, điều phối khi cần, dừng an toàn, chấm trước khi trả

Code: `src/orch/` — `router.mjs` (routing bằng code), `plan.mjs` (kế hoạch + kiểm), `orchestrator.mjs` (luồng chính), `resilience.mjs` (lỗi, retry, breaker, ngân sách), `synth.mjs` (tổng hợp + kiểm bằng chứng), `evaluator.mjs` (rubric + vòng sửa).
Chạy: `npm run orch:ask -- "So sánh CLM-006 và CLM-007: hồ sơ nào cần xem trước?"` (thêm `--fault`, `--tamper-memo`, `--judge-model deepseek-v4-pro`, `--max-tokens`, `--max-seconds`, `--threshold` để xem các nhánh lỗi).
Test: `test/orch.test.mjs` (14 test, không cần mạng). Số đo: `evals/o01-routing/`, `evals/o02-resilience/`, `evals/o03-evaluator/`.

**Việc cần làm (khác G5)**: thẩm định viên hỏi một câu tự do về **một hoặc nhiều** hồ sơ ("so sánh CLM-006 và CLM-007, hồ sơ nào cần xem trước?"). G5 phân loại một hồ sơ theo 3 phần việc cố định; ở đây số phần việc và loại phần việc **không biết trước** — đó là điều kiện để orchestrator-workers có nghĩa.

## 1. Routing hay orchestrator-workers? (O01)

| Mẫu | Hợp khi | Ở đây |
|---|---|---|
| Prompt chaining | Các bước cố định, nối tiếp | G1/G4 workflow cố định |
| **Routing** | Đầu vào rơi vào vài loại đã biết, mỗi loại một đường xử lý | Tra trạng thái, hỏi một khía cạnh của một hồ sơ, câu hỏi thiếu mã hồ sơ |
| Parallelisation | Các phần độc lập, biết trước | G5 (3 worker cố định cho một hồ sơ) |
| **Orchestrator-workers** | Phần việc phụ thuộc câu hỏi, không biết trước | Câu hỏi nhiều hồ sơ / nhiều khía cạnh / câu hỏi mở |
| Evaluator-optimizer | Có tiêu chí chấm rõ, bản sửa thường tốt hơn | Bước tổng hợp (O03) |

**Quyết định**: routing **trước**, bằng code (`routeRequest`, không gọi model): `clarify` (không có mã hồ sơ hợp lệ) · `lookup` (trả thẳng từ `get_claim`, 0 lời gọi model) · `single` (một hồ sơ, một khía cạnh → một worker) · `orchestrate` (còn lại). Router không chắc thì đẩy lên orchestrator, không đoán.

**Đã thử routing/cách đơn giản trước, và đo** (`evals/o01-routing/RESULTS.md`, 16 câu × 2 lần, bản v4 sau khi sửa R13): baseline "một lời gọi, nhét toàn bộ hồ sơ + hợp đồng vào prompt" đạt **62/62** dữ kiện bắt buộc với **~3,0k token/câu**; hệ routing + orchestrator cũng **62/62** với **~33,7k token/câu** (~11×), route đúng 32/32. (Trước khi sửa, v3: 61/62 vs 60/62.) **Kết luận trung thực**: với dữ liệu nhỏ như bộ này (mỗi hồ sơ + hợp đồng < 3k token), orchestrator **không** thắng cách đơn giản về độ đúng mà tốn gấp ~10 lần. Cái nó mua được là: mỗi ý có nguồn được code kiểm (trích nguyên văn, số tiền, mã điều khoản), phần việc lỗi luôn được nêu tên, lookup/clarify không tốn token, và chạy được khi bằng chứng **không** vừa một context. Khuyến nghị vận hành: mặc định routing + một lời gọi cho câu hỏi ≤ 2 hồ sơ; bật orchestrator khi số hồ sơ / dung lượng bằng chứng vượt một context hoặc khi cần dấu vết kiểm toán từng ý.

**Giới hạn cứng** (code, không phải prompt): tối đa `maxSubtasks = 6` phần việc; `checkPlan` bỏ phần việc có mã hồ sơ không nằm trong câu hỏi, bỏ trùng (worker, hồ sơ), cắt phần vượt trần; worker chỉ có 3 loại (`coverage`, `facts`, `documents`), không có tool giao việc → orchestrator không thể tự gọi lại chính nó; planner lỗi → kế hoạch cố định an toàn (`fallbackPlan`).

## 2. Ngân sách và dừng an toàn (O02, AG11)

| Ngân sách | Giá trị | Hết thì |
|---|---|---|
| Thời gian cả run | 240 s | các lời gọi sau trả `budget: time_limit`; trả kết quả tốt nhất + trạng thái |
| Token cả run | 180.000 | như trên; **25% giữ cho bước tổng hợp** (worker dừng ở 75%) |
| Chi phí | 0,06 USD | như trên |
| Số bước (lời gọi model) | 70 | như trên |
| Fan-out | 6 phần việc, **đồng thời 3** (`limited`) | phần dư bị bỏ, ghi lý do |
| Mỗi worker | 5 lượt, 25.000 token, 60 s | worker trả `turn_cap` / `token_budget` / `time_limit` |
| Retry | ≤ 20% × số bước tối đa (14 lần/run), ≤ 3 lần/lời gọi | trả lỗi về người gọi, không thử nữa |
| Vòng chấm–sửa | ≤ 3 vòng, dừng khi đạt 0,8 hoặc tăng < 0,02 | giao **bản tốt nhất**, không phải bản cuối |

Worker trả **bản tóm tắt gọn** (`compactReport`, thường 400–2.800 ký tự) thay vì cả lịch sử hội thoại; bước tổng hợp chỉ thấy các bản này.

**Lỗi tạm thời vs vĩnh viễn** (`classifyError`): 429, 408, 5xx, 529, timeout, lỗi mạng → **tạm thời**: thử lại với backoff mũ + jitter (500 ms × 2ⁿ, trần 8 s; `retry-after` của server thắng). 400, 401, 403, 404, 422, thiếu khoá → **vĩnh viễn**: không thử lại (gửi lại cùng yêu cầu sai chỉ tốn tiền).

**Mỗi đường gọi chỉ có một chủ retry** (tránh 3×3×3): lỗi API → `resilientChat`; worker trả báo cáo hỏng / hết lượt → orchestrator thử lại **một lần** với `retry_note`; lỗi tool bên trong worker → vòng lặp của worker. **Không lặp tác dụng phụ**: orchestrator chỉ đọc (MCP role `auditor`, không có tool ghi), nên retry lời gọi model là an toàn; không có ghi nào đi qua đường retry.

**Circuit breaker** theo model: 3 lỗi liên tiếp → mở (không gọi nữa, trả `circuit_open` ngay) → sau 15 s nửa mở, cho 1 lời gọi thử → thành công thì đóng.

## 3. Tổng hợp chỉ từ output của worker (O03)

Bước tổng hợp (`synthesize`) chỉ nhận JSON các phần việc (`evidenceView`), không thấy hồ sơ gốc. Mỗi ý trong bản ghi chú phải dẫn `sources` (id phần việc). Code (`checkMemo`) kiểm từng ý: nguồn tồn tại và thành công; mọi mã hồ sơ, mã điều khoản, ngày, số tiền nêu trong ý phải có trong output của nguồn đã dẫn. Phần việc lỗi phải nằm trong `gaps`; nếu model quên, `withGaps` thêm vào bản giao đi — **không bao giờ im lặng**.

## 4. Evaluator và vòng sửa (O03, AG12)

Rubric có trọng số: **grounding 0,35** (code) · **completeness 0,25** (judge) · **disclosure 0,15** (code: phần việc lỗi + phát hiện của kiểm tra code `kN`) · **consistency 0,15** (judge) · **actionable 0,10** (judge). Tiêu chí đo được bằng code không giao cho model.

Judge độc lập với generator: prompt và vai khác, context mới (không thấy chỉ dẫn của generator hay bản nháp trước), và có thể chạy **model khác** (`--judge-model deepseek-v4-pro`; nếu judge lỗi/timeout → chuyển judge dự phòng cùng prompt, ghi `judge_fallback`). Ngưỡng 0,8; tối đa 3 vòng; dừng khi tăng < 0,02; **giao bản điểm cao nhất**. Điểm dưới ngưỡng thì ghi `confidence: below_threshold`, không nâng lên.

**Hiệu chỉnh với người (AG12) — chưa xong**: `evals/o03-evaluator/rate.html` có 37 bản nháp thật (ẩn điểm model) để thẩm định viên / mentor chấm 1–5; `calibrate.mjs score human-ratings.json` tính Spearman và tỉ lệ đồng ý đạt/trượt. Chưa có điểm của người nên **chưa hiệu chỉnh**; không tự tạo điểm thay người.

## 5. Điểm yếu đã thấy (để không ai tin quá)

- **Chia việc làm mất ngữ cảnh (đã sửa)**: R13 ở v3, cả 2 lần, worker `coverage` kết luận CLM-013 "covered" vì chỉ đọc điều khoản; hợp đồng POL-AUTO-002 đã hết hạn 31/10/2026. Phát hiện `date_outside_policy` có trong code nhưng bị bỏ ở orchestrator. Sửa: phần việc kiểm tra bằng code `kN` cho mỗi hồ sơ, bản ghi chú bắt buộc phải nêu (`evals/o01-routing/RESULTS.md`). Bài học còn nguyên: judge chấm "đúng với bằng chứng", không chấm "đúng với sự thật" — những gì code kiểm được thì phải đưa vào bằng chứng.
- Judge cùng họ model (flash) chấm rộng tay: 50/50 bản nháp thật trong eval (v1 + v3 + v4) đạt ngưỡng ngay vòng 1, thấp nhất 0,858. Vòng sửa chỉ thật sự chạy khi có lỗi (xem bản nháp bị tiêm lỗi trong `evals/o03-evaluator/`).
- Ngân sách token của worker kiểm **sau** mỗi lời gọi nên có thể vượt một lượt (thấy 26.366/25.000).
- Judge v4-pro cần 1–3 phút; trong trần 240 s nó timeout (log `E-pro-judge-timeout-before-fix.log`) — đã cho pro trần riêng và judge dự phòng.

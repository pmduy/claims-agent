# O01 — Routing trước, orchestrator sau: số đo

Bộ câu hỏi: `evals/datasets/orch-requests.jsonl` — 16 câu hỏi của thẩm định viên viết riêng cho module này (không dùng bộ holdout). Mỗi câu có `expect_route` và các nhóm dữ kiện bắt buộc (regex) để code chấm. Chạy: `node --env-file=.env evals/o01-routing/run.mjs --trials 2 --tag v3`.

- **baseline** = cách đơn giản: một lời gọi deepseek-flash, prompt chứa `get_claim` của mọi hồ sơ trong câu hỏi + **toàn bộ** hợp đồng.
- **routed** = `answerRequest`: router bằng code → lookup / single worker / orchestrator-workers (+ tổng hợp + evaluator).

## Kết quả v4 — sau khi sửa lỗi R13 (16 câu × 2 = 32) — `runs/v4/results.json`, `run-v4.log`

| | Dữ kiện bắt buộc | Câu đủ dữ kiện | Số tiền bịa | Token TB/câu | Tổng chi phí | Thời gian TB |
|---|---|---|---|---|---|---|
| baseline (một lời gọi) | **62/62** | 32/32 | 0 thật (2 cảnh báo giả: tổng 19.600.000 và "9.800.000 − 2.000.000 = tối đa 7.800.000" là số nó tự tính — baseline tự tính số tiền chi trả, orchestrator thì không) | **3.019** | **$0,048** | **5,7 s** |
| routed + orchestrator | **62/62** | 32/32 | 0 | 33.662 | $0,365 | 21,5 s |

Route đúng 32/32. R13 đúng cả 2 lần (bước kiểm tra bằng code `k1` báo hợp đồng POL-AUTO-002 hết hạn 31/10/2026 trước ngày tổn thất 25/11/2026). 20/20 bản nháp đạt ngưỡng ngay vòng 1 (thấp nhất 0,858). Kết luận không đổi: ngang về độ đúng, cách đơn giản rẻ hơn ~11 lần.

**Lỗi R13 và cách sửa.** Worker `facts` có trích đúng ngày 25/11/2026, và `checkExtraction` có phát hiện `date_outside_policy`, nhưng orchestrator chỉ giữ `derivedFlags` và **bỏ `violations`** — phát hiện không bao giờ tới bước tổng hợp; worker `coverage` chỉ đọc điều khoản nên không thể thấy. Sửa (`policyChecks` trong `src/orch/orchestrator.mjs`): sau fan-out, code thêm một phần việc `kN` cho mỗi hồ sơ (không gọi model): hiệu lực hợp đồng, ngày nộp so với hạn, `date_outside_policy` / `waiting_period` / `amount_exceeds_limit` dùng ngày và số tiền của worker facts. `kN` được dẫn như worker; `checkMemo` bắt buộc bản ghi chú nêu mọi `kN` có phát hiện (thiếu → vi phạm, trừ điểm disclosure, và `withGaps` tự chèn ý vào bản giao đi). Đường `single` cũng gắn kết quả kiểm tra. Test hồi quy: `R13 regression`, `single route appends code checks`.

## Kết quả v3 — trước khi sửa (16 câu × 2 lần = 32, mạng ổn định) — `runs/v3/results.json`, `run-v3.log`

| | Dữ kiện bắt buộc | Câu đủ dữ kiện | Số tiền bịa | Token TB/câu | Tổng chi phí | Thời gian TB |
|---|---|---|---|---|---|---|
| baseline (một lời gọi) | **61/62** | 31/32 | 0 thật (1 cảnh báo giả: "chênh 17.200.000" là phép trừ đúng) | **2.924** | **$0,045** | **5,1 s** |
| routed + orchestrator | 60/62 | 30/32 | 0 | 30.698 | $0,330 | 18,5 s |

Route đúng **32/32**. Theo route:

| Route | Số câu | baseline đúng | routed đúng | Token baseline | Token routed |
|---|---|---|---|---|---|
| clarify (thiếu/sai mã hồ sơ) | 4 | — | — | 1.486 | **0** |
| lookup (tra trạng thái) | 2 | 2/2 | 2/2 | 3.609 | **0** |
| single (1 worker) | 6 | 10/10 | 10/10 | 13.871 | 43.481 |
| orchestrate | 20 | 49/50 | 48/50 | 74.594 | 938.864 |

Chỗ trượt: baseline bỏ "báo muộn" ở R07 lần 1; orchestrator bỏ "hợp đồng hết hạn" ở R13 **cả 2 lần** (worker coverage chỉ đọc điều khoản, không đọc thời hạn hợp đồng — lỗi do chia việc làm mất ngữ cảnh; judge vẫn cho 0,97 / 0,882 vì bản ghi chú đúng với output worker).

**Kết luận**: trên bộ này cách đơn giản **thắng** về chi phí (10,5× ít token) và ngang về độ đúng. Orchestrator **không** qua gate "tốt hơn cách đơn giản trong ngân sách" ở chất lượng; nó chỉ hơn ở chỗ: lookup/clarify 0 token, mỗi ý có nguồn kiểm bằng code, phần việc lỗi được nêu tên. Quyết định ghi trong `docs/ORCHESTRATOR.md` §1.

## Lần chạy v1 (16 × 1) — `runs/v1/`, `run-v1.log`
Baseline 24/31, routed 28/31; baseline có 2 câu trả lời **rỗng** (R12, R14 — đầu ra flash bị cắt khi `max_tokens` 2000). Để công bằng, v3 nâng trần baseline lên 4000 và ghi `finish`; sửa cả bộ chấm (số tiền dạng "280000000" trong đoạn chèn của khách là có trong nguồn).

## Lần chạy gặp sự cố mạng thật — `runs/outage-v2/`, `run-outage-v2.log`
Giữa lượt, mạng tới DeepSeek rớt (`network: fetch failed`, `timeout`). Hệ routed: lỗi tạm thời → thử lại 2 lần có backoff → breaker `deepseek-flash` mở → các phần việc sau trả `circuit_open` ngay (không đốt thời gian) → status `failed`, `escalate: true`, các phần việc thất bại được liệt kê. Lookup/clarify vẫn trả lời (không cần model). Giữ lại làm bằng chứng O02, không tính vào so sánh.

## Một lần chia việc cho nhiều worker
`fanout-R07.log` (trích từ `runs/v3/orch-20261228060600-8b9b/trace.jsonl`): planner đề xuất 6 phần việc, code giữ 6/6; giao song song tối đa 3; mỗi worker trả 415–2.225 ký tự; tổng hợp + chấm 0,955; 87k token, 50 s.

# O01 — Routing trước, orchestrator sau: số đo

Bộ câu hỏi: `evals/datasets/orch-requests.jsonl` — 16 câu hỏi của thẩm định viên viết riêng cho module này (không dùng bộ holdout). Mỗi câu có `expect_route` và các nhóm dữ kiện bắt buộc (regex) để code chấm. Chạy: `node --env-file=.env evals/o01-routing/run.mjs --trials 2 --tag v3`.

- **baseline** = cách đơn giản: một lời gọi deepseek-flash, prompt chứa `get_claim` của mọi hồ sơ trong câu hỏi + **toàn bộ** hợp đồng.
- **routed** = `answerRequest`: router bằng code → lookup / single worker / orchestrator-workers (+ tổng hợp + evaluator).

## Kết quả v3 (16 câu × 2 lần = 32, mạng ổn định) — `runs/v3/results.json`, `run-v3.log`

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

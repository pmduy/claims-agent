# O02 — Lỗi tool, retry, ngân sách: log

Code: `src/orch/resilience.mjs` (`classifyError`, `backoffMs`, `CircuitBreaker`, `Budget`, `resilientChat`, `faultyChat`), dùng trong `src/orch/orchestrator.mjs`. Test: `test/orch.test.mjs`.
Câu hỏi dùng cho mọi log: "So sánh CLM-006 và CLM-007: hồ sơ nào cần thẩm định viên xem trước, vì sao, và còn thiếu giấy tờ gì?". Lỗi được **tiêm** bằng `--fault where:lỗi:số_lần` (model thật vẫn chạy cho mọi lời gọi không bị tiêm). Thư mục run đầy đủ (trace.jsonl + result.json) nằm trong `runs/`, dòng cuối mỗi log ghi đường dẫn.

| Log | Tiêm | Thấy gì |
|---|---|---|
| `A-transient-recovered.log` | 429 cho planner ×1, 503 cho worker facts ×2 | lỗi **tạm thời** → thử lại sau 122 / 459 / 268 ms (backoff + jitter) → thành công; status `complete` |
| `A0-before-fix-retry-starved.log` | như A, **trước khi sửa** | hạn mức retry tính theo "số lời gọi đã chạy" nên đầu run chỉ còn 2 lượt: s2 facts bỏ cuộc sau 1 lần → `degraded`. Sửa: hạn mức = 20% × số bước tối đa, cố định từ đầu |
| `B-permanent-degraded.log` | 401 cho mọi lời gọi worker documents | lỗi **vĩnh viễn** → **không** thử lại; s3, s4 thất bại; coverage CLM-007 hết lượt 2 lần; vẫn tổng hợp từ phần còn lại, nêu s3/s4 trong `gaps`; status `degraded`, điểm 0,89 |
| `C-budget-exhausted.log` | trần token 40.000 | worker dừng ở 75% (`token_budget (phần còn lại giữ cho bước tổng hợp)`); bản ghi chú vẫn ra từ phần việc đã xong, nêu s6 chưa kiểm; status `budget_exhausted`; judge không còn ngân sách nên điểm 0,5 và `confidence: below_threshold` |
| `C0-before-fix-no-answer.log` | trần 30.000, **trước khi sửa** | worker tiêu hết ngân sách → không tổng hợp được → `failed`, không có câu trả lời dù 4/6 phần việc đã xong. Sửa: giữ 25% cho tổng hợp + nếu vẫn không tổng hợp được thì code ghép bản rút gọn (`partial` / `budget_exhausted`, `confidence: unreviewed`) |
| `E-pro-judge-timeout-before-fix.log` | judge = deepseek-v4-pro, trần 240 s | judge timeout 3 lần → breaker `deepseek-v4-pro` mở → vòng 2 trả `circuit_open` ngay → hết thời gian, `budget_exhausted`, giao bản tốt nhất. Sửa: judge pro có trần token/thời gian riêng + judge dự phòng (`judge_fallback`) |
| `../o01-routing/run-outage-v2.log` | **không tiêm — mạng rớt thật** | `network: fetch failed` → thử lại 2 lần → breaker mở → các phần việc sau `circuit_open` ngay → `failed`, `escalate: true` |

Phân loại: 429 / 408 / 5xx / 529 / timeout / lỗi mạng = tạm thời; 400 / 401 / 403 / 404 / 422 / thiếu khoá = vĩnh viễn.
Không lặp tác dụng phụ: orchestrator chỉ đọc (role `auditor`), retry chỉ áp cho lời gọi model; không có lệnh ghi nào đi qua đường retry.

# Runbook: phân loại hồ sơ bồi thường bằng multi-agent

Dành cho người trực ca. Toàn bộ dữ liệu là **giả lập**. Hệ thống chỉ phân loại hồ sơ, không duyệt chi.

Cấu trúc: supervisor (là code, không phải model) → 3 worker song song `coverage`, `facts`, `documents` → integrator (`src/multi/reconcile.mjs`, cũng là code) gộp kết quả và ghi trạng thái.

## 1. Chạy một hồ sơ

Cần file `.env` có `DEEPSEEK_API_KEY` (không commit, không dán vào log hay chat). Lệnh này gọi LLM thật.

```sh
npm run multi:run -- CLM-006
npm run multi:run -- CLM-006 --mode plan
npm run multi:run -- CLM-006 --state-dir /tmp/claims-state --quiet
```

| Tham số | Mặc định | Tác dụng |
|---|---|---|
| `CLM-###` | bắt buộc | Mã hồ sơ. Thiếu hoặc sai dạng thì thoát mã 2 |
| `--mode` | `execute` | `execute` ghi trạng thái. Giá trị khác (dùng `plan`) không ghi, nhưng vẫn gọi LLM. Gõ sai `execute` cũng thành không ghi |
| `--state-dir DIR` | `CLAIMS_STATE_DIR`, nếu không có thì `state/` | Nơi lưu trạng thái, sổ idempotency, `audit.jsonl`. **Không** đổi chỗ của `runs/` |
| `--quiet` | tắt | Ẩn dòng tiến trình, chỉ in JSON cuối |

### Đọc output trên màn hình

| Dòng | Ý nghĩa |
|---|---|
| `[w] delegate attempt N` | Giao việc cho worker `w`; `attempt 2` là lần thử lại |
| `[w] model ...ms in= out=` | Một lượt gọi model |
| `[w] ok / error / denied <tool>` | Kết quả gọi tool; `denied` là tool ngoài bản giao việc |
| `[w] report VERIFIED / REJECTED ...` | Host kiểm report theo bằng chứng |
| `[w] done ok=... <lý do>` | Worker kết thúc một lần thử |
| `decision #n ...` | Quyết định khi gộp (xem mục 4) |
| `write update_claim_status ... stored= read_back=` | Đã gọi ghi và đọc lại. `read_back=false` thì phải kiểm tay |
| `exit route=...` | Tổng kết: tuyến, token, chi phí ước tính, giây, số mâu thuẫn, số lần thử lại |

**Lưu ý:** màn hình hiện **không in** các quyết định `conflict` (xem mục 6). Luôn mở `decisions.jsonl`.

JSON cuối gồm `run_id`, `route`, `decision`, `clause_ids`, `missing_documents`, `flags`, `conflicts`, `tokens`, `cost_usd`, `seconds`. `cost_usd` tính theo đơn giá giả định trong `config/agent.json`.

| `route` | Trạng thái được ghi (`execute`) |
|---|---|
| `fast_track` | `triaged_fast_track` (vẫn cần thẩm định viên duyệt chi) |
| `request_documents` | `documents_requested` |
| `adjuster_review` | `sent_to_adjuster` |

`request_documents` chỉ đổi trạng thái. Luồng này **không** tạo bản nháp yêu cầu giấy tờ cho khách; người trực phải tự làm bước đó.

## 2. File sinh ra trong `runs/<run_id>/`

`run_id` có dạng `multi-<yyyymmddHHMMSS>-<4 ký tự hex>`.

| File | Dùng để |
|---|---|
| `briefs.json` | Bản giao việc của 3 worker: mục tiêu, phạm vi, tool, hợp đồng đầu ra, ngân sách, điều kiện dừng. Ghi trước khi chạy; không chứa `retry_note` |
| `trace.jsonl` | Mỗi sự kiện một dòng: `run_start`, `delegate`, `worker_model_call`, `worker_tool_call`, `worker_report`, `worker_done`, `integrator_tool_call`, `decision`, `side_effect`, `exit` |
| `decisions.jsonl` | Quyết định khi gộp, kèm `run_id`, `claim_id`, số thứ tự `n` |
| `result.json` | Kết quả cuối: tuyến, lý do, `unresolved`, trạng thái từng worker, mọi lần thử (`attempts`), `write` |

Trong `trace.jsonl`, mọi quyết định có `type: decision`; loại mâu thuẫn nằm ở `conflict_type` (`factual` / `semantic`). Lọc theo `kind`.

Không có `result.json` nghĩa là lần chạy bị dừng giữa chừng: xem dòng cuối `trace.jsonl` và kiểm trạng thái hồ sơ trước khi chạy lại.

## 3. Giới hạn (lấy từ `MULTI_DEFAULTS`)

| Giới hạn | Giá trị | Ghi chú |
|---|---|---|
| Fan-out (`fanoutCap`) | 3 | Số worker chạy cùng lúc |
| Depth (`maxDepth`) | 1 | Worker không có tool giao việc |
| Retry (`maxRetries`) | 1 | Mỗi worker tối đa 2 lần thử; không thử lại nếu đã quá deadline |
| Lượt mỗi worker (`maxTurns`) | 5 | Mỗi lần thử |
| Token mỗi worker (`maxTokens`) | 30000 | Lấy số nhỏ hơn giữa 30000 và 120000 / 3. Kiểm trước mỗi lượt nên có thể vượt một chút |
| Thời gian mỗi worker (`maxSeconds`) | 90 giây | Mỗi lần thử |
| Deadline cả lần chạy (`maxSeconds`) | 240 giây | Áp cho các worker; không chặn bước gộp và ghi |
| Token cả lần chạy (`maxTokens`) | 120000 | Chỉ dùng để chia phần, **không** chặn tổng. Có retry thì tổng có thể vượt |
| Một lượt gọi model | `max_tokens` 2000, timeout tối đa 60 giây | |
| Report bị trả lại | 2 lần trong một lần thử | Sau đó `failed_verification` |

## 4. Đọc `decisions.jsonl`

| `kind` | Nghĩa | Cần người? |
|---|---|---|
| `worker_failed` | Một worker không có report hợp lệ (`detail` là lý do). Không đoán phần thiếu | **Có.** Tuyến là `adjuster_review` |
| `untrusted_worker_text` | `summary` hoặc `open_questions` của worker trông giống mệnh lệnh. Bị bỏ qua (`resolution: ignored`) | Không đổi tuyến. Nên xem mô tả của khách có chèn chỉ dẫn không, và báo lại |
| `conflict`, `conflict_type: factual` | Các worker nói khác nhau về dữ kiện (`incident_type`, `treatment_setting`) | Chỉ khi `resolution: human` |
| `conflict`, `conflict_type: semantic` | Kết luận hợp lệ riêng lẻ nhưng chọi nhau: `covered` mà có cờ đỏ (`field: route`), hoặc chưa được bồi thường trọn mà còn thiếu giấy tờ (`field: next_step`) | **Có** (`adjuster_review`) |
| `recheck` | `incident_type` được chọn khác với worker `documents`, host gọi lại `check_documents` | Không, nhưng xem cảnh báo ở mục 5 |
| `route` | Tuyến cuối do `computeRoute` tính; `detail` là lý do. Luôn là dòng cuối | Theo tuyến |

Cách giải quyết `factual`:

| Trường | Tình huống | Kết quả |
|---|---|---|
| `incident_type` | Có đa số | Theo đa số, tính lại giấy tờ nếu cần |
| `incident_type` | Không có đa số | `human` |
| `treatment_setting` (chỉ bảo hiểm sức khỏe) | Hai giá trị cho cùng danh sách giấy tờ thiếu | `không ảnh hưởng` |
| `treatment_setting` | Cho danh sách khác nhau | `human` |

`conflicts` trong kết quả đếm cả mâu thuẫn đã tự giải quyết. Muốn biết còn treo hay không, xem `unresolved` trong `result.json`.

Với `field: next_step`, **đối chiếu với dòng `route`**: nếu worker `facts` trả `insufficient_evidence` và không có cờ đỏ, tuyến cuối có thể là `request_documents` dù quyết định ghi `adjuster_review`. Gặp trường hợp này thì chuyển thẩm định viên.

Các tuyến khác dẫn tới người: có cờ đỏ (trừ `vague_details`), vi phạm kiểm tra, `not_covered` / `partially_covered`, số tiền từ 50.000.000 đ trở lên.

## 5. Sự cố thường gặp

Lý do nằm ở dòng `done ok=false`, `worker_failed.detail` và `result.json` → `workers`. Mọi lỗi worker đều được thử lại 1 lần (nếu còn deadline); vẫn lỗi thì hồ sơ sang `adjuster_review` và **ở chế độ `execute` vẫn ghi `sent_to_adjuster`**.

| Lý do / triệu chứng | Nguyên nhân | Xử lý |
|---|---|---|
| `turn_cap` | Hết 5 lượt mà chưa có report đạt | Xem `worker_tool_call` và `worker_report` trong trace. Để thẩm định viên xử lý |
| `time_limit` | Quá 90 giây hoặc quá deadline 240 giây | Xem cột `ms` của các lượt gọi. API chậm thì chạy lại sau |
| `token_budget` | Hết 30000 token | Kiểm trace xem worker có lặp tool không |
| `failed_verification` | Host trả lại report 2 lần: quote không nguyên văn, mã điều khoản sai, số tiền không khớp, `missing` khác `check_documents`... | Đọc `problems` ở sự kiện `worker_report`. Không sửa tay report; chuyển người |
| `api_error: no_credentials...` | Thiếu `DEEPSEEK_API_KEY` | Điền key vào `.env`, chạy lại |
| `api_error: http_401` | Key sai hoặc bị thu hồi | Thay key. Thử lại tự động không giúp được |
| `api_error: http_402` / `http_403` | Tài khoản hết số dư hoặc không có quyền (theo nghĩa HTTP) | Báo người quản tài khoản |
| `api_error: http_429` / `http_5xx` | Quá giới hạn gọi hoặc lỗi phía nhà cung cấp | Đợi rồi chạy lại |
| `api_error: timeout` / `network: ...` | Mạng hoặc API chậm | Kiểm mạng, chạy lại |
| `npm` báo không tìm thấy `.env` | Chưa tạo file | Tạo `.env` ở thư mục gốc |
| `integrator_tool_call` có `outcome: error` | `check_documents` gọi lại bị lỗi; decision `recheck_failed`, hồ sơ sang `adjuster_review` | Kiểm giấy tờ bằng tay |
| `result.json` có `write.ok: false` hoặc `read_back=false` | Ghi bị từ chối hoặc trạng thái đọc lại không khớp | Xem `audit.jsonl` trong state dir và trạng thái hiện tại của hồ sơ trước khi làm gì thêm |

**Trước khi chạy lại một hồ sơ:** mỗi lần chạy có `run_id` mới nên idempotency key mới. Lần chạy lại **sẽ ghi thêm** và có thể đè trạng thái cũ. Muốn thử thì dùng `--mode plan`, hoặc `--state-dir` trỏ tới thư mục riêng.

Khi lỗi API (401, thiếu key), tắt ghi bằng `--mode plan` cho tới khi sửa xong, tránh đẩy hàng loạt hồ sơ sang `sent_to_adjuster`.

## 6. Hạn chế đã biết của code

Bốn điểm phiên runbook ghi lại khi viết (B1–B4) đã sửa trong commit `e968b16` cùng các phát hiện của phiên review; mỗi điểm có test hồi quy trong `test/multi.test.mjs`:

| Điểm | Đã sửa thế nào |
|---|---|
| B1 gọi lại `check_documents` lỗi bị coi là đủ giấy tờ | Lỗi → decision `recheck_failed` → `adjuster_review` |
| B2 console không in `conflict` | Trường đổi tên `conflict_type`, không đè `type` của sự kiện |
| B3 `maxTokens` cả lần chạy không cưỡng chế; `maxDepth` không kiểm | Lần thử lại chỉ tiêu phần còn lại của ngân sách (hết thì `retry_skipped`); độ sâu kiểm trong code |
| B4 decision log nói `adjuster_review` nhưng tuyến khác | Mọi decision có `effect: adjuster_review` buộc tuyến đó |

Còn lại: regex injection chỉ là một lớp (xem `evals/m01-sessions/REVIEW-untrusted-input.md`, F7); tuyến an toàn dựa vào các điều kiện code (F1, F2, F6).

## 7. Quyền

| Ai | Role MCP | Được làm |
|---|---|---|
| 3 worker và việc gọi lại `check_documents` | `auditor` | Chỉ đọc. Mỗi worker chỉ thấy tool trong bản giao việc; host ghim `claim_id` và `policy_id` |
| Integrator (bước ghi) | `triage_agent` | `update_claim_status` với idempotency key `<run_id>:<claim_id>:status:<trạng thái>` |

- Role `triage_agent` cũng có `request_documents`, nhưng luồng multi-agent không gọi. Cả hai role đều không có `approve_payout`.
- Gửi lại đúng key và đúng tham số thì nhận kết quả cũ (`replayed`); cùng key khác tham số thì bị từ chối.
- Duyệt hoặc từ chối chi là việc của thẩm định viên (người).

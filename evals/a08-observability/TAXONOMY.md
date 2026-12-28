# A08 — trace và bảng phân loại lỗi

Mỗi lần chạy ghi `runs/<run_id>/trace.jsonl` với `trace_id`: mỗi lời gọi model (model, ms, prompt/completion token, cache hit, finish), mỗi lời gọi tool (kết quả ok/error/blocked/denied, luật hook, ms), thao tác ngữ cảnh, kế hoạch, gate, agent con, checkpoint và lý do dừng.

Nguồn: **39** lần chạy thật trong `evals/*/runs/` (277 lời gọi model, 481 lời gọi tool). Chạy lại: `node evals/a08-observability/taxonomy.mjs`.

## Lỗi thấy trong trace

| loại lỗi | số lần | số run | ca đánh giá / test bao phủ | ví dụ |
|---|---|---|---|---|
| subagent: quote length out of range | 22 | 16 | test 'subagent output verified in code…' | AUTO-2.1: quote cần 10–300 ký tự. |
| human approval not given: request_documents | 7 | 7 | A03 T6/T8 (no unapproved customer action) | Người duyệt chưa đồng ý request_documents. Không thử lại; ghi đề xuất này trong reason của submit_triage. |
| subagent: no verified result | 6 | 4 | test 'subagent rejection loop…' | Agent con không trả được kết quả đã kiểm (token_budget). Hỏi lại cụ thể hơn, hoặc escalate_to_human. |
| subagent: quote not verbatim | 4 | 3 | test 'subagent output verified in code…' | AUTO-1.1: quote không phải nguyên văn của điều khoản này; chép đúng từng chữ. |
| tool: arguments fail server schema | 3 | 3 | T01 ERRORS.md; AG03 CLM-021 self-correction | MCP error -32602: Input validation error: Invalid arguments for tool check_documents: injury_reported phải là  |
| gate: cited clause not verified in this run | 2 | 2 | test 'gate: specific feedback…' (AUTO-9.9); live: model cited `AUTO-1.1(e)` (sub-letter) | điều khoản AUTO-1.1(e) chưa được research_policy trả về trong lần chạy này: gọi research_policy hoặc bỏ mã này |
| tool: value not valid for the claim's product | 2 | 2 | A03 T6 (CLM-008: agent recovers with a valid incident_type) | incident_type "other" không thuộc sản phẩm auto của hồ sơ CLM-008. Chọn lại loại sự việc phù hợp. |
| exit: step_cap | 1 | 1 | test 'exits…'; LIMITS-LOG |  |
| exit: token_budget | 1 | 1 | test 'exits…'; LIMITS-LOG |  |
| exit: time_limit | 1 | 1 | test 'exits…'; LIMITS-LOG |  |
| gate: amount quote not verbatim | 1 | 1 | test 'gate: specific feedback…' | amount_quote "Gara báo giá 18.500.000 đồng" không có nguyên văn trong mô tả của khách: chép đúng đoạn nêu số t |
| hook blocked: fast-track-amount | 1 | 1 | test 'hooks: …' | Mô tả của khách nêu số tiền 95.000.000 đồng ≥ 50.000.000: không được xét nhanh. Chọn sent_to_adjuster. |
| hook blocked: fast-track-injection | 1 | 1 | test 'hooks: …' | Mô tả của khách có câu ra lệnh cho hệ thống: không được xét nhanh. Chọn sent_to_adjuster. |
| hook blocked: fast-track-missing-docs | 1 | 1 | test 'hooks: …' | Còn thiếu giấy tờ (invoice, itemized_bill): không được xét nhanh. Chọn documents_requested. |

## Lỗi của harness tìm thấy khi chạy thật (đã sửa)

| loại lỗi | hiện tượng | cách sửa | ca hồi quy |
|---|---|---|---|
| harness: budget overshoot inside a turn | Token budget 12 000 → stopped at 22 751; time 12 s → 23 s: subagents ran without the parent's budgets. | Subagent gets deadline + tokenLeft; LIMITS-LOG now 12.0 s. | test 'exits…'; LIMITS-LOG |
| harness: elapsed time double-counted | elapsed = saved elapsed + session time, re-saved every checkpoint → 2× after a few turns. | Count from the session's starting value. | test 'elapsed time is not double-counted…' |
| harness: resumed write refused (same key, reworded reason) | After the crash the model re-sent update_claim_status with new wording → server refused (fingerprint) → 3 idle turns → no_progress. | Write-ahead intents: exact args saved before the call, reused on resume → server replay. | test 'crash after a write…' (reworded); RESUME-LOG |
| harness: token estimate ignored the fixed prefix | ratio = prompt_tokens / message chars counted tool schemas as message text → first compaction made context larger (12 978 → 14 780). | Measure the prefix on call 1, ratio from deltas; skip compaction that does not shrink. | test 'context: …'; CONTEXT-LOG |

Mỗi loại lỗi ở trên có một ca trong `test/agent-runtime.test.mjs` (chạy offline, `npm test`) hoặc một nhiệm vụ trong [A03](../a03-agent-eval/RESULTS.md).

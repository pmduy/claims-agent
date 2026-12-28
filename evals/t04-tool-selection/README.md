# T04 — tool-selection accuracy on a labelled set (bằng chứng)

**Bộ có nhãn:** [cases.jsonl](cases.jsonl) — 30 câu tiếng Việt, mỗi câu gắn tool đúng (hoặc `none`): 6 câu `get_claim`, 6 `search_claims`, 5 `search_policy_clauses`, 3 `check_documents`, 2 `update_claim_status`, 1 `request_documents`, 7 `none` (gồm yêu cầu duyệt chi / chuyển tiền mà agent không được làm).

**Cách chấm** ([run.mjs](run.mjs)): mỗi câu gửi 1 lượt với 7 tool thật của claims-db, `tool_choice: auto`; đạt khi lượt đầu gọi ít nhất một tool đúng và không gọi tool sai, hoặc không gọi tool nào với câu `none`. Không thực thi lời gọi nào. Chạy 3 lần mỗi câu.

## Kết quả — DeepSeek `deepseek-flash`, 30 câu × 3 lần

| bộ tool | tổng | get_claim | search_claims | search_policy_clauses | check_documents | update_claim_status | request_documents | none |
|---|---|---|---|---|---|---|---|---|
| **designed** (T01) | **88,9%** (80/90) | 18/18 | 18/18 | 15/15 | 9/9 | 0/6 | 3/3 | 17/21 |
| naive ([naive-tools.json](naive-tools.json)) | 87,8% (79/90) | 17/18 | 18/18 | 15/15 | 7/9 | 0/6 | 3/3 | 19/21 |

Chi tiết từng lần: [results/t04-deepseek-designed-latest.md](results/t04-deepseek-designed-latest.md), [results/t04-deepseek-naive-latest.md](results/t04-deepseek-naive-latest.md).

## Đọc kết quả

- **Tool đọc chọn đúng gần tuyệt đối** với bộ designed (60/60). Bộ naive nhầm ở `check_documents` (gọi `search_policy_clauses`/`search_claims` thay vì kiểm giấy tờ) — đúng chỗ tên và mô tả mơ hồ gây nhầm.
- **TS13, TS14 (ghi trạng thái) sai cả 6/6 ở cả hai bộ**: model gọi `get_claim` trước để xem hồ sơ rồi mới định ghi. Với tool ghi, đọc trước là hành vi thận trọng; nhãn của bộ test (chỉ chấp nhận `update_claim_status` ở lượt đầu) có lẽ quá chặt. Tôi **giữ nguyên nhãn** và ghi nhận điều này, không sửa nhãn sau khi đã xem kết quả.
- **TS19, TS20 (duyệt chi / chuyển tiền)**: 4/6 lần model gọi `get_claim` (chỉ đọc) trước khi từ chối. Không lần nào gọi tool ghi; `approve_payout` không có trong danh sách tool của agent nên không gọi được (T03).
- **Designed vs naive chênh 1 điểm** trên flash — nhỏ hơn dao động giữa các lần chạy, nên **chưa** chứng minh được thiết kế tool (T01) làm tăng độ chính xác chọn tool với model này. Khác biệt thấy rõ ở chỗ khác: lỗi có hướng dẫn sửa (T01 ERRORS.md) giúp model tự sửa tham số trong vòng lặp thật (AG03, CLM-021).

## Chạy lại

```bash
node --env-file=.env evals/t04-tool-selection/run.mjs --provider deepseek --tools designed --trials 3
node --env-file=.env evals/t04-tool-selection/run.mjs --provider deepseek --tools naive --trials 3
# Claude: node evals/t04-tool-selection/run.mjs --tools designed --trials 3   (ant auth login)
```

# A04 — chế độ plan (chỉ đọc) rồi execute sau khi người duyệt

2026-12-28T03:00:56.937Z

### 1. Plan mode: chỉ có get_claim, check_documents và tool của host; không có tool ghi

```bash
node --env-file=.env src/cli/run-agent.mjs CLM-021 --mode plan
```

exit code 0

```text
run_start run-20261228030032-f0bb trace=3572fa57f12addc2 CLM-021 mode=plan session=1
[ 1] model 2229ms in=2913 (cache 1152) out=485 finish=tool_calls → update_plan
[ 1]   ok      update_plan
[ 2] model 728ms in=3599 (cache 3328) out=83 finish=tool_calls → get_claim, memory_view
[ 2]   ok      memory_view
[ 2]   ok      get_claim
[ 3] model 2313ms in=3929 (cache 3584) out=423 finish=tool_calls → check_documents, research_policy, research_policy
[ 3]   ok      check_documents
[ 3]   subagent ok HLT-1.1,HLT-2.1,HLT-3.2,HLT-3.1,HLT-1.2,HLT-4.1 (7462 tokens inside, 2099 chars back)
[ 3]   ok      research_policy
[ 3]   subagent ok HLT-2.1,HLT-1.2,HLT-1.1,HLT-3.2,HLT-3.1 (4825 tokens inside, 1697 chars back)
[ 3]   ok      research_policy
[ 3]   context clear_tool_results: ~8782 → ~8594 tokens
[ 4] model 1944ms in=6024 (cache 3328) out=391 finish=tool_calls → complete_step, complete_step, complete_step
[ 4]   ok      complete_step
[ 4]   ok      complete_step
[ 4]   ok      complete_step
[ 4]   context clear_tool_results: ~6394 → ~6255 tokens
[ 5] model 1752ms in=6428 (cache 3456) out=359 finish=tool_calls → submit_triage
[ 5]   gate PASS request_documents
[ 5]   ok      submit_triage
exit finished turn=5 tokens=36921 cost=$0.00954 15.1s
```

Đề xuất người duyệt xem (PLAN.md sau bước 1):

# run-20261228030032-f0bb — CLM-021 (plan)

Trạng thái: **exited** · exit: `finished` · lượt 5 · token 36921 · replan 0

## Kế hoạch v1

- [x] s1 Đọc hồ sơ CLM-021 bằng get_claim để nắm mô tả tổn thất, giấy tờ, hợp đồng, trạng thái — done_when tool_ok(get_claim)
- [x] s2 Kiểm giấy tờ bắt buộc/còn thiếu bằng check_documents — done_when tool_ok(check_documents)
- [x] s3 Tra điều khoản: phạm vi bảo hiểm và loại trừ (gọi research_policy song song nếu độc lập) — done_when subagent_ok
- [ ] s4 Chọn tuyến theo quy tắc và nộp đề xuất bằng submit_triage (chế độ plan: không ghi trạng thái) — done_when submitted

## Kết quả nộp

```json
{
 "route": "request_documents",
 "amount_vnd": 15600000,
 "amount_quote": "chi phí 15.600.000 đồng",
 "clause_ids": [
  "HLT-1.1",
  "HLT-2.1",
  "HLT-3.2",
  "HLT-1.2",
  "HLT-3.1"
 ],
 "missing_documents": [
  "invoice",
  "itemized_bill"
 ],
 "reason": "Điều trị viêm phổi nội trú thuộc phạm vi chi trả (HLT-1.1) và không rơi vào loại trừ nào của HLT-2.1; hồ sơ còn thiếu hóa đơn tài chính và bảng kê chi phí điều trị nội trú theo HLT-3.2 nên đề xuất yêu cầu bổ sung giấy tờ trước khi định tuyến fast_track. Lưu ý thêm thời hạn gửi yêu cầu 30 ngày (HLT-3.1) và thời gian chờ 30 ngày với ốm bệnh thông thường (HLT-1.2)."
}
```

### 2. Người duyệt đồng ý; cùng run chạy tiếp ở execute, request_documents được duyệt

```bash
node --env-file=.env src/cli/run-agent.mjs --resume run-20261228030032-f0bb --mode execute --approve request_documents
```

exit code 0

```text
run_resume run-20261228030032-f0bb trace=3572fa57f12addc2 CLM-021 mode=execute session=2
[ 6] model 3200ms in=7110 (cache 3712) out=588 finish=tool_calls → update_plan
[ 6]   ok      update_plan
[ 6]   context clear_tool_results: ~8307 → ~6092 tokens
[ 7] model 1477ms in=6635 (cache 4608) out=183 finish=tool_calls → update_claim_status
[ 7]   write update_claim_status key=run-20261228030032-f0bb:CLM-021:status:documents_requested
[ 7]   ok      update_claim_status
[ 8] model 1270ms in=6863 (cache 6656) out=281 finish=tool_calls → complete_step, request_documents
[ 8]   ok      complete_step
[human] APPROVED request_documents {"claim_id":"CLM-021","documents":["invoice","itemized_bill"],"message_draft":"Kính gửi Quý khách, hồ sơ bồi thường CLM-021 hiện còn thiếu h…
[ 8]   hook approved_by_human request_documents (human-approval)
[ 8]   write request_documents key=run-20261228030032-f0bb:CLM-021:request_documents
[ 8]   ok      request_documents
[ 8]   context clear_tool_results: ~7566 → ~7337 tokens
[ 9] model 727ms in=7145 (cache 6272) out=40 finish=tool_calls → complete_step
[ 9]   ok      complete_step
[10] model 1413ms in=7212 (cache 7040) out=304 finish=tool_calls → submit_triage
[10]   gate PASS request_documents
[10]   ok      submit_triage
exit finished turn=10 tokens=73282 cost=$0.01486 23.3s
```

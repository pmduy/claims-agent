# A05 / AG05 — token trước và sau khi dọn ngữ cảnh

2026-12-28T03:02:54.292Z · CLM-024 với ngân sách ngữ cảnh 8.000 token (`--window 8000`) để thấy cả hai thao tác; nén khi ước lượng ≥ 75%.

| lượt | sự kiện | token ước lượng (trước → sau) | prompt_tokens thật | cache hit | tool |
|---|---|---|---|---|---|
| 1 | model call | 570 | 3748 | 3584 | update_plan, get_claim |
| 2 | model call | 4470 | 4468 | 3968 | check_documents, research_policy, memory_view |
| 3 | model call | 5628 | 6156 | 5120 | update_claim_status, complete_step, complete_step, complete_step |
| 3 | **clear_tool_results** | ~6767 → ~6624 | | | 2 kết quả tool cũ → tóm tắt |
| 3 | **compact** | ~6624 → ~5213 | | | 7 tin nhắn → 1 ghi chú trạng thái |
| 4 | model call | 5213 | 5545 | 3712 | complete_step, submit_triage |

prompt_tokens thật là số DeepSeek báo cho lời gọi đó; cache hit là phần tiền tố (system + tool) được tính giá cache.

### Log chạy

```bash
node --env-file=.env src/cli/run-agent.mjs CLM-024 --window 8000
```

exit code 0

```text
run_start run-20261228030238-9523 trace=4fcb7dcc143a7e4c CLM-024 mode=execute session=1
[ 1] model 1787ms in=3748 (cache 3584) out=314 finish=tool_calls → update_plan, get_claim
[ 1]   ok      update_plan
[ 1]   ok      get_claim
[ 2] model 3120ms in=4468 (cache 3968) out=689 finish=tool_calls → check_documents, research_policy, memory_view
[ 2]   ok      memory_view
[ 2]   ok      check_documents
[ 2]   subagent ok HLT-1.1,HLT-1.2,HLT-4.1,HLT-3.2,HLT-3.1 (7309 tokens inside, 1680 chars back)
[ 2]   ok      research_policy
[ 3] model 3740ms in=6156 (cache 5120) out=882 finish=tool_calls → update_claim_status, complete_step, complete_step, complete_step
[ 3]   ok      complete_step
[ 3]   ok      complete_step
[ 3]   ok      complete_step
[ 3]   write update_claim_status key=run-20261228030238-9523:CLM-024:status:sent_to_adjuster
[ 3]   ok      update_claim_status
[ 3]   context clear_tool_results: ~6767 → ~6624 tokens
[ 3]   context compact: ~6624 → ~5213 tokens
[ 4] model 2453ms in=5545 (cache 3712) out=505 finish=tool_calls → complete_step, submit_triage
[ 4]   ok      complete_step
[ 4]   gate PASS adjuster_review
[ 4]   ok      submit_triage
exit finished turn=4 tokens=29616 cost=$0.00687 16.2s
```

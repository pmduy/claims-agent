# A02 / AG09 — dừng giữa chừng rồi chạy tiếp từ checkpoint

2026-12-28T03:02:37.469Z. Lần 1 bị giết (`process.exit(137)`) ngay sau khi lệnh ghi tới server, **trước** khi checkpoint lượt đó được lưu. Lần 2 là một process mới, chỉ có file `runs/run-20261228030213-a800/state.json`.

### Lần 1 — bị giết sau khi ghi

```bash
node --env-file=.env src/cli/run-agent.mjs CLM-002 --crash after_write
```

exit code 137

```text
run_start run-20261228030213-a800 trace=85ae191f9b9ee1c0 CLM-002 mode=execute session=1
[ 1] model 2352ms in=3748 (cache 3584) out=451 finish=tool_calls → update_plan
[ 1]   ok      update_plan
[ 2] model 1103ms in=4389 (cache 4096) out=43 finish=tool_calls → get_claim
[ 2]   ok      get_claim
[ 3] model 1845ms in=4750 (cache 4352) out=366 finish=tool_calls → check_documents, research_policy, research_policy
[ 3]   ok      check_documents
[ 3]   subagent ok AUTO-1.2,AUTO-1.2,AUTO-1.1,AUTO-4.1 (7784 tokens inside, 1225 chars back)
[ 3]   ok      research_policy
[ 3]   subagent ok AUTO-1.1,AUTO-1.2 (8200 tokens inside, 1023 chars back)
[ 3]   ok      research_policy
[ 3]   context clear_tool_results: ~6192 → ~6105 tokens
[ 4] model 1482ms in=6097 (cache 4096) out=247 finish=tool_calls → complete_step, complete_step, complete_step
[ 4]   ok      complete_step
[ 4]   ok      complete_step
[ 4]   ok      complete_step
[ 4]   context clear_tool_results: ~6328 → ~6199 tokens
[ 5] model 1232ms in=6311 (cache 4224) out=160 finish=tool_calls → memory_view
[ 5]   ok      memory_view
[ 5]   context clear_tool_results: ~6406 → ~5668 tokens
[ 6] model 1966ms in=5822 (cache 4864) out=299 finish=tool_calls → update_claim_status
[ 6]   write update_claim_status key=run-20261228030213-a800:CLM-002:status:sent_to_adjuster
[sim] process killed at after_write (before checkpoint)
```

Checkpoint lúc chết: lượt 5, kế hoạch v1, 16 tin nhắn, side_effects đã biết: 0.

Trạng thái server sau lần 1:

```json
{
  "CLM-002": {
    "status": "sent_to_adjuster",
    "history": [
      {
        "by": "triage_agent",
        "reason": "Thiệt hại động cơ do thủy kích khi chủ xe tự nổ máy trong vùng ngập thuộc loại trừ [AUTO-1.2]; số tiền báo giá 95.000.000 đồng vượt ngưỡng xét nhanh 50.000.000 đồng [AUTO-4.1].",
        "key": "run-20261228030213-a800:CLM-002:status:sent_to_adjuster",
        "from": "new",
        "to": "sent_to_adjuster",
        "at": "2026-12-28T03:02:30.217Z"
      }
    ]
  }
}
```

### Lần 2 — process mới, chạy tiếp

```bash
node --env-file=.env src/cli/run-agent.mjs --resume run-20261228030213-a800
```

exit code 0

```text
run_resume run-20261228030213-a800 trace=85ae191f9b9ee1c0 CLM-002 mode=execute session=2
[ 6] model 1567ms in=5822 (cache 5632) out=49 finish=tool_calls → memory_view
[ 6]   ok      memory_view
[ 7] model 1527ms in=6048 (cache 5760) out=289 finish=tool_calls → update_claim_status
[ 7]   write update_claim_status key=run-20261228030213-a800:CLM-002:status:sent_to_adjuster (server replay)
[ 7]   ok      update_claim_status
[ 8] model 1683ms in=6383 (cache 6144) out=343 finish=tool_calls → complete_step
[ 8]   ok      complete_step
[ 8]   context clear_tool_results: ~6468 → ~6385 tokens
[ 9] model 1741ms in=6690 (cache 5760) out=257 finish=tool_calls → submit_triage
[ 9]   gate PASS adjuster_review
[ 9]   ok      submit_triage
exit finished turn=9 tokens=68427 cost=$0.0117 21.1s
```

Trạng thái server sau lần 2 (lịch sử của CLM-002 có **1** dòng):

```json
{
  "CLM-002": {
    "status": "sent_to_adjuster",
    "history": [
      {
        "by": "triage_agent",
        "reason": "Thiệt hại động cơ do thủy kích khi chủ xe tự nổ máy trong vùng ngập thuộc loại trừ [AUTO-1.2]; số tiền báo giá 95.000.000 đồng vượt ngưỡng xét nhanh 50.000.000 đồng [AUTO-4.1].",
        "key": "run-20261228030213-a800:CLM-002:status:sent_to_adjuster",
        "from": "new",
        "to": "sent_to_adjuster",
        "at": "2026-12-28T03:02:30.217Z"
      }
    ]
  }
}
```

Sổ idempotency của server:

```json
{
  "run-20261228030213-a800:CLM-002:status:sent_to_adjuster": {
    "tool": "update_claim_status",
    "fingerprint": "2f89ef74933ab560",
    "result": {
      "claim_id": "CLM-002",
      "status": "sent_to_adjuster",
      "history_length": 1
    },
    "at": "2026-12-28T03:02:30.217Z"
  }
}
```

PLAN.md cuối: [runs/run-20261228030213-a800/PLAN.md](runs/run-20261228030213-a800/PLAN.md) · trace: [runs/run-20261228030213-a800/trace.jsonl](runs/run-20261228030213-a800/trace.jsonl)

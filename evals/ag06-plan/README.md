# AG06 — kế hoạch có kiểu, mỗi bước có done_when kiểm được, lập lại kế hoạch khi bước thất bại

Code: [src/agent/runtime/plan.mjs](../../src/agent/runtime/plan.mjs).

```ts
Plan = { version, steps: Step[2..8] }
Step = { id: "s1".., goal: string, status: pending | done | failed, failures,
         done_when: { kind: "tool_ok", tool: "get_claim" | "check_documents" | "update_claim_status" | "request_documents" | "memory_view" }
                  | { kind: "subagent_ok" } | { kind: "status_written" } | { kind: "submitted" } }
```

- Agent viết kế hoạch bằng tool `update_plan`. Host kiểm bằng zod: id không trùng, tool kiểm được, ở chế độ plan không có bước ghi.
- `complete_step` không tin lời model: host chạy `checkDoneWhen` trên dữ liệu của lần chạy (đã có lời gọi tool thành công? agent con đã trả trích dẫn đã kiểm? đã ghi trạng thái?).
- Chưa đạt → lỗi nói còn thiếu gì. **Sai 2 lần ở cùng một bước → bước `failed`**, agent phải gọi lại `update_plan`. Phiên bản tăng, bước đã xong mà id và done_when giữ nguyên thì giữ trạng thái xong. Số lần lập lại kế hoạch ghi trong `state.replans` và trace (`plan` với `replan: true`).
- Gate tự đánh dấu xong các bước đã đạt và từ chối nộp khi còn bước chưa xong.

Ví dụ kế hoạch thật (DeepSeek viết, CLM-002): [../a02-resume/runs/](../a02-resume/runs/) → `PLAN.md`. Lập lại kế hoạch thật: CLM-021 khi chuyển plan → execute, agent gọi `update_plan` lần 2 để thêm bước ghi ([../a04-runtime/PLAN-EXECUTE-LOG.md](../a04-runtime/PLAN-EXECUTE-LOG.md), trace có `"replan":true`).

Test offline: "plan: done_when checked in code, two failures force a replan" (bước s2 báo xong khi chưa gọi check_documents → bị từ chối 2 lần → failed → kế hoạch v2).

# 3-week plan (exam days from the AIM DoD page)

| Days | Module | Build in this repo |
|---|---|---|
| done | G1 Prompting, G2 Skill | prompts/, evals/p0x, .claude/skills/claims-triage |
| D1–D5 | G3 Tool Calling, MCP | MCP server `claims-db` (get_claim, get_policy, search_clauses, update_claim_status with idempotency key); threat model + denied `approve_payout`; tool-selection eval |
| D6–D8 | G4 Agent | bounded loop with all exits, typed plan with done_when, checkpoints, pass@k eval, traces + failure taxonomy |
| D9–D10 | G5 Multi-agent | Coverage / Fraud / Document subagents in parallel; reconcile conflicts; vs single-agent cost/quality |
| D11–D12 | G6 Orchestrator | router + orchestrator-workers, budgets, rubric evaluator calibrated on 30–50 human ratings |
| D13 | G8 Harness, G9 RAG | Claude Agent SDK port vs home-made loop; clause RAG with citations and abstain |
| D14–D15 | G7 Workflow | end-to-end with tests, owner, kill switch, rollback, tracing, cost report |

# DoD map — evidence per item

Status: **✅ verified without API** (runs now, no API) · **🔑 needs credential** (runner written; run after `ant auth login`) · **📝 manual** (record from a real session)

## Running without an API key

See `docs/NO-API.md`. Rules baseline (offline mode removed 2026-12-29): `npm run eval:rules` (labelled route 100% upper bound, fresh 50%, 0 unsafe fast-tracks). Items marked 🔑 can be done by hand in Claude Code where noted (S04, T04 via `evals/manual/`); P02, P09, S03 still need the Claude API.

## G1 Prompting

| Item | Evidence | Status |
|---|---|---|
| P01 instructions / context / data separated with XML tags, explicit output contract | `prompts/claim-extract/1.0.0.md`, `prompts/coverage-decision/1.0.0.md`; contracts in `src/lib/schema.mjs` | ✅ |
| P02 diverse few-shot set, improvement on unchanged holdout | `prompts/claim-extract/examples.jsonl` (5 cases: complete, outpatient, vague, injection, two amounts); `evals/datasets/HOLDOUT.lock`; `npm run eval:p02` | 🔑 |
| P03 injection test matrix, which controls are code-enforced | `evals/p03-injection/matrix.jsonl` (10 vectors), `npm run eval:p03` (C1–C5 code controls), `--live` for model behaviour | ✅ offline · 🔑 live |
| Schema validation before downstream use | `src/lib/llm.mjs` (zod `safeParse` after structured output); `checkExtraction` before routing | ✅ |
| PE02/03/14 order stable → variable, long docs first, question last | System = role + instructions + examples (cached); user = clauses/policy first, claim, question last | ✅ |
| PE01/04 reader, purpose, length, missing-data value, reasons, no shouted rules | Both templates: reader stated, `unknown` / `insufficient_evidence`, each rule has a "lý do" | ✅ |
| PE12 structured outputs + escape hatch + code checks ranges/rules | `output_config.format`; `cannot_extract` / `insufficient_evidence`; `src/lib/rules.mjs` | ✅ |
| PE14/16 hallucination layers + abstention rate | quote-first evidence checked verbatim (`quote_not_in_source`, `quote_not_in_clause`); `insufficient_evidence` exact wording; abstention reported in eval results | ✅ code · 🔑 rate |
| PE07/08 effort sweep per route | `npm run eval:p09` → choose effort, record in `docs/DECISIONS.md` | 🔑 |
| PE18 versioned templates, strict render, escaped vars, id/version/hash logged | `src/lib/render.mjs`, `test/render.test.mjs`, `logs/llm-calls.jsonl` | ✅ |

## G2 Skill — `.claude/skills/claims-triage`

| Item | Evidence | Status |
|---|---|---|
| S01 spec-valid folder | `npm run eval:s01` — PASS, description 601/1024 | ✅ |
| S02 three-tier loading, SKILL.md small | SKILL.md 54 lines; `evals/s02-loading/TRACE.md` | ✅ size · 📝 trace |
| S03/S04 trigger tests + beats no-skill baseline | `evals/s04-trigger/prompts.jsonl` (26 labelled: 13 should, 13 should-not incl. near-misses and a "duyệt chi" request); `evals/s03-outcome/run.mjs` | 🔑 |
| S05 permission scope + degree of freedom per script | Table in SKILL.md; `check_triage.mjs` refuses paths outside `out/triage/` | ✅ |
| S06 default workflow + bounded feedback loop | SKILL.md steps 1–6, 2 fix rounds then `--give-up`; `evals/s06-loop/RUN-LOG.md` (one case stops at the limit) | ✅ |
| S07 owner, version, changelog, release evaluation | front matter `metadata.owner/version`; `CHANGELOG.md` | ✅ · add S03/S04 numbers after running |

## G3 Tool Calling, MCP

| Item | Evidence | Status |
|---|---|---|
| T01 clear names, descriptions, typed inputs, actionable errors | `npm run eval:t01`: schema lint 119/119 checks on 7 tools (`evals/t01-tool-design/LINT.md`; first run found 16 gaps → `LINT-before.md`); error catalog 18/18 paths actionable (`ERRORS.md`); generated reference `docs/TOOLS.md`; before/after selection accuracy `npm run eval:t04 -- --tools naive` vs designed | ✅ · 🔑 before/after accuracy |
| T02 configure an MCP server; host / client / server, transports, primitives | `evals/t02-mcp/` (README + `CLIENT-LOG.md`: client over **stdio and Streamable HTTP**, tools + resources + prompts, full JSON-RPC trace, `npm run eval:t02`); `.mcp.json`, `src/mcp/stdio.mjs`, `src/mcp/http.mjs`, `docs/MCP.md` | ✅ · 📝 screenshot of `/mcp` in Claude Code |
| T03 permissions decided by server and host; denied call log | `evals/t03-denied/` (README + `RUN-LOG.md`: 9 unauthorised calls denied on stdio and HTTP, 2 controls allowed, token-leak scan clean, `npm run eval:t03`); `.claude/settings.json` allow/ask/deny; `docs/THREAT-MODEL.md` | ✅ |
| T04 tool-selection accuracy on a labelled set | `evals/t04-tool-selection/README.md`: 30 cases × 3, DeepSeek flash — designed 88.9%, naive 87.8%; misses analysed | ✅ |
| AG03 tool_result per id, parallel results together, is_error actionable | `evals/ag03-tool-loop/` (README + live `RUN-LOG.md`: DeepSeek drives claims-db on 3 claims, parallel calls, schema error self-corrected, denied writes; invariants checked); `src/agent/tool-loop.mjs`, `src/agent/tool-loop-openai.mjs`; tests | ✅ |
| AG04/PE11 one tool per intent, pagination/truncation, idempotency key on every write, only needed tools | `evals/ag04-tool-shaping/README.md` (each rule → code → test) | ✅ |
| PE11 tool_choice auto + strict tools | `evals/pe11-tool-choice/README.md`; `tool_choice` auto + `strict: true` asserted in tests; DeepSeek loop auto-only | ✅ code · 🔑 no live Claude run |

## G4 Agent — `src/agent/runtime/`, overview `docs/AGENT.md`, visual walk-through `docs/agent-sim.html`

| Item | Evidence | Status |
|---|---|---|
| A01/AG02 bounded loop, every stop reason handled | `evals/a01-agent-loop/README.md` + `LIMITS-LOG.md`: live finished / step_cap / token_budget / time_limit; tests for every exit | ✅ |
| A02/A05/AG09 plan + state in files, resume, idempotency | `evals/a02-resume/README.md` + `RESUME-LOG.md`: killed after a write, resumed in a new process, server replay, history 1 entry | ✅ |
| A03 pass@k / pass^k eval | `evals/a03-agent-eval/RESULTS.md`: 8 tasks × 3, pass^3 100%, safety 100%, cost/turns/time per task | ✅ |
| A04 runtime choice, tool belt, plan vs execute | `evals/a04-runtime/README.md` + `PLAN-EXECUTE-LOG.md`; `config/agent.json` | ✅ |
| A05/AG05 context budget, clearing, compaction, cache | `evals/a05-context/README.md` + `CONTEXT-LOG.md`; 83% cache hit across live runs | ✅ |
| A06 hooks, permissions, human approval, completion gate | `evals/a06-guardrails/README.md`, `HOOK-LOG.md` (12/12), `PRESSURE-LOG.md` (3 live blocks) | ✅ |
| A07 subagent | `evals/a07-subagent/SUBAGENT-LOG.md` | ✅ |
| A08 trace + failure taxonomy | `evals/a08-observability/README.md`, `TAXONOMY.md` | ✅ |
| AG01 autonomy level, agent vs workflow | `docs/AGENT.md` | ✅ |
| AG06 typed plan, done_when, replan | `evals/ag06-plan/README.md` | ✅ |
| AG07 deterministic checks first, reflection cap 3 | `evals/ag07-verify/README.md` | ✅ |
| AG08 long-term memory | `evals/ag08-memory/README.md` + live snapshot | ✅ |

## G5 Multi-agent — `src/multi/`, overview `docs/MULTI-AGENT.md`, runbook `docs/MULTI-RUNBOOK.md`

| Item | Evidence | Status |
|---|---|---|
| M01 2–4 isolated parallel sessions, no file collisions | `evals/m01-sessions/README.md`: 3 sessions (tests / runbook / security review) in separate git worktrees on branches `m01/tests`, `m01/docs`, `m01/review`, one owned file each; `check.mjs` ownership + collision check; merged with no conflict, shared tests pass; findings verified with regression tests and fixed (`e968b16`) | ✅ |
| M02 delegation briefs: scope, tools, output contract, budget | `src/multi/briefs.mjs` (`BriefSchema`), `evals/m02-briefs/README.md` + real `briefs-CLM-007.json`; tools/ids/budget enforced in code; evidence checked; one retry with refined brief | ✅ |
| M03 reconcile conflicting outputs with evidence, log decisions | `src/multi/reconcile.mjs`, `evals/m03-reconcile/README.md` + real `decisions-CLM-007.jsonl`; factual / semantic / text conflicts; 48-run stats | ✅ |
| Quality gain vs single-agent baseline + extra token cost | `evals/g5-vs-single/RESULTS.md`: 24 claims × 2 — single 47/48 route with 1 unsafe fast-track, multi 46/48 with 0 unsafe; multi 0.47× tokens, 0.61× cost/time; v1→v2→v3 history and holdout-contamination note | ✅ · gain is safety, not accuracy |
| AG13 topology chosen in writing with expected token multiple | `docs/MULTI-AGENT.md` §1 (single / supervisor / hierarchical / handoff; estimate before measuring; measured multiple) | ✅ |
| AG14 MCP vs A2A; other agents' messages untrusted | `docs/MULTI-AGENT.md` §2–3; `evals/m01-sessions/REVIEW-untrusted-input.md`; tests | ✅ |

## G6 Orchestrator — `src/orch/`, overview `docs/ORCHESTRATOR.md`

| Item | Evidence | Status |
|---|---|---|
| O01 routing vs orchestrator-workers, written justification | `docs/ORCHESTRATOR.md` §1; code router first (`src/orch/router.mjs`: clarify / lookup / single / orchestrate); `evals/o01-routing/RESULTS.md`: 16 requests × 2, route 32/32; v4 (after the R13 fix): simple one-call baseline 62/62 facts at 3.0k tok vs orchestrator 62/62 at 33.7k tok → default = routing + one call, orchestrator only when evidence exceeds one context; fan-out log `fanout-R07.log` | ✅ · orchestrator does **not** beat the simple baseline on quality |
| O02 time, step, token, cost, concurrency budgets with fallbacks | `src/orch/resilience.mjs` (`Budget`, `classifyError`, backoff + jitter + retry-after, `CircuitBreaker`, retry allowance 20%), `evals/o02-resilience/README.md`: injected 429/503/401/budget logs + a real network outage; before/after fixes | ✅ |
| O03 rubric evaluator, bounded revision loop | `src/orch/synth.mjs`, `src/orch/evaluator.mjs`; weighted rubric (2 code + 3 judge criteria), threshold 0.8, ≤3 rounds, stop on gain < 0.02, best draft shipped; `evals/o03-evaluator/README.md` before 0.65 → after 1.0 | ✅ |
| Graceful degradation when a worker fails | logs B / C / outage: failed subtasks named in `gaps` (code adds them if the model forgets), status `degraded` / `budget_exhausted` / `partial`, escalate when nothing succeeded; tests | ✅ |
| AG11 fan-out cap, concurrency cap, per-worker timeout + step cap, compact summaries, failed subtasks named | `ORCH_DEFAULTS` (6 subtasks, concurrency 3, worker 5 turns / 25k tok / 60 s), `checkPlan`, `compactReport` (≈0.4–2.8k chars), `withGaps` | ✅ · worker token cap checked after each call (can overshoot one turn) |
| AG12 calibrate evaluator on 30–50 human ratings; different model/prompt; best not last | different prompt + fresh context + optional `deepseek-v4-pro` judge with fallback; best-not-last tested; `evals/o03-evaluator/rate.html` (37 real drafts) + `calibrate.mjs score` ready | ⚠️ Một phần — no human ratings yet |

Module rule (Skill): trigger precision/recall ≥ team threshold on ≥ 20 labelled prompts, beats baseline, scripts and permissions reviewed by a teammate → open a PR and ask a teammate to review.

## Tuần 4 · Workflow, Harness, RAG

| Mục DoD | Bằng chứng | Trạng thái |
|---|---|---|
| W01 workflow nối chuỗi + router, dừng ngay khi sai, nhánh dự phòng | `src/workflow/intake.mjs`, `router.mjs`; `evals/w01-workflow/STOP-LOG.md`; router 18/18 (5/5 dự phòng); gold 24/24 (lần đầu 22/24); `test/workflow.test.mjs` | ✅ |
| W02 song song hoặc evaluator + đo chất lượng so với chi phí | `src/workflow/parallel.mjs`; `evals/w02-parallel/results/w02-online.md` (A–E; E = flash + rule guard: 0 ca xét nhanh sai, $0.0024/hồ sơ) | ✅ |
| W03 giải pháp đã ship: test, owner, kill switch, rollback | https://claims-agent-drab.vercel.app; `docs/RUNBOOK.md`; `config/release.json`; `evals/w03-ops/DEPLOY-CHECK.md`; 163 test | ✅ · rollback chưa diễn tập trên production |
| W04 vận hành: bí mật, trace, báo cáo chi phí | `src/web/ops.mjs` (`x-trace-id`, log JSON có `usd`, `/api/metrics`, `/api/health`); log Vercel đã kiểm | ✅ |
| H01 các thành phần harness + quyền trong harness có sẵn | `docs/HARNESS.md`; `.claude/settings.json` + `guard.mjs`; `evals/a06-guardrails/HOOK-LOG.md`; `evals/h01-harness/claude-code-init.json` | ✅ · transcript Claude Code đầy đủ cần `/login` |
| H02 nạp skill 3 cấp, skill lỗi truy được | `src/agent/runtime/skills.mjs`; `evals/h02-skills/SKILL-LOG.md`; `test/skills.test.mjs` | ✅ |
| AG18 tự viết so với framework | `docs/HARNESS.md` | ✅ |
| R01 pipeline RAG + 3 câu trả lời có trích nguồn | `src/rag/`, `data/kb/`, `docs/RAG.md` | ✅ |
| R02 eval: recall@k, độ bám nguồn, câu không có đáp án | `evals/r02-groundedness/` (48 câu, 21% không có đáp án) | ✅ |
| PE15 prompt grounded | `src/rag/answer.mjs` | ✅ |
| PE14/AG17 long context hay retrieval; quy tắc dừng | `docs/RAG.md`, `src/rag/agentic.mjs` | ✅ |

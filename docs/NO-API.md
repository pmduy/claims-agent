# Running without a third-party API

> **Lịch sử.** Chế độ offline (Mode A bên dưới) đã bị gỡ khỏi app ngày 29/12/2026: app luôn gọi DeepSeek. Bộ quy tắc còn lại ở `src/lib/rule-guard.mjs`, chỉ làm lớp chặn và baseline cho eval (`npm run eval:rules`). Mode B (Claude Code qua MCP và skill) vẫn dùng được.

The app needs no API key. It has two ways to work without one, and keeps the Claude provider for when a key exists.

## Mode A — the app alone: offline rules (`LLM_PROVIDER=offline`, the default)

```
claim → offline provider (regex + keyword rules) → rules.mjs → computeRoute → route
```

- `src/lib/providers/offline.mjs` returns the same `ClaimExtraction` / `CoverageDecision` the Claude provider returns, so the rules, routing, MCP server, skill scripts and evals are unchanged.
- Every coverage rule cites a verbatim fragment of a clause; the fragment is checked against the policy text, so a policy edit cannot leave a false citation.
- When a rule is not sure it says `unknown` / `insufficient_evidence`. Result: more claims go to a person, never fewer.

**Measured** (`npm run eval:offline`, deterministic, ~1 ms per claim):

| | labelled 24 (rules written with these in view — upper bound) | fresh 8 (written after the rules were frozen) |
|---|---|---|
| route accuracy | 100% | 50% |
| unsafe fast-track | 0 | 0 |
| abstained (insufficient_evidence) | 8% | 63% |

The gap is the point: keyword rules do not generalise to new wording ("lùi trúng làm bẹp", "nước dâng… chìm nửa thân", "chó cắn"). They fail *safe* — those claims go to `request_documents`, not to a wrong decision. The fresh set is kept as it is; tuning rules on it would make it a second training set.

## Mode B — Claude Code is the agent (no key inside the app)

The app becomes tools: the `claims-db` MCP server (`.mcp.json`) and the `claims-triage` skill. Claude Code, on your existing plan, does the reading and judging.

1. Open this folder in Claude Code and approve the `claims-db` server; run `/mcp` → screenshot (**T02** evidence).
2. Ask "Phân loại hồ sơ CLM-002" → the skill loads, tools run; export the transcript (**S02** trace, agent evidence).
3. Trigger and tool-selection numbers by hand: `node evals/manual/make-sheets.mjs` writes `S04-trigger-sheet.md` (26 prompts) and `T04-tool-sheet.md` (30 prompts). Paste each prompt into a **new** session, fill the *observed* column, then `node evals/manual/score-sheets.mjs`.

Settings in `.claude/settings.json` deny `approve_payout` and ask before each write, so manual runs cannot change data without you.

## Mode C — Claude API (when a key exists)

`LLM_PROVIDER=claude` (or `--provider claude`). If the call fails (no credential, outage, refusal, invalid output), the same claim is re-run offline and marked `degraded`; a degraded claim is never fast-tracked.

## What still needs a model API

P02 (few-shot vs zero-shot), P09 (effort sweep) and S03 (skill vs no-skill baseline) measure prompts sent to the Claude API; they cannot be reproduced offline or by hand at the same fidelity.

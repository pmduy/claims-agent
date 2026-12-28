# claims-agent

Training project (AIM L2c → L3a): an AI assistant that triages insurance claims — intake, coverage check with citations, fraud/injection flags, and a code-decided route (`fast_track`, `request_documents`, `adjuster_review`). It never approves or pays anything. All data in `data/` is synthetic.

## Setup

```bash
npm install
```

No API key is needed: the default provider is offline rules (`LLM_PROVIDER=offline`), and Claude Code can act as the agent through the MCP server and skill — see [docs/NO-API.md](docs/NO-API.md). For the Claude provider (`LLM_PROVIDER=claude`):

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## Run

| Command | What | API? |
|---|---|---|
| `npm test` | offline tests: rendering, rules, route vs gold for all 24 claims, S01, P03 | no |
| `npm run triage -- CLM-007 --dry-run` | print the rendered prompt with template id/version/hash | no |
| `npm run triage -- CLM-007` | full pipeline for one claim (offline provider) | no |
| `npm run triage -- CLM-007 --provider claude` | same with Claude; falls back to offline, never fast-tracks when degraded | yes |
| `npm run eval:offline` | offline provider on 24 labelled + 8 fresh claims | no |
| `npm run eval:deepseek` | same sets through DeepSeek (key in `.env`, see [docs/PROVIDERS.md](docs/PROVIDERS.md)) | DeepSeek key |
| `npm run eval:manual` / `eval:manual:score` | fill-in sheets for S04/T04 run by hand in Claude Code | no |
| `npm run eval:p02` / `eval:p09` | few-shot vs zero-shot; effort sweep | yes |
| `npm run eval:p03` (`-- --live`) | injection matrix: code controls (and model) | offline / yes |
| `npm run eval:s01` | skill spec validation | no |
| `npm run eval:s03` / `eval:s04` | skill outcome vs baseline; trigger precision/recall | yes |
| `node evals/s06-loop/run.mjs` | bounded fix-loop demo → RUN-LOG.md | no |
| `npm run mcp` | start the claims-db MCP server (stdio) | no |
| `npm run eval:t01` | tool schema lint + error catalog | no |
| `npm run eval:t03` | denied unauthorised calls → RUN-LOG.md | no |
| `npm run agent -- CLM-002 [--approve-writes]` | tool loop over MCP for one claim | yes |
| `npm run eval:t04` | tool-selection accuracy (30 labelled cases) | yes |

In Claude Code, ask e.g. "Xử lý giúp tôi hồ sơ CLM-002" and the `claims-triage` skill runs.

## Layout

```
data/            policies (4) and claims (24), synthetic
prompts/         versioned templates + few-shot examples
src/lib/         render, schema, rules (code controls), clauses, llm, triage pipeline
src/lib/providers/  offline (rules, default), claude and deepseek adapters
src/mcp/         claims-db MCP server (tools, resources, prompt), state + audit
src/agent/       MCP bridge (strict tools) and manual tool loop
.claude/skills/claims-triage/   SKILL.md, references, scripts, CHANGELOG
evals/           p02 p03 p09 s01 s02 s03 s04 s06 + locked holdout
docs/            DOD-MAP, DECISIONS, PLAN, MCP, THREAT-MODEL
```

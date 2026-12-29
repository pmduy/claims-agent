# Model providers

One pipeline, two interchangeable providers. Rules, routing, the MCP server and the evals do not change; only `src/lib/providers/*` does.

| `LLM_PROVIDER` | Needs | Structured output | Notes |
|---|---|---|---|
| `deepseek` (default) | `DEEPSEEK_API_KEY` | JSON mode (valid JSON, schema **not** enforced) → zod check → one repair round with the errors | OpenAI-compatible API; two models chosen per task (below); endpoint `DEEPSEEK_BASE_URL` |
| `claude` | `ant auth login` or `ANTHROPIC_API_KEY` | `output_config.format` json_schema, then zod check | model `CLAIMS_MODEL` (default `claude-opus-5-6`) |

## DeepSeek: model per task

| Task | Model | Why |
|---|---|---|
| Extract facts from the notice | `deepseek-flash` (`DEEPSEEK_MODEL_FAST`) | Runs on every claim; mostly copying dates, amounts and event type with quotes — cheap and fast is enough |
| Coverage decision against clauses | `deepseek-v4-pro` (`DEEPSEEK_MODEL_PRO`) | Reads scope and exclusions, must quote clause text verbatim; mistakes here cost the most |
| Extraction escalation | flash → pro | When flash still fails the schema after its repair round, or returns a status other than `ok` (a second, stronger read before asking the customer for more). Not on auth/billing errors (`401/402/403`, no key): a stronger model cannot fix those. If pro also fails, flash's abstention is kept. |

Every log line in `logs/llm-calls.jsonl` records `model`, `tier` (fast/pro) and `escalated_from`, and the provider eval reports `escalated_to_pro`, so the cost of the routing is visible. If the model names on your account differ, set the two env vars; nothing else changes.

Any provider failure (no key, HTTP error, timeout, invalid output after repair) sends the claim to `adjuster_review` with the reason (`failed` in the result). There is no substitute answer. The offline mode was removed on 2026-12-29.

The old rules remain as a **rule guard** (`src/lib/rule-guard.mjs`): when the model would fast-track a claim and the rules read it differently, the claim goes to an adjuster. The guard never answers on its own and never loosens a route. The evals also use it as a no-model baseline (`npm run eval:rules`).

## Setting a key — on your machine only

Never paste a key into chat, an issue, a commit or a file that is tracked. Put it in `.env` (ignored by git):

```bash
cp .env.example .env      # then edit .env and fill DEEPSEEK_API_KEY=
```

Node loads it with `--env-file`:

```bash
node --env-file=.env src/cli/triage.mjs CLM-002 --provider deepseek
npm run eval:deepseek     # same as: node --env-file=.env evals/offline/run.mjs --provider deepseek
```

Set a spending limit on the provider's console. The key is read only from the environment, sent only in the `Authorization` header, masked in error text and never written to `logs/llm-calls.jsonl` (each line logs provider, model, template id/version/hash, tokens, ok/reason).

If a key was ever pasted anywhere else (chat, screenshot), revoke it on the provider's console and create a new one.

## Measured (2026-12-28)

Provider eval, same 24 labelled + 8 fresh claims, same rules and routing:

| | rules baseline (then the offline mode) | DeepSeek (flash → v4-pro) |
|---|---|---|
| route — labelled 24 | 100% (rules written with these in view) | 91.7% |
| route — fresh 8 | 50% | **100%** |
| extraction all fields — fresh 8 | 50% | 100% |
| unsafe fast-track | 0 | 0 |
| citation errors caught by code | 0 | 2 (claim sent to a person, not fast-tracked) |
| escalated flash → pro | — | 2 of 32 |
| time per claim | ~1 ms | ~45–57 s (v4-pro reasons ~4k tokens on coverage) |

Results: `evals/offline/results/offline-latest.md`, `evals/offline/results/provider-deepseek-latest.md`.

## Comparing providers

```bash
npm run eval:rules        # no-model baseline
npm run eval:deepseek     # DeepSeek
node evals/offline/run.mjs --provider claude
```

Each writes `evals/offline/results/<provider>-latest.md` with the same table: extraction, decision and route accuracy on 24 labelled + 8 fresh claims, unsafe fast-tracks, share sent to a person, abstentions, citation errors, provider failures and latency.

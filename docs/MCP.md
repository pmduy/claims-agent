# claims-db over MCP (T02)

## Host, client, server

| Role | In this project | What it does |
|---|---|---|
| **Host** | Claude Code (via `.mcp.json`) or our own `src/cli/agent.mjs` | Runs the model, decides which servers to start, owns permissions (`.claude/settings.json`, `approveWrite`), shows results to the user |
| **Client** | One `Client` object per server inside the host (`src/agent/mcp-bridge.mjs`) | Keeps a 1:1 JSON-RPC session with one server: `initialize`, `tools/list`, `tools/call`, `resources/read`, `prompts/get` |
| **Server** | `src/mcp/server.mjs` (claims-db) | Exposes claim data and actions; enforces role, scope, validation and idempotency in code |

The model never talks to the server directly: it emits `tool_use`, the host checks permissions, the client calls the server, and the host returns a `tool_result`.

## Transports

| Transport | Used here | When |
|---|---|---|
| **stdio** | `src/mcp/stdio.mjs`; host spawns it as a child process | Local tools; no network port; the process inherits the host's env (role/scope). stdout is the protocol, so logs go to stderr |
| **Streamable HTTP** | `src/mcp/http.mjs`; `POST /mcp` on 127.0.0.1, stateless, bearer token → role decided by the server | Remote/shared server used by many hosts or users: one HTTP endpoint, optional SSE streaming, must authenticate every request (here a static token; in production OAuth per user) |
| In-memory | tests and evals | Same protocol without a process, for fast deterministic tests |
| HTTP+SSE (old) | no | Deprecated; only for old clients |

### stdio or Streamable HTTP?

- **stdio** when the server runs on the same machine as the host and serves one user: Claude Code spawning `claims-db` from `.mcp.json`. No port, no network auth; the operator sets role/scope in the env; the server dies with the host.
- **Streamable HTTP** when several hosts or users share one server, or it runs elsewhere (a claims back office service). It needs authentication on every request, TLS outside localhost, and the server — not the client — decides the role from the credential. Here: `CLAIMS_MCP_TOKENS="<token>:triage_agent:auto"`; an `X-Role` header from the client is ignored.

## Primitives

| Primitive | Who triggers it | claims-db |
|---|---|---|
| **Tools** | the model | `search_claims` (paginated), `get_claim`, `search_policy_clauses`, `check_documents`, `update_claim_status`*, `request_documents`*, `approve_payout` (adjuster role only) — *writes need `idempotency_key` |
| **Resources** | the host / user attaches them | `claim://{claim_id}`, `policy://{policy_id}` (full text; tools return truncated text) |
| **Prompts** | the user (slash command) | `triage-claim(claim_id)` |

## Tool design rules applied (T01, AG04, PE11)

- One tool per user intent; names are verbs + object; descriptions say *when* to use the tool and what comes back.
- Typed inputs: enums for statuses, documents and incident types; integers with ranges; every field described.
- Errors say what went wrong and what to do next ("gọi search_claims để xem các mã hợp lệ", "Không thử lại").
- Outputs: readable ids (CLM-002, AUTO-1.2), lists paginated (≤ 10, `next_cursor`), long text truncated with a pointer to the resource.
- Each role gets only the tools it needs; annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`) tell the host which calls need approval.
- On the API side: `strict: true`, `tool_choice: auto` (Opus 5.6 rejects forced choice); schemas are made strict-compatible in `mcp-bridge.mjs` and the server still enforces ranges.

## Try it

```bash
npm run eval:t01                      # schema lint + error catalog → evals/t01-tool-design/*.md
npm run docs:tools                    # regenerate docs/TOOLS.md from tools/list
npm run eval:t02                      # client over stdio + HTTP, all three primitives → evals/t02-mcp/CLIENT-LOG.md
npm run eval:t03                      # denied calls against the real stdio server → evals/t03-denied/RUN-LOG.md
npm run agent -- CLM-002              # tool loop; writes are denied unless --approve-writes
npm run eval:t04 -- --trials 3        # tool-selection accuracy (needs a Claude credential)
npm run eval:t04 -- --tools naive     # same cases with a poorly designed tool set, for comparison
```

In Claude Code: open this folder, approve the `claims-db` server, then run `/mcp` to see it and ask "Phân loại hồ sơ CLM-002".

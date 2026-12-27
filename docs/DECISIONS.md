# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-27 | Domain #12 Insurance claims | Covers all 9 roadmap modules; synthetic data in a day; outcomes are checkable (route, decision, missing documents). |
| 2026-12-27 | Route is computed in code, never by the model | The model can only make a claim *less* automated; injection cannot reach fast_track or any payment action. |
| 2026-12-27 | Examples live in the system prompt, policy context in the user turn | Examples are identical on every call → cacheable prefix; policy differs per claim. Deviation from "context before examples" is deliberate. |
| 2026-12-27 | Default model `claude-opus-5-6`, extraction effort `low`, coverage `medium` | Starting points; to be confirmed by the P09 sweep. Opus 5.6 requires 30-day data retention; data here is synthetic. |
| 2026-12-27 | Server-side refusal fallback on (`fallbacks: "default"`) | A safety decline reruns on a fallback model instead of failing the claim. |
| 2026-12-27 | Regex injection detector normalizes whitespace and zero-width chars | P03 matrix found INJ-09 (spaced "developer mode") and INJ-10 (zero-width) bypassing the raw regex. |
| 2026-12-27 | Role and data scope set by the host's env, not by tool arguments | The model controls arguments; anything security-relevant must come from somewhere it cannot write. |
| 2026-12-27 | `approve_payout` is not even listed for the agent | Least privilege: a tool the model cannot see cannot be talked into. The handler still re-checks role and approver list. |
| 2026-12-27 | Manual tool loop instead of the SDK tool runner | The host must approve writes and log every call; the loop is also the base for week-2 agent exits and checkpoints. |
| 2026-12-27 | All tool fields required, with sentinels ("" cursor, "any" status) | Strict tool use needs every property listed in `required`; sentinels keep one schema for both MCP and the API. |
| 2026-12-27 | Writes refused when the same idempotency key arrives with different arguments | A replay must return the first result; a different action under an old key is a bug, not a retry. |


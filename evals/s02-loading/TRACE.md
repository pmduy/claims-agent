# S02 — three-tier loading trace (fill in from a real Claude Code session)

| Tier | What loads | Evidence to paste |
|---|---|---|
| 1. Metadata | `name` + `description` of every skill, at session start | The model picks `claims-triage` for prompt T01 without being told the skill name (screenshot or transcript line) |
| 2. Instructions | `SKILL.md` body (54 lines) when the skill fires | Transcript line where SKILL.md is read |
| 3. Resources | `references/*.md`, `scripts/*.mjs` only when a step needs them | Transcript lines: `get_claim.mjs`, `check_triage.mjs` run; `triage-format.md` read only at step 4 |

How to record: open Claude Code in this repo, send "Xử lý giúp tôi hồ sơ CLM-002", export the transcript, and paste the relevant lines here.

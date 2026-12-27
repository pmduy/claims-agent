# Changelog — claims-triage

Owner: pmduy

## 0.1.0 — 2026-12-27
- First release: 6-step workflow, 4 scripts (3 read-only, 1 writes only the triage file it is given), bounded fix loop (2 rounds, then `--give-up`).
- Release evaluation: S01 spec validation PASS (offline). S04 trigger and S03 outcome evals are written and need a Claude credential to run; results go here when run.

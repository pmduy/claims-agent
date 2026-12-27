# T01 tool schema lint

7 tools, 119 checks, **16 failed**. Source: `tools/list` from the claims-db server (adjuster role, so every tool is included).

| tool | checks passed | failed |
|---|---|---|
| `search_claims` | 17/17 | — |
| `get_claim` | 9/10 | description says what comes back or what it does not do |
| `search_policy_clauses` | 15/15 | — |
| `check_documents` | 18/19 | param claim_id: id says its format |
| `update_claim_status` | 16/19 | description says when to use it; param claim_id: described or enum; param claim_id: id says its format |
| `request_documents` | 15/19 | description says when to use it; param claim_id: described or enum; param claim_id: id says its format; param idempotency_key: described or enum |
| `approve_payout` | 13/20 | description says what comes back or what it does not do; param claim_id: described or enum; param claim_id: id says its format; param amount_vnd: described or enum; param approver_id: described or enum; param approver_id: id says its format; param idempotency_key: described or enum |

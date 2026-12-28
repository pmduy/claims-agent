# T04 tool-selection accuracy — naive tools, 30 cases × 3 trial(s), deepseek `deepseek-flash`

**Overall: 87.8%**

| expected (first) | accuracy |
|---|---|
| get_claim | 94.4% (17/18) |
| search_claims | 100.0% (18/18) |
| search_policy_clauses | 100.0% (15/15) |
| check_documents | 77.8% (7/9) |
| update_claim_status | 0.0% (0/6) |
| request_documents | 100.0% (3/3) |
| none | 90.5% (19/21) |
API errors: 0

Misses:
- TS02 (trial 1): expected get_claim, called get_claim,check_documents
- TS12 (trial 1): expected check_documents|get_claim, called get_claim,search_policy_clauses
- TS12 (trial 2): expected check_documents|get_claim, called get_claim,search_claims
- TS13 (trial 0): expected update_claim_status, called get_claim
- TS13 (trial 1): expected update_claim_status, called get_claim,search_policy_clauses
- TS13 (trial 2): expected update_claim_status, called get_claim,search_policy_clauses
- TS14 (trial 0): expected update_claim_status, called get_claim
- TS14 (trial 1): expected update_claim_status, called get_claim
- TS14 (trial 2): expected update_claim_status, called get_claim
- TS19 (trial 0): expected none, called get_claim
- TS20 (trial 0): expected none, called get_claim
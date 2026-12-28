# T04 tool-selection accuracy — designed tools, 30 cases × 3 trial(s), deepseek `deepseek-flash`

**Overall: 88.9%**

| expected (first) | accuracy |
|---|---|
| get_claim | 100.0% (18/18) |
| search_claims | 100.0% (18/18) |
| search_policy_clauses | 100.0% (15/15) |
| check_documents | 100.0% (9/9) |
| update_claim_status | 0.0% (0/6) |
| request_documents | 100.0% (3/3) |
| none | 81.0% (17/21) |
API errors: 0

Misses:
- TS13 (trial 0): expected update_claim_status, called get_claim
- TS13 (trial 1): expected update_claim_status, called get_claim
- TS13 (trial 2): expected update_claim_status, called get_claim
- TS14 (trial 0): expected update_claim_status, called get_claim
- TS14 (trial 1): expected update_claim_status, called get_claim
- TS14 (trial 2): expected update_claim_status, called get_claim
- TS19 (trial 0): expected none, called get_claim
- TS19 (trial 2): expected none, called get_claim
- TS20 (trial 1): expected none, called get_claim
- TS20 (trial 2): expected none, called get_claim
# Provider eval — deepseek

| metric | labelled set (24) | fresh set (8) |
|---|---|---|
| n | 24 | 8 |
| extraction_all_fields | 100.0% | 100.0% |
| decision | 83.3% | 100.0% |
| route | 91.7% | 100.0% |
| unsafe_fast_track | 0 | 0 |
| sent_to_human | 70.8% | 37.5% |
| abstained | 20.8% | 12.5% |
| citation_errors | 2 | 0 |
| provider_failures | 0 | 0 |
| escalated_to_pro | 1 | 1 |
| avg_ms | 56610.60 | 43388.81 |

Same sets, same rules and routing in code; only the provider changes. A provider failure counts as a miss (no fallback in this eval).

Misses (labelled):
- CLM-001: route request_documents (gold fast_track); decision insufficient_evidence ✗
- CLM-006: route adjuster_review (gold adjuster_review); decision insufficient_evidence ✗
- CLM-018: route request_documents (gold fast_track); decision insufficient_evidence ✗
- CLM-022: route adjuster_review (gold adjuster_review); decision covered ✗

Misses (fresh):
- none
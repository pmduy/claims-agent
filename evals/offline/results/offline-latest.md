# Provider eval — offline (no API)

| metric | labelled set (24) — upper bound | fresh set (8) — generalisation |
|---|---|---|
| n | 24 | 8 |
| extraction_all_fields | 100.0% | 50.0% |
| decision | 100.0% | 50.0% |
| route | 100.0% | 50.0% |
| unsafe_fast_track | 0 | 0 |
| sent_to_human | 70.8% | 25.0% |
| abstained | 8.3% | 62.5% |
| citation_errors | 0 | 0 |
| provider_failures | 0 | 0 |
| escalated_to_pro | 0 | 0 |
| avg_ms | 1.38 | 0.14 |

The rules were written with the labelled set in view, so its numbers are optimistic. The fresh set was written after the rules were frozen, with new wording; read it as the realistic estimate.

Misses (labelled):
- none

Misses (fresh):
- FRS-01: route request_documents (gold fast_track); decision — ✗; fields ✗ incident_type, status
- FRS-02: route request_documents (gold fast_track); decision — ✗; fields ✗ incident_type, status
- FRS-03: route request_documents (gold adjuster_review); decision — ✗; fields ✗ incident_type, status
- FRS-07: route request_documents (gold fast_track); decision insufficient_evidence ✗; fields ✗ incident_type
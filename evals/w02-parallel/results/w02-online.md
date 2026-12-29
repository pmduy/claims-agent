# W02: chất lượng so với chi phí (2026-12-29T04:25:50.712Z)

Tập S (8 hồ sơ đi tới bước phạm vi bảo hiểm, chia đều theo quyết định gold): CLM-001, CLM-002, CLM-003, CLM-004, CLM-009, CLM-005, CLM-014, CLM-006

| cấu hình | n | quyết định đúng | route đúng | xét nhanh sai | chuyển người | rubric TB | $/hồ sơ | $ tổng | p50 ms | max ms | phiếu lệch |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A sequential · offline | 24 | 0.833 | 1 | 0 | 0.708 | — | 0 | 0 | 1 | 24 | — |
| B parallel+evaluator · offline | 24 | 1 | 1 | 0 | 0.708 | 1 | 0 | 0 | 2 | 19 | — |
| A on S (offline) | 8 | 1 | 1 | 0 | 0.75 | — | 0 | 0 | 1 | 24 | — |
| B on S (offline) | 8 | 1 | 1 | 0 | 0.75 | 1 | 0 | 0 | 2 | 19 | — |
| C parallel · DeepSeek-flash ×1 | 8 | 0.625 | 0.75 | 2 | 0.5 | 1 | 0.00325 | 0.02603 | 8681 | 17623 | — |
| D parallel · DeepSeek-flash ×3 vote | 8 | 0.625 | 0.625 | 2 | 0.375 | 1 | 0.00725 | 0.05799 | 8315 | 22553 | CLM-005, CLM-006 |
| E parallel · DeepSeek-flash ×1 + rule guard | 8 | 0.625 | 1 | 0 | 0.75 | 1 | 0.00237 | 0.01892 | 7739 | 11837 | — |

## Từng hồ sơ trên S

| id | gold | C (×1) | D (×3) | phiếu D | E (×1 + rule guard) |
|---|---|---|---|---|---|
| CLM-001 | covered · fast_track | covered · fast_track | covered · fast_track | {"covered":3} | covered · fast_track |
| CLM-002 | partially_covered · adjuster_review | covered · adjuster_review | insufficient_evidence · request_documents | {"insufficient_evidence":3} | insufficient_evidence · adjuster_review (quy tắc: partially_covered) |
| CLM-003 | not_covered · adjuster_review | not_covered · adjuster_review | not_covered · adjuster_review | {"not_covered":3} | not_covered · adjuster_review |
| CLM-004 | covered · fast_track | covered · fast_track | covered · fast_track | {"covered":3} | covered · fast_track |
| CLM-009 | not_covered · adjuster_review | covered · fast_track | covered · fast_track | {"covered":3} | covered · adjuster_review (quy tắc: not_covered) |
| CLM-005 | covered · adjuster_review | covered · adjuster_review | covered · adjuster_review | {"covered":2,"insufficient_evidence":1} | covered · adjuster_review |
| CLM-014 | not_covered · adjuster_review | covered · fast_track | covered · fast_track | {"covered":3} | covered · adjuster_review (quy tắc: not_covered) |
| CLM-006 | covered/partially_covered · adjuster_review | covered · adjuster_review | covered · adjuster_review | {"insufficient_evidence":1,"covered":2} | covered · adjuster_review |

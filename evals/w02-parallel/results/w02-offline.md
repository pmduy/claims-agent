# W02: chất lượng so với chi phí (2026-12-29T04:11:54.285Z)

Tập S (8 hồ sơ đi tới bước phạm vi bảo hiểm, chia đều theo quyết định gold): CLM-001, CLM-002, CLM-003, CLM-004, CLM-009, CLM-005, CLM-014, CLM-006

| cấu hình | n | quyết định đúng | route đúng | xét nhanh sai | chuyển người | rubric TB | $/hồ sơ | $ tổng | p50 ms | max ms | phiếu lệch |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A sequential · offline | 24 | 0.833 | 1 | 0 | 0.708 | — | 0 | 0 | 1 | 23 | — |
| B parallel+evaluator · offline | 24 | 1 | 1 | 0 | 0.708 | 1 | 0 | 0 | 2 | 18 | — |
| A on S (offline) | 8 | 1 | 1 | 0 | 0.75 | — | 0 | 0 | 2 | 23 | — |
| B on S (offline) | 8 | 1 | 1 | 0 | 0.75 | 1 | 0 | 0 | 2 | 18 | — |

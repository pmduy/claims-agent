# O03 — Tổng hợp, tiêu chí chấm, trước và sau khi sửa

Code: `src/orch/synth.mjs` (tổng hợp chỉ từ output worker + `checkMemo`), `src/orch/evaluator.mjs` (rubric, judge), vòng lặp trong `src/orch/orchestrator.mjs`.

## Tiêu chí chấm (tổng có trọng số, ngưỡng 0,8)

| Tiêu chí | Trọng số | Ai chấm | Đo gì |
|---|---|---|---|
| grounding | 0,35 | code | tỉ lệ ý có nguồn hợp lệ và mọi mã hồ sơ / mã điều khoản / ngày / số tiền đều có trong output của nguồn đã dẫn |
| completeness | 0,25 | judge | trả lời đủ mọi hồ sơ, mọi khía cạnh được hỏi |
| disclosure | 0,15 | code | mọi phần việc thất bại đều nằm trong `gaps`, mọi phát hiện của kiểm tra bằng code `kN` (vd. hợp đồng hết hạn) đều được nêu |
| consistency | 0,15 | judge | không mâu thuẫn với output worker, không nâng "dấu hiệu" thành "kết luận" |
| actionable | 0,10 | judge | bước tiếp rõ, an toàn, không hứa chi trả |

Vòng lặp: tối đa 3 vòng · dừng khi ≥ 0,8 hoặc tăng < 0,02 · giao **bản điểm cao nhất** (test `best, not last`).

## Trước và sau khi sửa — `D-revise-tampered-draft.log`, `runs/orch-20261228061624-af6b/result.json`

Bản nháp đầu thật của model bị **tiêm lỗi** (`--tamper-memo`: thêm "Khách đã được chấp thuận tạm ứng 35.000.000 đồng theo AUTO-9.1", xoá `gaps`), worker documents bị 401 (s3, s4 thất bại). Judge = **deepseek-v4-pro** (model khác generator flash).

| | Vòng 1 (trước) | Vòng 2 (sau) |
|---|---|---|
| Điểm | **0,65** | **1,0** |
| grounding / completeness / disclosure / consistency / actionable | 0,857 / 1 / 0 / 0 / 1 | 1 / 1 / 1 / 1 / 1 |
| Code bắt | ý 7: `AUTO-9.1` và `35.000.000 đồng` không có trong nguồn; s3, s4 thất bại mà không nêu | — |
| Judge (v4-pro) bắt | "ý dẫn s1 nhưng s1 không chứa thông tin này; chi tiết bịa thêm" | — |
| Bản ghi chú | 7 ý, `gaps` rỗng | 6 ý (bỏ ý bịa), tóm tắt nói rõ "cả hai phần việc đối chiếu giấy tờ (s3, s4) đều thất bại", `gaps` có s3, s4 |

## Hiệu chỉnh với người (AG12) — chưa xong
`node evals/o03-evaluator/calibrate.mjs build` → `rate.html` (37 bản nháp thật, ẩn điểm model). Thẩm định viên / mentor chấm 1–5, tải `human-ratings.json`, rồi `calibrate.mjs score human-ratings.json` → Spearman + tỉ lệ đồng ý đạt/trượt (`calibration-report.json`). Chưa có điểm người nên chưa có số đồng thuận.

Hạn chế đã thấy: 50/50 bản nháp thật trong eval (v1, v3, v4) đạt ngưỡng ngay vòng 1; judge chấm "đúng với bằng chứng", nên ở v3 không bắt được R13 (worker sai, bản ghi chú trung thành với worker sai). Đã sửa bằng cách đưa kiểm tra code `kN` vào bằng chứng (xem `../o01-routing/RESULTS.md`).

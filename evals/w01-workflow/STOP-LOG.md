# W01: log một lần dừng đúng ở bước giữa

Hồ sơ mẫu **CLM-102** (hợp đồng POL-AUTO-002 hết hạn 31/10/2026, sự việc ngày 05/12/2026). Chạy offline, 0 đ:

```bash
npm run wf:run -- CLM-102
```

Luồng đi qua `route → screen → extract`, rồi **dừng tại bước `rules`** (bước 4/8) vì ngày sự việc nằm ngoài thời hạn hợp đồng. Các bước `retrieve`, `coverage` (bước tốn tiền nhất khi dùng model), `decide`, `draft` **không chạy**. Hồ sơ được giao cho hàng chờ `adjuster_review` kèm lý do.

Màn hình:

```
✓ route     auto_claim (tin cậy 1, ngưỡng 0.6) → claim_pipeline
✓ screen    không có chỉ dẫn lạ trong lời khai
✓ extract   collision, ngày 2026-12-05, 9.500.000 đ
■ DỪNG tại rules [date_outside_policy] → adjuster_review: date_outside_policy: 2026-12-05 ∉ 2025-11-01..2026-10-31
```

Trace JSONL (`/runs/workflow/wf-2026-12-29-1cedd1d4.jsonl`, trace id `wf-2026-12-29-1cedd1d4`):

```json
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"start","provider":"offline","policy_id":"POL-AUTO-002"}
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"step","step":"route","ms":0,"gate":"pass","note":"auto_claim (tin cậy 1, ngưỡng 0.6) → claim_pipeline"}
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"step","step":"screen","ms":0,"gate":"pass","note":"không có chỉ dẫn lạ trong lời khai"}
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"step","step":"extract","ms":0,"gate":"pass","note":"collision, ngày 2026-12-05, 9.500.000 đ"}
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"stop","stopped_at":"rules","stop_code":"date_outside_policy","why":"date_outside_policy: 2026-12-05 ∉ 2025-11-01..2026-10-31","route":"adjuster_review"}
{"trace_id":"wf-2026-12-29-1cedd1d4","claim_id":"CLM-102","t":0,"event":"end","stopped_at":"rules","stop_code":"date_outside_policy","route":"adjuster_review"}
```

Vì sao dừng ở đây là đúng: quy tắc thời hạn hợp đồng là quy tắc cứng (code, không phải model). Gọi bước coverage cho hồ sơ này chỉ tốn tiền và có thể cho ra câu "được bồi thường" sai, vì model đọc điều khoản phạm vi mà không biết hợp đồng đã hết hạn.

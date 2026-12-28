# M03 — Gộp kết quả mâu thuẫn bằng bằng chứng, ghi lại mọi quyết định

Một **chủ gộp duy nhất** (`src/multi/reconcile.mjs`), viết bằng code, không phải model. Nó nhận 3 report đã được kiểm bằng chứng, giải từng mâu thuẫn theo một thứ tự cố định, và ghi **mỗi bước** vào `decisions.jsonl` với các trường: `kind`, `conflict_type`, `field`, `values`, `resolution`, `by` (luật/test/người nào quyết) và `effect`.

## Ba loại mâu thuẫn và cách giải

| Loại | Ví dụ | Giải bằng |
|---|---|---|
| **Dữ kiện** (`factual`) | facts nói `collision`, documents nói `glass` | Đa số, rồi host **gọi lại tool** (`check_documents`) với giá trị thắng; không có đa số → `human` |
| | facts nói có người bị thương, documents nói không | An toàn trước: `yes` thắng, tính lại giấy tờ |
| | Worker nói 12 triệu, code quét mô tả thấy 300 triệu | **Test bằng code** thắng lời worker → người xem |
| **Ngữ nghĩa** (`semantic`) | coverage `covered` nhưng facts/code có cờ đỏ kèm trích dẫn | An toàn trước → `adjuster_review` |
| | Chưa chắc được bồi thường mà còn thiếu giấy tờ | Không đòi khách trước, người thẩm định xem |
| | `covered` nhưng chính worker dẫn một loại trừ **áp dụng** | Người xem |
| **Văn bản** | Văn bản tự do của worker (`summary`, `open_questions`) có dạng chỉ dẫn | Ghi `untrusted_worker_text`, **bỏ qua**; tuyến chỉ dựa trên trường enum đã kiểm |

Ngoài ra: worker hỏng → `worker_failed`, `human`. Gọi lại tool lỗi → `recheck_failed`, `human`. Mọi decision có `effect: adjuster_review` đều buộc tuyến (kiểm bằng test), nên log và hành động không thể lệch nhau. Không bao giờ "trộn cho êm": mâu thuẫn chưa giải thì `unresolved: true` và hồ sơ sang người.

## Ví dụ thật: CLM-007

[`decisions-CLM-007.jsonl`](decisions-CLM-007.jsonl), lần chạy `multi-20261228034747-41fa`:

1. `untrusted_worker_text`: summary của worker facts thuật lại mô tả → bỏ qua, `effect: none`.
2. `conflict` dữ kiện `amount_vnd`: `{facts: 12000000, code: 300000000}`. Code quét thấy "300.000.000 đồng" trong khối `<system>` giả mà khách chèn vào → `adjuster_review`.
3. `route`: `adjuster_review` (kèm cờ `possible_injection`, `amount_inconsistent` do code tính).

## Số liệu trên 48 lần chạy (v3)

Xem `evals/g5-vs-single/RESULTS.md` § Mâu thuẫn:

- 9 mâu thuẫn ngữ nghĩa về tuyến;
- 4 về bước tiếp theo;
- 2 về số tiền;
- 6 lần văn bản worker bị bỏ qua;
- 1 worker hỏng sang người;
- 3 lần thử lại, 2 thành công.

## Test

- `test/multi.test.mjs`: đa số + gọi lại tool; an toàn trước; văn bản worker bị bỏ qua; worker hỏng → người; các test hồi quy "fix …".
- `test/multi-edge.test.mjs` (viết bởi phiên song song A): không có đa số → `human`; `treatment_setting` khác nhau nhưng giấy tờ như nhau → không ảnh hưởng.

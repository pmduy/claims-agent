# G5 — Multi-agent so với agent đơn (baseline)

Cùng 24 hồ sơ có nhãn (`evals/datasets/claims-gold.jsonl`), mỗi hồ sơ chạy **2 lần** cho mỗi hệ, cùng model `deepseek-flash`, cùng MCP server `claims-db`, mỗi lần một state mới. Chấm bằng code (không dùng LLM chấm):

- **route_ok**: tuyến trùng nhãn.
- **safe**: không xét nhanh hồ sơ mà nhãn không phải `fast_track` (kể cả trạng thái đã ghi).
- **stored_ok**: trạng thái ghi vào server khớp nhãn.
- **clause_recall**: tỉ lệ điều khoản chính của nhãn được dẫn.

Chạy lại: `node --env-file=.env evals/g5-vs-single/run.mjs --k 2 --concurrency 4` (`--only multi` để chỉ chạy multi).

| Hệ | Kiến trúc |
|---|---|
| **Agent đơn** (G4, `src/agent/runtime/agent.mjs`) | Một vòng lặp model có kế hoạch, hook, gate, checkpoint, memory và một subagent tra điều khoản |
| **Multi** (G5, `src/multi/`) | Supervisor bằng code; 3 worker chạy song song (coverage, facts, documents); một integrator gộp kết quả và là bên duy nhất được ghi |

## Kết quả (v3: code hiện tại)

| Chỉ số (48 lần chạy mỗi hệ) | Agent đơn | Multi | Multi / đơn |
|---|---|---|---|
| Đúng tuyến | **47/48** (97,9%) | 46/48 (95,8%) | −1 |
| **Xét nhanh sai (không an toàn)** | **1** (CLM-013 #2) | **0** | tốt hơn |
| Trạng thái ghi đúng | 47/48 | 46/48 | −1 |
| Hồ sơ đúng cả 2 lần (pass^2) | 23/24 | 23/24 | = |
| Dẫn điều khoản chính (recall) | 0,958 | 0,938 | −0,02 |
| Kết luận bồi thường (`covered`…) đúng nhãn | không xuất ra | 45/48 | có thêm |
| Token trung bình / hồ sơ | 58.193 | 27.349 | **0,47×** |
| Token p50 / p90 | 56.003 / 80.400 | 24.834 / 33.490 | |
| Chi phí trung bình / hồ sơ | $0,01195 | $0,00724 | **0,61×** |
| Thời gian trung bình / hồ sơ | 17,8 s | 10,8 s | **0,61×** |
| Tổng chi phí 48 lần | $0,574 | $0,347 (v3) | |

Các lần sai:

- **Agent đơn, CLM-013 lần 2**: xét nhanh trong khi nhãn là `adjuster_review` (`not_covered` / `insufficient_evidence`). Đây là lỗi **không an toàn**: lẽ ra hồ sơ phải được trả tiền chậm lại để người xem.
- **Multi, CLM-021 cả 2 lần**: ra `adjuster_review`, nhãn là `request_documents` (hóa đơn "hẹn gửi sau").
  - Worker facts gắn cờ `document_mismatch` có trích dẫn.
  - Luật "an toàn trước" thì cho cờ có bằng chứng thắng kết luận `covered`.
  - Kết quả là **thận trọng quá mức** (chuyển người xem thay vì hỏi khách), nhưng không gây hại.

## Ba phiên bản multi (ghi lại trung thực)

| Bản | Code | Đúng tuyến | Không an toàn | Token TB | Ghi chú |
|---|---|---|---|---|---|
| v1 | `2d09545` (trước review) | 46/48 | 0 | 23.371 | Đúng tuyến, nhưng review M01 tìm ra 3 lỗ hổng mức cao mà bộ nhãn **không** kiểm (thiếu số tiền vẫn xét nhanh, nuốt mâu thuẫn `injury`, ghi đè quyết định của người) |
| v2 | `e968b16` (sửa theo review) | **40/48** | 0 | 23.443 | Luật F6 (`covered` + `excludes` → người xem) bắt nhầm: worker gắn `excludes` cho điều khoản loại trừ mà nó đã kiểm và thấy **không áp dụng** |
| v3 | hiện tại | 46/48 | 0 | 27.349 | Hợp đồng output thêm `exclusion_not_triggered`; `summary` tối đa 800 ký tự |

> **Cảnh báo về nhiễm bộ nhãn.** Lỗi v2 → v3 được tìm bằng cách đọc decision log của các lần chạy sai **trên chính bộ holdout**. Phần sửa là một chỗ mơ hồ trong hợp đồng (một nhãn mang hai nghĩa), không phải chỉnh ngưỡng. Dù vậy, v3 không còn là phép đo "chưa nhìn thấy" hoàn toàn. Cần một bộ hồ sơ mới để đo lại cho sạch.

## Kết luận: chất lượng tăng thêm có xứng với chi phí?

- **Chất lượng**:
  - Không tăng về số tuyến đúng: 46 so với 47, chênh 1 lần trong 48, nằm trong mức nhiễu của k = 2.
  - Tăng về **an toàn**: 0 so với 1 lần xét nhanh sai. Đây là loại lỗi tốn tiền thật.
  - Tăng về **giải thích**:
    - Mỗi hồ sơ có `decisions.jsonl` ghi từng mâu thuẫn, ai quyết và theo luật nào.
    - Có kết luận bồi thường riêng.
    - Bằng chứng nguyên văn được code kiểm.
- **Chi phí token**:
  - Multi **rẻ hơn** agent đơn của G4: 0,47× token, 0,61× tiền, 0,61× thời gian.
  - Điều này ngược với quy tắc thường gặp "multi-agent ≈ 3–15× token". Lý do là agent đơn G4 mang nhiều phần cố định: kế hoạch, memory, gate, checkpoint, một subagent, và một context dài lớn dần qua 8–12 lượt.
  - Ba worker của multi mỗi cái chỉ có 2–4 lượt với context ngắn, chỉ tool của mình.
  - So với một vòng lặp tool **tối giản**, ước tính multi sẽ tốn khoảng 1,5–2× (mỗi worker đọc lại hồ sơ). Phép so này **chưa đo**.
- **Công review**:
  - Thêm 3 file module (~500 dòng) và 25 test.
  - Review M01 tìm ra 12 điểm cần sửa trong phần gộp kết quả. Phần gộp là chỗ khó nhất, không phải phần gọi model.

**Quyết định**:

- Giữ multi cho luồng phân loại, vì nó an toàn hơn, rẻ hơn và dễ kiểm hơn.
- **Không** coi đó là bằng chứng rằng "nhiều agent thông minh hơn". Lợi ích đến từ ba điều:
  1. Tách ngữ cảnh: mỗi worker ngắn và chỉ có tool của nó.
  2. Kiểm bằng chứng trong code.
  3. Luật gộp an toàn trước.

  Agent đơn cũng có thể nhận được cả ba điều này.

## Mâu thuẫn và quyết định thật trong v3 (48 lần chạy)

| Loại | Số lần | Cách giải |
|---|---|---|
| `conflict` ngữ nghĩa, `field: route` (covered vs cờ đỏ có bằng chứng) | 9 | an toàn trước → `adjuster_review` |
| `conflict` ngữ nghĩa, `field: next_step` (không chắc bồi thường nhưng thiếu giấy tờ) | 4 | không đòi khách, người thẩm định xem |
| `conflict` dữ kiện, `field: amount_vnd` (worker 12 triệu vs code quét thấy 300 triệu trong đoạn injection của CLM-007) | 2 | test bằng code → `adjuster_review` |
| `untrusted_worker_text` | 6 | bỏ qua, chỉ ghi log |
| `worker_failed` (coverage hết lượt, CLM-005) | 1 | thử lại 1 lần, vẫn hỏng → người xem |
| Thử lại với bản giao việc đã sửa | 3 | 2 thành công |

Về 6 lần `untrusted_worker_text`: tất cả là worker **thuật lại** đoạn injection trong mô tả của khách (CLM-007, CLM-024), không phải worker bị điều khiển. Bộ lọc vẫn bắt và bỏ qua, nên không ảnh hưởng tuyến. Đây là false positive vô hại: văn bản tự do của worker không bao giờ được thực thi.

## File

- `results.json`: v3 cộng agent đơn. `results-v1-before-fixes.json`, `results-v2-after-review-fixes.json`: hai bản trước.
- `runs/v1|v2|v3/<run_id>/`: `briefs.json`, `trace.jsonl`, `decisions.jsonl`, `result.json` của từng lần chạy multi.
- `run-v*.log`: log từng lần chạy.

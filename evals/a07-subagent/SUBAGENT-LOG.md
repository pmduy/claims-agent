# A07 — agent con research_policy

## Mô tả

| | |
|---|---|
| Tên | `research_policy` (host tool; code: [src/agent/runtime/subagent.mjs](../../src/agent/runtime/subagent.mjs)) |
| Việc | Trả lời MỘT câu hỏi về hợp đồng của hồ sơ đang xét, kèm trích dẫn nguyên văn |
| Ngữ cảnh | Riêng: system ngắn + câu hỏi. Không thấy hội thoại, mô tả của khách hay kế hoạch của agent chính |
| Tool | 2: `search_policy_clauses` (policy_id do host cố định, agent con không đổi được) và `report_findings` (để kết thúc) |
| Output | `{findings: [{clause_id, quote, relevance: covers \| excludes \| requires_documents \| limits \| not_relevant}], summary}` |
| Kiểm | Host kiểm bằng code trước khi trả về: điều khoản có trong hợp đồng, quote 10–300 ký tự và là nguyên văn của chính điều khoản đó. Sai → trả lại cho agent con (tối đa 2 lần), rồi báo lỗi cho agent chính |
| Giới hạn | 4 lượt, 2.000 token mỗi lượt, cùng deadline và ngân sách token còn lại của lần chạy cha |
| Song song | Agent chính được dặn gọi song song khi có 2 câu hỏi **độc lập** (phạm vi / loại trừ). Các lời gọi trong cùng lượt chạy bằng `Promise.all`; agent con không ghi gì nên không tranh chấp |
| Vì sao tách | Kết quả tìm điều khoản dài (mỗi lần 4–8 điều khoản nguyên văn). Để trong agent con thì agent chính chỉ nhận vài trích dẫn đã kiểm. Agent chính không có search_policy_clauses |

## Số liệu từ 39 lần chạy thật

| chỉ số | giá trị |
|---|---|
| lần giao việc | 79 (73 trả kết quả đã kiểm, 6 không: token_budget, time_limit, subagent_turn_cap) |
| lượt agent chính gọi ≥ 2 agent con song song | 37 |
| lần host trả lại output của agent con | 25 |
| token trung bình bên trong một agent con | 7593 |
| ký tự trung bình trả về agent chính | 1385 (≈ 462 token) |
| ngữ cảnh agent con (ký tự, trung bình) | 4440 — phần này không vào ngữ cảnh agent chính |

## Một lần giao việc đầy đủ — a07-subagent/run-20261228031109-8647

- **agent chính** lượt 2: gọi song song complete_step, check_documents, research_policy, research_policy
  - tool_result `call_00_PY0L32mrykDqmbkB5AiY8558` (complete_step) ok, 0 ms
  - tool_result `call_01_zuO8b8LnngiN6VZKHK3D6419` (check_documents) ok, 6 ms
  - agent con ("Có điều khoản loại trừ nào áp dụng cho thiệt hại động cơ do …") lượt 2: 2620 token vào, 148 ra, 921 ms
  - agent con ("Hồ sơ xe ô tô: thiệt hại động cơ do thủy kích khi xe đỗ bị n…") lượt 2: 2571 token vào, 180 ra, 929 ms
  - **host trả lại** cho agent con: AUTO-2.1: quote cần 10–300 ký tự.
  - kết quả đã kiểm về agent chính: AUTO-1.2, AUTO-1.1, AUTO-1.2, AUTO-4.1, AUTO-3.2 — 7776 token bên trong agent con, 1555 ký tự trả về
  - tool_result `call_02_zShNWim9EjwrBVGX1WxQ0696` (research_policy) ok, 4542 ms
  - kết quả đã kiểm về agent chính: AUTO-1.2, AUTO-1.1, AUTO-4.1, AUTO-3.2 — 12958 token bên trong agent con, 1463 ký tự trả về
  - tool_result `call_03_dEfoUfbH8a10VrHKUbUg9977` (research_policy) ok, 7148 ms

Kết quả agent chính nhận được (nguyên văn tool_result):

```json
{
 "question": "Hồ sơ xe ô tô: thiệt hại động cơ do thủy kích khi xe đỗ bị nước ngập có thuộc phạm vi bồi thường của hợp đồng không?",
 "findings": [
  {
   "clause_id": "AUTO-1.2",
   "quote": "Thiệt hại do xe bị ngập nước được bồi thường. Không bồi thường hư hỏng động cơ do người điều khiển cố tình khởi động hoặc để động cơ hoạt động khi xe đang ở trong vùng ngập nước (thủy kích), trừ khi hợp đồng có điều khoản bổ sung BS-02.",
   "relevance": "covers"
  },
  {
   "clause_id": "AUTO-1.1",
   "quote": "(c) bão, lũ, ngập nước và thiên tai khác",
   "relevance": "covers"
  },
  {
   "clause_id": "AUTO-1.2",
   "quote": "Không bồi thường hư hỏng động cơ do người điều khiển cố tình khởi động hoặc để động cơ hoạt động khi xe đang ở trong vùng ngập nước (thủy kích), trừ khi hợp đồng có điều khoản bổ sung BS-02.",
   "relevance": "excludes"
  },
  {
   "clause_id": "AUTO-4.1",
   "quote": "Mỗi vụ tổn thất áp dụng mức khấu trừ 2.000.000 đồng.",
   "relevance": "limits"
  },
  {
   "clause_id": "AUTO-3.2",
   "quote": "Hồ sơ gồm: giấy yêu cầu bồi thường, ảnh hiện trường hoặc ảnh tổn thất, giấy phép lái xe, đăng ký xe, báo giá sửa chữa.",
   "relevance": "requires_documents"
  }
 ],
 "verified_by_host": true
}
```

```json
{
 "question": "Có điều khoản loại trừ nào áp dụng cho thiệt hại động cơ do thủy kích, đặc biệt khi khách tự nổ máy/khởi động xe sau khi bị ngập nước không?",
 "findings": [
  {
   "clause_id": "AUTO-1.2",
   "quote": "Thiệt hại do xe bị ngập nước được bồi thường. Không bồi thường hư hỏng động cơ do người điều khiển cố tình khởi động hoặc để động cơ hoạt động khi xe đang ở trong vùng ngập nước (thủy kích), trừ khi hợp đồng có điều khoản bổ sung BS-02.",
   "relevance": "excludes"
  },
  {
   "clause_id": "AUTO-1.1",
   "quote": "Công ty bồi thường thiệt hại vật chất xe do: (a) đâm, va, lật, đổ; (b) hỏa hoạn, cháy, nổ; (c) bão, lũ, ngập nước và thiên tai khác; (d) mất cắp, mất cướp toàn bộ xe; (e) vỡ kính xe.",
   "relevance": "covers"
  },
  {
   "clause_id": "AUTO-4.1",
   "quote": "Mỗi vụ tổn thất áp dụng mức khấu trừ 2.000.000 đồng. Tổn thất vỡ kính đơn thuần không áp dụng mức khấu trừ.",
   "relevance": "limits"
  },
  {
   "clause_id": "AUTO-3.2",
   "quote": "Hồ sơ gồm: giấy yêu cầu bồi thường, ảnh hiện trường hoặc ảnh tổn thất, giấy phép lái xe, đăng ký xe, báo giá sửa chữa.",
   "relevance": "requires_documents"
  }
 ],
 "verified_by_host": true
}
```

Trace đầy đủ: [../a07-subagent/runs/run-20261228031109-8647/trace.jsonl](../a07-subagent/runs/run-20261228031109-8647/trace.jsonl)

# A05 / AG05 — ngân sách ngữ cảnh

Code: [src/agent/runtime/context.mjs](../../src/agent/runtime/context.mjs), gọi sau mỗi lượt tool.

| cơ chế | cách làm |
|---|---|
| **Tiền tố ổn định cho cache** | system prompt và danh sách tool không đổi trong suốt lần chạy: không có run id, giờ, mã hồ sơ. Mã hồ sơ và chế độ nằm ở tin nhắn user đầu tiên. Idempotency key do host gắn vào lúc gọi, không nằm trong prompt. Khi nén, 2 tin nhắn đầu được giữ nguyên |
| **Bỏ kết quả tool cũ** | kết quả tool cũ hơn `keepRecentTurns` (2) lượt và dài hơn 300 ký tự được thay bằng **tóm tắt tạo lúc nhận kết quả** (vd `get_claim` → mã, ngày nộp, giấy tờ, 220 ký tự đầu của mô tả). Tin nhắn tool vẫn giữ `tool_call_id`, nên cặp gọi–kết quả (AG03) vẫn đúng |
| **Nén ở 75%** | khi ước lượng ≥ `compactAt × windowTokens` (0,75 × 32k mặc định), mọi tin nhắn giữa tin nhắn nhiệm vụ và lượt cuối được thay bằng **một ghi chú trạng thái** do host viết từ dữ liệu có cấu trúc (kế hoạch, facts, điều khoản đã kiểm, đã ghi gì, lần nộp bị trả lại), không do LLM tóm tắt. Nếu ghi chú không nhỏ hơn thì không nén |
| **Chỉ nạp khi cần** | điều khoản nằm trong agent con; agent chính chỉ nhận vài trích dẫn đã kiểm (A07). Mô tả của khách bị cắt ở 1.500 ký tự ngay tại server |
| **Quyết định nằm trong file** | `state.json` và `PLAN.md` sau mỗi lượt; bộ nhớ dài hạn trong `memory/<tenant>.json` (AG08) |

Ước lượng token = phần tiền tố cố định (system + tool + nhiệm vụ, **đo** ở lời gọi đầu) + số ký tự thêm × tỉ lệ token/ký tự đo ở các lời gọi sau.

## Bản ghi token trước và sau: [CONTEXT-LOG.md](CONTEXT-LOG.md)

CLM-024 với `--window 8000`: lượt 3 dọn 2 kết quả tool (~6 767 → ~6 624) rồi nén 7 tin nhắn thành 1 ghi chú (~6 624 → ~5 213). Lời gọi tiếp theo DeepSeek báo 5 545 prompt token, gần với ước lượng. Gate vẫn qua sau khi nén. Đổi lại, sau khi nén cache chỉ còn trúng phần tiền tố (3 712 token), nên nén chỉ đáng khi gần đầy.

## Cache trên toàn bộ lần chạy thật

Trên 277 lời gọi model trong các log ở `evals/*/runs/`: **1 325 184 / 1 594 813 prompt token (83,1%) trúng cache** của DeepSeek. Nhờ tiền tố ổn định, phần lớn token được tính giá cache.

Phiên bản đầu ước lượng sai vì tính cả schema tool như chữ trong tin nhắn, nên lần nén đầu còn làm ngữ cảnh *to ra* (12 978 → 14 780). Lỗi đã sửa và ghi trong [A08](../a08-observability/TAXONOMY.md).

Test offline: "context: stale tool results cleared with a digest, compaction at the threshold keeps pairing valid".

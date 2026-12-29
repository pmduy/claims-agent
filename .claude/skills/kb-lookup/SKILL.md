---
name: kb-lookup
description: Tra cứu sổ tay nghiệp vụ bồi thường (data/kb, dữ liệu giả lập) và điều khoản hợp đồng để trả lời câu hỏi quy trình của nhân viên — thời hạn, hạn mức phê duyệt, giấy tờ, dấu hiệu trục lợi, mạng lưới gara và bệnh viện — luôn có trích nguồn. Dùng khi người dùng hỏi "quy định thế nào", "thời hạn bao lâu", "ai được duyệt", "cần giấy tờ gì" mà không đưa mã hồ sơ CLM-xxx. Không dùng để xử lý một hồ sơ cụ thể (dùng claims-triage) và không trả lời ngoài tài liệu.
metadata:
  owner: pmduy
  version: 0.1.0
---

# Tra cứu sổ tay nghiệp vụ

Trả lời **chỉ** từ sổ tay và điều khoản, mỗi ý có mã nguồn dạng `[HD-03:nhan-dien-thuy-kich]`.

1. Chạy `npm run rag:ask -- "<câu hỏi>"` (cần `DEEPSEEK_API_KEY` trong `.env`). Thêm `--product auto|health` khi câu hỏi chỉ về một sản phẩm.
2. Nếu kết quả là "Không tìm thấy thông tin này trong tài liệu được cung cấp." thì trả lời đúng câu đó. Không đoán, không dùng kiến thức chung.
3. Câu hỏi có nhiều ý: hỏi từng ý một, mỗi ý cần ít nhất 2 nguồn hoặc dừng sau 6 lần tìm.
4. Khi hai tài liệu mâu thuẫn, dùng tài liệu có ngày hiệu lực mới hơn và nói rõ đã cập nhật. Chi tiết: [references/citation-rules.md](references/citation-rules.md).

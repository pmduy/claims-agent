# Sổ tay nghiệp vụ bồi thường (dữ liệu giả lập)

Kho tri thức cho RAG (R01). Toàn bộ nội dung là **giả lập** cho bài tập, không phải quy định của công ty bảo hiểm thật.

- `HD-*.md`: sổ tay nội bộ. Mỗi file có front matter: `id`, `title`, `product` (auto | health | all), `effective_date`, `version`, `supersedes` (nếu thay thế tài liệu cũ), `owner`.
- Điều khoản hợp đồng lấy thẳng từ `data/policies/*.json` (mỗi điều khoản là một đoạn).
- Index dựng bằng `npm run rag:index` → `data/kb/index.json` (không gọi API).

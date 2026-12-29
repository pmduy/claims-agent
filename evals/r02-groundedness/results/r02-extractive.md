# R02: kết quả eval RAG (extractive, k=3)

Chạy lúc 2026-12-29T04:05:41.886Z. 48 câu hỏi, 21% không có đáp án trong tài liệu. Chi phí: $0 (0 token vào, 0 token ra).

## Truy xuất (chỉ câu có đáp án)

Dev (dùng để chỉnh):

| mode | hit@k | recall@k | precision@k | MRR | trượt |
|---|---|---|---|---|---|
| bm25 | 1 | 0.972 | 0.472 | 0.917 | — |
| vector | 1 | 0.931 | 0.444 | 0.875 | — |
| hybrid | 1 | 0.972 | 0.472 | 0.917 | — |
| hybrid_rerank | 1 | 0.972 | 0.472 | 0.917 | — |

Test (không chỉnh theo):

| mode | hit@k | recall@k | precision@k | MRR | trượt |
|---|---|---|---|---|---|
| bm25 | 1 | 0.987 | 0.5 | 0.942 | — |
| vector | 1 | 0.955 | 0.474 | 1 | — |
| hybrid | 1 | 0.974 | 0.487 | 0.981 | — |
| hybrid_rerank | 1 | 0.955 | 0.474 | 0.962 | — |

## Sinh câu trả lời (extractive, mode hybrid_rerank)

| split | n | trả lời đúng | bám nguồn (faithfulness) | trích đúng nguồn | từ chối đúng câu không có đáp án | từ chối nhầm | bịa với câu không có đáp án |
|---|---|---|---|---|---|---|---|
| dev  16 | 0.833 | 1 | 0.917 | 1 | — | — |
| test  32 | 0.769 | 1 | 0.909 | 0.667 | Q17, Q22, Q25, Q47 | Q41, Q46 |

## Từng câu

| id | split | loại | found | bám nguồn | đúng | câu trả lời (rút gọn) |
|---|---|---|---|---|---|---|
| Q01 | dev | fact | true | true | ✓ | Dấu hiệu thủy kích gồm: nước trong buồng đốt, tay biên cong, xe chết máy khi đang chạy qua vùng ngập rồi được  |
| Q02 | dev | numeric | true | true | ✓ | Thẩm định viên: phê duyệt khoản chi đến 50.000.000 đồng. [HD-08:han-muc-phe-duyet] |
| Q03 | dev | conflict | true | true | ✓ | Kể từ ngày 15/11/2026, thời hạn phản hồi đầu tiên cho khách hàng được rút ngắn từ 24 giờ làm việc xuống còn 8  |
| Q04 | dev | numeric | true | true | ✓ | Tiền giường, phòng được chi tối đa 2.000.000 đồng mỗi ngày; phần vượt do khách hàng tự chi trả. [HD-04:tien-gi |
| Q05 | dev | fact | true | true | ✓ | Xe đăng ký mục đích cá nhân nhưng cho thuê, chở khách hoặc chạy dịch vụ vận tải là sử dụng sai mục đích; tổn t |
| Q06 | dev | fact | true | true | ✗ | Bộ phận tiếp nhận phải phản hồi khách hàng trong vòng 24 giờ làm việc kể từ khi nhận hồ sơ, xác nhận đã nhận v |
| Q07 | dev | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q08 | dev | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q09 | dev | fact | true | true | ✓ | Biên lai viết tay, phiếu thu không có mã số thuế không được chấp nhận thay hoá đơn. [HD-04:hoa-don-hop-le] |
| Q10 | dev | numeric | true | true | ✓ | Mỗi vụ tổn thất áp dụng mức khấu trừ 2.000.000 đồng. [QT-XE:AUTO-4.1] Số tiền bồi thường = chi phí sửa chữa hợ |
| Q11 | dev | fact | true | true | ✗ | Mọi quyết định từ chối bồi thường phải do Trưởng phòng Bồi thường ký, kèm điều khoản căn cứ. [HD-08:tu-choi-bo |
| Q12 | dev | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q13 | dev | fact | true | true | ✓ | Giám định viên phải liên hệ khách hàng trong vòng 4 giờ làm việc và hoàn thành giám định hiện trường hoặc tại  |
| Q14 | dev | fact | true | true | ✓ | Gara An Phát (Cầu Giấy), Gara Minh Long (Long Biên), Gara Thành Công (Hà Đông). [HD-12:gara-lien-ket-tai-ha-no |
| Q15 | dev | fact | true | true | ✓ | Lấy cao răng, trám răng sâu, niềng răng không được chi trả. [HD-04:dieu-tri-rang] |
| Q16 | dev | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q17 | test | fact | false | — | ✗ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q18 | test | numeric | true | true | ✓ | Trưởng phòng Bồi thường: phê duyệt khoản chi đến 300.000.000 đồng. [HD-08:han-muc-phe-duyet] |
| Q19 | test | fact | true | true | ✓ | Mọi quyết định từ chối bồi thường phải do Trưởng phòng Bồi thường ký, kèm điều khoản căn cứ. [HD-08:tu-choi-bo |
| Q20 | test | numeric | true | true | ✓ | Xe cơ giới: thông báo trong vòng 5 ngày kể từ ngày xảy ra tổn thất. [HD-07:thoi-han-khach-hang-thong-bao] |
| Q21 | test | numeric | true | true | ✓ | Công ty ra quyết định bồi thường hoặc từ chối trong vòng 15 ngày làm việc kể từ khi nhận đủ hồ sơ hợp lệ. [HD- |
| Q22 | test | numeric | false | — | ✗ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q23 | test | fact | true | true | ✓ | Thời gian chờ là 30 ngày kể từ ngày bắt đầu hiệu lực đối với ốm bệnh thông thường và 365 ngày đối với bệnh có  |
| Q24 | test | fact | true | true | ✓ | Điều trị răng chỉ được chi trả khi do tai nạn, có bản tường trình tai nạn. [HD-04:dieu-tri-rang] Không áp dụng |
| Q25 | test | fact | false | — | ✗ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q26 | test | fact | true | true | ✓ | Bộ ảnh tối thiểu gồm: ảnh toàn cảnh xe thấy rõ biển số, ảnh cận cảnh từng vị trí hư hỏng, ảnh đồng hồ công-tơ- |
| Q27 | test | fact | true | true | ✓ | Tổn thất chỉ vỡ kính, không có hư hỏng khác, không cần giám định hiện trường; ảnh tổn thất và báo giá thay kín |
| Q28 | test | fact | true | true | ✓ | Không thông báo cho khách hàng việc hồ sơ đang được SIU xem xét. [HD-05:giao-tiep-voi-khach-hang] |
| Q29 | test | numeric | true | true | ✓ | Hồ sơ có số tiền yêu cầu dưới 50.000.000 đồng được xét nhanh nếu đủ các điều kiện khác. [HD-01:nguong-xet-nhan |
| Q30 | test | fact | true | true | ✓ | Khách hàng không đồng ý với quyết định được gửi khiếu nại trong vòng 60 ngày kể từ ngày nhận quyết định. [HD-0 |
| Q31 | test | fact | true | true | ✓ | Khi hiển thị trên giao diện hoặc trong memo, chỉ hiện 4 số cuối của số căn cước và số tài khoản. [HD-10:du-lie |
| Q32 | test | fact | true | true | ✓ | Hồ sơ bồi thường được lưu trữ 10 năm kể từ ngày đóng hồ sơ. [HD-10:luu-tru] Hồ sơ gồm: giấy yêu cầu bồi thường |
| Q33 | test | fact | true | true | ✓ | Nếu sau 10 ngày khách hàng chưa bổ sung giấy tờ, gửi thư nhắc lần hai. [HD-07:nhac-bo-sung-giay-to] |
| Q34 | test | fact | true | true | ✓ | Công ty không bồi thường chi phí thuê xe thay thế, thiệt hại kinh doanh hoặc các thiệt hại gián tiếp khác. [QT |
| Q35 | test | fact | true | true | ✗ | Thông báo tổn thất trễ hạn so với nghĩa vụ thông báo. [HD-05:cac-dau-hieu-thuong-gap] |
| Q36 | test | fact | true | true | ✗ | Tại cơ sở bảo lãnh, khách hàng xuất trình thẻ bảo hiểm và căn cước để được bảo lãnh viện phí trong giới hạn hợ |
| Q37 | test | fact | true | true | ✓ | Hồ sơ nội trú cần giấy ra viện, hoá đơn và bảng kê chi phí; hồ sơ ngoại trú cần đơn thuốc và hoá đơn. [HD-04:p |
| Q38 | test | fact | true | true | ✓ | Trường hợp có người bị thương, mất cắp toàn bộ xe hoặc cháy nổ phải có biên bản của cơ quan công an hoặc cơ qu |
| Q39 | test | conflict | true | true | ✓ | Kể từ ngày 15/11/2026, thời hạn phản hồi đầu tiên cho khách hàng được rút ngắn từ 24 giờ làm việc xuống còn 8  |
| Q40 | test | numeric | true | true | ✓ | Công ty chi trả chi phí y tế hợp lý cho: (a) điều trị nội trú do ốm bệnh hoặc tai nạn; (b) phẫu thuật; (c) điề |
| Q41 | test | unanswerable | true | true | ✗ | Ốm bệnh thông thường phát sinh trong 30 ngày đầu không được chi trả; bệnh có sẵn có thời gian chờ 365 ngày. [H |
| Q42 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q43 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q44 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q45 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q46 | test | unanswerable | true | true | ✗ | Hồ sơ bồi thường được lưu trữ 10 năm kể từ ngày đóng hồ sơ. [HD-10:luu-tru] |
| Q47 | test | fact | false | — | ✗ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q48 | test | fact | true | true | ✓ | Thư phải liệt kê từng giấy tờ còn thiếu bằng tên tiếng Việt, hạn bổ sung 10 ngày và kênh gửi (cổng thông tin,  |

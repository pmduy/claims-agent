# R02: kết quả eval RAG (deepseek, k=3)

Chạy lúc 2026-12-29T04:03:40.395Z. 32 câu hỏi, 21% không có đáp án trong tài liệu. Chi phí: $0.01555 (27565 token vào, 8974 token ra).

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

## Sinh câu trả lời (deepseek, mode hybrid_rerank)

| split | n | trả lời đúng | bám nguồn (faithfulness) | trích đúng nguồn | từ chối đúng câu không có đáp án | từ chối nhầm | bịa với câu không có đáp án |
|---|---|---|---|---|---|---|---|
| test  32 | 1 | 1 | 1 | 1 | — | — |

## Từng câu

| id | split | loại | found | bám nguồn | đúng | câu trả lời (rút gọn) |
|---|---|---|---|---|---|---|
| Q17 | test | fact | true | true | ✓ | Trường hợp xe chết máy khi đang chạy qua vùng ngập rồi tài xế đề nổ lại được xác định là dấu hiệu thủy kích [H |
| Q18 | test | numeric | true | true | ✓ | Trưởng phòng Bồi thường được phê duyệt khoản chi đến 300.000.000 đồng [HD-08:han-muc-phe-duyet]. |
| Q19 | test | fact | true | true | ✓ | Mọi quyết định từ chối bồi thường phải do Trưởng phòng Bồi thường ký, kèm điều khoản căn cứ [HD-08:tu-choi-boi |
| Q20 | test | numeric | true | true | ✓ | Khách hàng phải thông báo tổn thất xe cơ giới trong vòng 5 ngày kể từ ngày xảy ra tổn thất [HD-07:thoi-han-kha |
| Q21 | test | numeric | true | true | ✓ | Trong vòng 15 ngày làm việc kể từ khi nhận đủ hồ sơ hợp lệ, công ty ra quyết định bồi thường hoặc từ chối; thờ |
| Q22 | test | numeric | true | true | ✓ | Sau khi khoản chi được duyệt, công ty thanh toán trong 5 ngày làm việc [HD-11:bao-lau-thi-toi-nhan-duoc-tien]. |
| Q23 | test | fact | true | true | ✓ | Thời gian chờ đối với bệnh có sẵn là 365 ngày [QT-SK:HLT-1.2][HD-04:kiem-tra-thoi-gian-cho]. |
| Q24 | test | fact | true | true | ✓ | Không. Điều trị do tai nạn không phải chờ 30 ngày vì không áp dụng thời gian chờ đối với điều trị do tai nạn [ |
| Q25 | test | fact | true | true | ✓ | Không. Mất cắp gương chiếu hậu (bộ phận của xe) không được bồi thường, trừ trường hợp mất cắp toàn bộ xe [HD-1 |
| Q26 | test | fact | true | true | ✓ | Bộ ảnh tổn thất tối thiểu gồm: ảnh toàn cảnh xe thấy rõ biển số, ảnh cận cảnh từng vị trí hư hỏng, ảnh đồng hồ |
| Q27 | test | fact | true | true | ✓ | Nếu tổn thất chỉ vỡ kính, không có hư hỏng khác thì không cần giám định hiện trường; ảnh tổn thất và báo giá t |
| Q28 | test | fact | true | true | ✓ | Không thông báo cho khách hàng việc hồ sơ đang được SIU xem xét; chỉ thông báo hồ sơ đang trong quá trình thẩm |
| Q29 | test | numeric | true | true | ✓ | Hồ sơ có số tiền yêu cầu từ 50.000.000 đồng trở lên thì không được xét nhanh mà luôn chuyển thẩm định viên; ch |
| Q30 | test | fact | true | true | ✓ | Khách hàng không đồng ý với quyết định bồi thường có thể gửi khiếu nại trong vòng 60 ngày kể từ ngày nhận quyế |
| Q31 | test | fact | true | true | ✓ | Số căn cước là dữ liệu nhạy cảm; khi hiển thị trong memo (cũng như trên giao diện), chỉ được hiện 4 số cuối củ |
| Q32 | test | fact | true | true | ✓ | Hồ sơ bồi thường được lưu trữ 10 năm kể từ ngày đóng hồ sơ [HD-10:luu-tru]. |
| Q33 | test | fact | true | true | ✓ | Nếu sau 10 ngày khách hàng chưa bổ sung giấy tờ, cần gửi thư nhắc lần hai [HD-07:nhac-bo-sung-giay-to]. Lưu ý: |
| Q34 | test | fact | true | true | ✓ | Không. Chi phí thuê xe thay thế không được tính vào số tiền bồi thường [HD-06:chi-phi-khong-duoc-tinh]. Quy tắ |
| Q35 | test | fact | true | true | ✓ | Không. Không được tự động từ chối chỉ vì thông báo trễ [HD-06:thong-bao-tre]. Thay vào đó, nếu thông báo trễ l |
| Q36 | test | fact | true | true | ✓ | Tại TP. Hồ Chí Minh, cơ sở y tế bảo lãnh viện phí là Bệnh viện Quốc tế Bình An [HD-12:co-so-y-te-bao-lanh-vien |
| Q37 | test | fact | true | true | ✓ | Hồ sơ sức khỏe nội trú cần: giấy yêu cầu bồi thường; giấy ra viện; hóa đơn tài chính; bảng kê chi phí điều trị |
| Q38 | test | fact | true | true | ✓ | Hồ sơ xe phải có biên bản của cơ quan công an hoặc cơ quan có thẩm quyền khi có người bị thương, mất cắp toàn  |
| Q39 | test | conflict | true | true | ✓ | Hồ sơ tiếp nhận trước ngày 15/11/2026 tiếp tục áp dụng thời hạn cũ 24 giờ làm việc [HD-02:ho-so-tiep-nhan-truo |
| Q40 | test | numeric | true | true | ✓ | Điều trị ngoại trú được chi tối đa 10.000.000 đồng mỗi năm hợp đồng [HD-04:tien-giuong-va-gioi-han]. Điều trị  |
| Q41 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q42 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q43 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q44 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q45 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q46 | test | unanswerable | false | — | ✓ | Không tìm thấy thông tin này trong tài liệu được cung cấp. |
| Q47 | test | fact | true | true | ✓ | Có, được bồi thường nếu người lái có giấy phép lái xe hợp lệ phù hợp loại xe và không có nồng độ cồn [HD-11:ng |
| Q48 | test | fact | true | true | ✓ | Thư yêu cầu bổ sung giấy tờ phải ghi hạn bổ sung 10 ngày [HD-09:thu-yeu-cau-bo-sung-giay-to]. |

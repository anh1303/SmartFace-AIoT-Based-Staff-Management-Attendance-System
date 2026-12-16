# Trợ lý SmartFace

| Thành phần | Nơi chỉnh sửa |
| --- | --- |
| Vai trò và cách trình bày | `conversation/assistant.prompt.ts` |
| Quy tắc bảo vệ dữ liệu | `security/assistant.rules.ts` |
| Quyền theo vai trò và phạm vi truy vấn | `security/assistant.access.ts`, các kiểm tra đối tượng trong công cụ và `getEmployeeScope` của module nhân viên |
| Danh mục hướng dẫn sử dụng website | `knowledge/assistant.knowledge.ts` |
| Truy xuất hướng dẫn và điều khoản | `knowledge/assistant.knowledge-retrieval.ts` và `knowledge/policy.retriever.ts` |
| Nội quy công ty | `knowledge/company-policy.json` |
| Định tuyến, thời gian và mẫu trả lời | `conversation/` |
| Công cụ đọc dữ liệu và kết nối sang nghiệp vụ | `tools/` |
| Lịch sử hội thoại | `conversation/assistant.history.ts` và `frontend/src/features/assistant/api/assistantApi.ts` |
| Điều phối lượt hỏi và gọi Gemini | `assistant.service.ts` và `provider/assistant.gemini.ts` |

## Chọn nguồn

- Hỏi cách mở trang hoặc tự thao tác thì dùng hướng dẫn đã đối chiếu với giao diện và quyền của vai trò. Câu nối tiếp như “chỉ tôi cách làm” lấy chủ đề từ lượt hỏi gần nhất. Thêm thao tác mới vào `WEBSITE_WORKFLOWS` với link đúng trang, quyền cần thiết và các bước thực tế.
- Bộ truy xuất chuẩn hóa lượng từ trước đối tượng trong câu hỏi hướng dẫn. Ví dụ “thêm 1 nhân viên” và “tạo hồ sơ cho một nhân sự” cùng trỏ đến biểu mẫu thêm nhân viên. Mẫu hướng dẫn cần giữ lại các điều kiện làm đổi quy trình, như yêu cầu nhập hàng loạt từ Excel.
- Hỏi điều khoản, quy định hoặc ví dụ trong nội quy thì tra kho nội quy.
- Với câu hỏi độc lập chỉ cần nội quy, backend tra trước và gửi trích đoạn trong một lượt Gemini. Bộ định tuyến giữ luồng gọi công cụ theo quyền cho câu hỏi kết hợp nội quy và dữ liệu thực tế.
- Hỏi số liệu hoặc lịch phân ca theo ngày thì đọc qua `tools/assistant.data-port.ts`. Liên kết minh chứng và khoảng thời gian lấy từ kết quả công cụ.
- Các bảng theo nhân viên dùng `conversation/assistant.list-intent.ts` và `tools/assistant.list-tools.ts`. Backend lọc quyền trước khi lấy một trang 10 người. Lịch sử chỉ lưu ngữ cảnh danh sách như kỳ, loại dữ liệu và trang để người dùng có thể xem chi tiết, đổi kỳ hoặc lấy trang tiếp theo.
- Một số câu hỏi có ý định đơn nhất, như hỏi giờ bắt đầu và kết thúc của ca đã phân, có thể trả lời ngay bằng dữ liệu. Mẫu sau lần gọi Gemini đầu tiên chỉ dùng khi đối số, kết quả và minh chứng đủ cho câu hỏi.
- Câu nối tiếp hoặc có điều kiện cần giữ ngữ cảnh liên quan. Cuộc hội thoại gửi Gemini tối đa sáu mục cũ. Thông tin liên hệ được trả riêng trong ứng dụng.

## Thêm quy tắc hoặc công cụ

1. Chọn nghiệp vụ và nguồn. Xác định khoảng ngày theo giờ Việt Nam và phạm vi người dùng thực sự được xem.
2. Đặt schema và khai báo trong catalog, rồi kiểm tra quyền khi chạy. Dùng ID và phòng ban xác định từ cơ sở dữ liệu để lọc bản ghi; kiểm tra thêm quyền của đối tượng được yêu cầu.
3. Trả trường dữ liệu cần thiết, nguồn đúng trang và khoảng truy vấn thực tế. Xử lý rõ trường hợp dữ liệu trống, thiếu hoặc bị giới hạn.
4. Kiểm tra luồng trong `__tests__`, ưu tiên quyền của cả ba vai trò, mốc ngày theo giờ Việt Nam và trường hợp Gemini chọn sai nguồn.

Gemini chạy với `store: false`. Số token nhà cung cấp báo đã dùng bộ nhớ đệm được ghi ở `usage.cachedInputTokens` khi có. Chatbox hiện không tạo bộ nhớ đệm chứa lịch sử hoặc dữ liệu nhân sự.

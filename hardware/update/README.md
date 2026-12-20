# Thiết lập cập nhật Raspberry Pi và ảnh sự kiện

## Backend và GitHub

1. Sao lưu database và chạy các migration mới bằng `npm run prisma:migrate` tại backend. Cấu hình `CLOUDINARY_URL` trên backend rồi khởi động lại. Ảnh được lưu ở dạng authenticated và chỉ được phục vụ qua API dành cho ADMIN. Backend thử gửi mỗi ảnh một lần. Tác vụ dọn ảnh chạy khi backend bật và lặp mỗi giờ.
2. Tạo cặp khóa Ed25519 ngoài repo bằng `openssl genpkey -algorithm ED25519 -out pi-release.key` và `openssl pkey -in pi-release.key -pubout -out pi-release.pub`. Lưu khóa riêng vào secret `PI_RELEASE_SIGNING_KEY` của GitHub Environment `pi-release`. Hạn chế quyền tạo tag phát hành và bảo vệ Environment trước khi dùng.
3. Cấu hình `PI_RELEASE_REPO`, `PI_RELEASE_PUBLIC_KEY` và `PI_RELEASE_GITHUB_TOKEN` nếu repo riêng tư. Nếu chạy Docker, truyền biến môi trường vào container và gắn thư mục bền vững cho `PI_RELEASE_CACHE_DIR`. Backend kiểm tra GitHub khoảng hai phút một lần; không cần mở cổng để GitHub gọi vào.
4. Khi muốn phát hành, push tag `pi-v1.2.0`. Workflow ký gói ứng dụng Pi và đưa lên GitHub Release.

## Cài lần đầu trên Pi thử nghiệm

- Đồng bộ mã mới vào bản nền `/home/piuser/test/hardware` trước khi bật updater. Bản nền cần có khả năng báo sẵn sàng và dùng khóa chung với updater để quay lui và chuyển dịch vụ an toàn. Xác nhận đường dẫn thật bằng `pwd` và `python -c 'import sys; print(sys.executable)'` trong terminal Pi đã kích hoạt môi trường.
- Tạo `/home/piuser/test/smartface-update/shared` thuộc người chạy dịch vụ, rồi sao chép `hardware/.env` vào `shared/.env` với quyền 0600. Trỏ `hardware/.env` đến tệp dùng chung sau khi sao lưu. Tạo symlink `smartface-update/current` đến bản nền `hardware/`. Kiểm tra `DEVICE_ID`, `BACKEND_BASE_URL`, và token riêng thiết bị đã có. Giữ interpreter hiện có với thư viện phù hợp.
- Đặt public key đã xác minh tại `/etc/smartface/pi-release.pub` thuộc root. Cài hai mẫu service vào `/etc/systemd/system` sau khi sửa đúng user, đường dẫn và lệnh camera. Không tạo hai tiến trình cùng truy cập phần cứng. Dừng tiến trình chạy tay trước khi chạy service. Nếu cần `libcamerify`, giữ wrapper trong lệnh mở app.
- Dùng `visudo` cấp đúng lệnh sau cho user updater: `piuser ALL=(root) NOPASSWD: /usr/bin/systemctl restart smartface-edge.service`. Không cấp quyền systemctl rộng. Chạy `sudo systemctl daemon-reload`, sau đó bật `smartface-edge.service` và `smartface-updater.service`. Kiểm tra app chạy từ bản nền, Pi báo online, camera hoạt động, cảm biến thực sự quan sát vùng đi qua và quỹ đạo đóng/mở đúng.
- Trên web, chọn một Pi thử nghiệm. Tạo lịch, kiểm tra thanh tải, thay đổi hoặc hủy lịch, cài bản và quay lui. Thử cả lỗi camera khi khởi động và một lượt chấm công thật. Với mở cổng từ xa, kiểm tra có người ở vùng qua cổng, cảm biến mất dữ liệu và ảnh sự kiện. Ảnh chỉ chụp khi có sự kiện; ảnh thất bại không làm gián đoạn tác vụ.

export type Page = { label: string; path: string; instruction: string };

const PROFILE: Page = {
  label: 'Hồ sơ cá nhân', path: '/app/account/profile', instruction: 'Mở Hồ sơ cá nhân để xem thông tin tài khoản của bạn.',
};

export const WEBSITE_PAGES = [
  {
    match: /^(?:tong quan(?: cham cong)?|dashboard)$/,
    management: { label: 'Tổng quan', path: '/app/manager/dashboard', instruction: 'Mở Tổng quan để xem số liệu chấm công hôm nay.' },
    self: { label: 'Tổng quan', path: '/app/employee/dashboard', instruction: 'Mở Tổng quan để xem thông tin công việc của bạn.' },
  },
  {
    match: /^(?:nhan vien|danh sach nhan vien|ho so nhan vien)$/,
    management: { label: 'Nhân viên', path: '/app/manager/employees', instruction: 'Tìm theo mã hoặc tên, rồi mở hồ sơ nhân viên.' },
  },
  { match: /^(?:ho so|ho so ca nhan|tai khoan)$/, management: PROFILE, self: PROFILE },
  {
    match: /^(?:bang luong|phieu luong|lich su luong)$/,
    management: { label: 'Bảng lương', path: '/app/manager/payroll', instruction: 'Chọn kỳ lương để xem bảng lương trong phạm vi quản lý.' },
    self: { label: 'Bảng lương', path: '/app/employee/payroll', instruction: 'Chọn kỳ lương để xem phiếu lương của bạn.' },
  },
  {
    match: /^(?:lich lam viec|lich phan ca|lich ca)$/,
    management: { label: 'Lịch làm việc', path: '/app/manager/schedule', instruction: 'Mở Lịch làm việc để xem các ca đã phân công theo ngày.' },
    self: { label: 'Lịch làm việc', path: '/app/employee/schedule', instruction: 'Mở Lịch làm việc để xem các ca được phân theo ngày.' },
  },
  {
    match: /^(?:cham cong|theo doi cham cong|lich su cham cong|gio cong|ngay cong)$/,
    management: { label: 'Theo dõi chấm công', path: '/app/manager/attendance', instruction: 'Mở Theo dõi chấm công để xem bản ghi trong phạm vi quản lý.' },
    self: { label: 'Chấm công', path: '/app/employee/attendance', instruction: 'Mở Chấm công để xem bản ghi của bạn.' },
  },
  {
    match: /^(?:bao cao(?: (?:va|&))? thong ke|bao cao|bao cao cham cong|thong ke)$/,
    management: { label: 'Báo cáo & thống kê', path: '/app/manager/reports', instruction: 'Chọn tháng báo cáo để xem số liệu trong phạm vi quản lý.' },
  },
  {
    match: /^(?:ho so )?sinh trac(?: hoc)?$/,
    management: { label: 'Sinh trắc học', path: '/app/manager/biometrics', instruction: 'Mở Sinh trắc học để xem trạng thái đăng ký trong phạm vi quản lý.' },
    self: { label: 'Sinh trắc học', path: '/app/employee/biometrics', instruction: 'Mở Sinh trắc học để xem trạng thái đăng ký của bạn.' },
  },
  {
    match: /^(?:thiet bi(?: raspberry(?: pi)?)?|raspberry pi|may cham cong|trang thai ket noi thiet bi)$/,
    management: { label: 'Thiết bị', path: '/app/manager/devices', instruction: 'Mở Thiết bị để xem trạng thái kết nối.' },
    adminOnly: true,
  },
  {
    match: /^(?:chinh sach(?: cong ty)?|noi quy(?: cong ty)?)$/,
    management: { label: 'Chính sách công ty', path: '/policies', instruction: 'Mở trang Chính sách công ty để xem đầy đủ các điều khoản chấm công, tăng ca và lương.' },
    self: { label: 'Chính sách công ty', path: '/policies', instruction: 'Mở trang Chính sách công ty để xem đầy đủ các điều khoản chấm công, tăng ca và lương.' },
  },
];

const EMPLOYEES_PAGE = { label: 'Nhân viên', path: '/app/manager/employees' };
const SCHEDULE_PAGE = { label: 'Lịch làm việc', path: '/app/manager/schedule' };
const PAYROLL_PAGE = { label: 'Bảng lương', path: '/app/manager/payroll' };
const DEVICES_PAGE = { label: 'Thiết bị', path: '/app/manager/devices' };

export const WEBSITE_WORKFLOWS = [
  {
    match: /\b(?:xoa(?: vinh vien)?|go bo) (?:ho so )?nhan vien\b/,
    access: 'admin',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên**, tìm đúng mã nhân viên, rồi bấm nút **Sửa** ở dòng tương ứng. Chọn **Xóa nhân viên** và kiểm tra lại mã trước khi bấm **Xác nhận xóa vĩnh viễn**. Nếu đã có dữ liệu chấm công hoặc lương, dùng cột **Trạng thái** để chuyển sang **Tạm ngưng** và giữ lịch sử.',
  },
  {
    match: /\b(?:them|tao|lap)(?: moi)? (?:ho so (?:cho )?)?nhan vien\b/,
    exclude: /\b(?:excel|xlsx|csv|hang loat|nhap tu (?:file|tep))\b/,
    access: 'management',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên** → **Thêm nhân viên mới**, điền thông tin trong biểu mẫu rồi bấm **Lưu nhân viên mới**. Nếu thêm nhiều người, thực hiện từng hồ sơ.',
  },
  {
    match: /\b(?:sua|chinh sua|cap nhat) (?:(?:thong tin|ho so)(?: cua)? )?nhan vien\b/,
    access: 'management',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên**, tìm theo mã hoặc tên, rồi bấm nút **Sửa** ở dòng tương ứng. Sửa thông tin và bấm **Xác nhận cập nhật thông tin**.',
  },
  {
    match: /\b(?:doi|thay doi) trang thai nhan vien\b|\btam ngung (?:tai khoan )?nhan vien\b/,
    access: 'management',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên**, tìm đúng hồ sơ rồi bấm vào ô **Trạng thái** của nhân viên. Kiểm tra trạng thái mới trong hộp thoại trước khi xác nhận.',
  },
  {
    match: /\b(?:them|tao) (?:phong ban|chuc vu)\b/,
    access: 'admin',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên** → **Quản lý phòng ban và chức vụ**. Chọn tab tương ứng, bấm **Thêm phòng ban mới** hoặc **Thêm chức vụ mới**, điền thông tin rồi bấm **Lưu vào CSDL**.',
  },
  {
    match: /\b(?:dat lai|reset) mat khau (?:cho |cua )?nhan vien\b/,
    access: 'management',
    page: EMPLOYEES_PAGE,
    instruction: 'Vào **Nhân viên**, mở hồ sơ của người bạn quản lý rồi chọn tab **Tài khoản**. Kiểm tra email của nhân viên, bấm **Đặt lại mật khẩu** và đọc hộp thoại trước khi xác nhận.',
  },
  {
    match: /\b(?:(?<!lich )phan ca|phan lich|phan cong ca|doi ca|sua ca)(?! (?:cua toi|cua minh|(?:nhanh )?hang loat)\b)\b/,
    access: 'management',
    page: SCHEDULE_PAGE,
    instruction: 'Vào **Lịch làm việc**, chọn ô giao giữa nhân viên và ngày cần phân ca. Chọn loại ca, điền giờ bắt đầu và kết thúc nếu chọn **Ca khác**, rồi bấm **Lưu**.',
  },
  {
    match: /\b(?:phan ca|phan lich)(?: nhanh)? hang loat\b/,
    access: 'management',
    page: SCHEDULE_PAGE,
    instruction: 'Vào **Lịch làm việc**, chọn tuần rồi bấm **Phân ca nhanh hàng loạt**. Chọn nhân viên, ngày và ca, kiểm tra lại phạm vi rồi bấm **Áp dụng phân ca ngay**.',
  },
  {
    match: /\b(?:sao chep|copy)(?: lich(?: lam viec| phan ca)?)? tuan truoc\b/,
    access: 'management',
    page: SCHEDULE_PAGE,
    instruction: 'Vào **Lịch làm việc**, kiểm tra tuần đích rồi bấm **Sao chép tuần trước**. Thao tác áp dụng cho nhân viên đang hoạt động trong phạm vi bạn quản lý.',
  },
  {
    match: /\b(?:xuat|tai xuong|tai) (?:tep |file )?bao cao\b/,
    access: 'management',
    page: { label: 'Báo cáo & thống kê', path: '/app/manager/reports' },
    instruction: 'Vào **Báo cáo & thống kê**, chọn **Tháng báo cáo** rồi mở nút xuất ở đầu trang để chọn định dạng.',
  },
  {
    match: /\b(?:xet duyet|duyet|dieu chinh|sua) (?:ngay cong|cham cong|gio cong)\b/,
    access: 'management',
    page: { label: 'Theo dõi chấm công', path: '/app/manager/attendance' },
    instruction: 'Vào **Theo dõi chấm công**, chọn khoảng ngày và tìm dòng của nhân viên. Mở **Xét duyệt ngày công**, ghi lý do rồi bấm **Lưu thay đổi**.',
  },
  {
    match: /\b(?:xet duyet|duyet) (?:(?:cac )?khoan )?(?:tang ca|ot|phat(?: di muon| ve som)?|di muon|ve som)\b/,
    access: 'management',
    page: PAYROLL_PAGE,
    instruction: 'Vào **Bảng lương**, chọn kỳ lương rồi mở mục **Xét duyệt OT & các khoản phạt** để xem và duyệt các khoản tăng ca hoặc phạt đi muộn/về sớm trong phạm vi quản lý.',
  },
  {
    match: /\b(?:khoa|mo khoa) (?:ngay )?cong\b/,
    access: 'management',
    page: { label: 'Theo dõi chấm công', path: '/app/manager/attendance' },
    instruction: 'Vào **Theo dõi chấm công**, chọn ngày cần thao tác rồi dùng nút **Khóa công** hoặc **Mở khóa công** (Admin có quyền mở khóa ngày đã khóa).',
  },
  {
    match: /\b(?:chot|(?<!mo )khoa so) (?:ky luong|bang luong|luong)\b/,
    access: 'management',
    page: PAYROLL_PAGE,
    instruction: 'Vào **Bảng lương**, chọn đúng **Kỳ lương** rồi bấm **Chốt kỳ lương**. Kiểm tra thông tin trong hộp thoại trước khi xác nhận.',
  },
  {
    match: /\bmo khoa (?:so |sua |chinh sua )?(?:ky luong|bang luong|luong)\b/,
    access: 'admin',
    page: PAYROLL_PAGE,
    instruction: 'Vào **Bảng lương** và chọn kỳ đã chốt. Bấm **Mở khóa sửa bảng lương**, kiểm tra lại kỳ trong hộp thoại rồi chọn **Mở khóa chỉnh sửa**.',
  },
  {
    match: /\btinh lai (?:bang luong|luong)\b/,
    access: 'management',
    page: PAYROLL_PAGE,
    instruction: 'Vào **Bảng lương**, chọn kỳ cần tính lại rồi bấm **Tính lại lương**. Nút này bị khóa khi kỳ lương đã chốt.',
  },
  {
    match: /\b(?:dang ky(?: lai)?|cap nhat|them|doi|thay doi) (?:(?:du lieu|mau|anh) )?(?:face id|khuon mat|van tay|sinh trac(?: hoc)?)\b/,
    access: 'management',
    page: { label: 'Sinh trắc học', path: '/app/manager/biometrics' },
    instruction: 'Vào **Sinh trắc học**, chọn nhân viên trong phạm vi bạn quản lý rồi mở **Cập nhật Khuôn mặt** hoặc **Cập nhật Vân tay** theo phương thức cần đăng ký. Mục vân tay chỉ khả dụng khi hệ thống đã bật tính năng phần cứng.',
    personalGuidance: {
      page: { label: 'Sinh trắc học cá nhân', path: '/app/employee/biometrics' },
      instruction: 'Bạn có thể kiểm tra trạng thái trong **Sinh trắc học**. Để đăng ký hoặc thay đổi dữ liệu của mình, liên hệ người có thẩm quyền để xác minh.',
    },
  },
  {
    match: /\b(?:xoa|go bo) (?:(?:du lieu|mau) )?(?:face id|khuon mat|van tay|sinh trac(?: hoc)?)\b/,
    access: 'management',
    page: { label: 'Sinh trắc học', path: '/app/manager/biometrics' },
    instruction: 'Vào **Sinh trắc học**, tìm nhân viên trong phạm vi bạn quản lý rồi chọn thao tác xóa dữ liệu khuôn mặt/vân tay ở dòng tương ứng và xác nhận.',
    personalGuidance: {
      page: { label: 'Sinh trắc học cá nhân', path: '/app/employee/biometrics' },
      instruction: 'Nhân viên không thể tự xóa dữ liệu sinh trắc học. Vui lòng liên hệ quản lý hoặc quản trị viên để xử lý.',
    },
  },
  {
    match: /\b(?:them|dang ky) (?:ban ghi )?(?:thiet bi|may cham cong)\b/,
    access: 'admin',
    page: DEVICES_PAGE,
    instruction: 'Nếu mục **Thiết bị** đã được bật trên bản triển khai của bạn, mở mục đó và bấm **Thêm thiết bị**. Điền tên và vị trí lắp đặt rồi lưu. Kết nối thiết bị được kiểm tra riêng trên trang chi tiết.',
  },
  {
    match: /\b(?:sua|chinh sua|cap nhat|doi ten) (?:thong tin )?(?:thiet bi|may cham cong)\b/,
    access: 'admin',
    page: DEVICES_PAGE,
    instruction: 'Nếu mục **Thiết bị** đã được bật, tìm thiết bị cần sửa, chọn **Xem chi tiết** → **Sửa thông tin**, rồi lưu thay đổi.',
  },
  {
    match: /\b(?:xoa|go bo) (?:ban ghi )?(?:thiet bi|may cham cong)\b/,
    access: 'admin',
    page: DEVICES_PAGE,
    instruction: 'Nếu mục **Thiết bị** đã được bật, tìm đúng thiết bị, chọn **Xem chi tiết** → **Xóa** rồi kiểm tra thông tin trước khi bấm **Xác nhận xóa**. Thao tác này xóa bản ghi đăng ký trên website.',
  },
  {
    match: /\b(?:sua|chinh sua|cap nhat|doi) (?:thong tin ca nhan|ho so ca nhan|anh dai dien)\b/,
    access: 'account',
    page: PROFILE,
    instruction: 'Vào **Hồ sơ** → **Thông tin cá nhân**. Dùng **Đổi ảnh** cho ảnh đại diện hoặc sửa thông tin trong biểu mẫu rồi bấm **Lưu**.',
  },
  {
    match: /\b(?:doi|thay doi|cap nhat) mat khau(?! (?:nhan vien|cua (?!toi\b|minh\b)|cho ))\b/,
    access: 'account',
    page: PROFILE,
    instruction: 'Vào **Hồ sơ** → **Bảo mật tài khoản**, nhập mật khẩu hiện tại và mật khẩu mới trực tiếp trên biểu mẫu rồi bấm **Đổi mật khẩu**.',
  },
  {
    match: /\bquen mat khau\b/,
    access: 'account',
    page: PROFILE,
    instruction: 'Nếu bạn quên mật khẩu đăng nhập, hãy liên hệ **Quản lý** hoặc **Quản trị viên (Admin)** để được đặt lại mật khẩu từ hồ sơ nhân viên (mật khẩu mới sẽ gửi qua email đã đăng ký).',
  },
] as const;

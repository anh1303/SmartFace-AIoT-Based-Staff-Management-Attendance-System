<div align="center">

# SmartFace AIoT

**Hệ thống Quản lý Nhân sự, Chấm công Sinh trắc học & Tiền lương Minh bạch tích hợp AIoT**

[![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-TypeScript-2563EB?logo=react&logoColor=white)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-Prisma-0F172A?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![FastAPI](https://img.shields.io/badge/Face%20Auth-FastAPI%20%2B%20ONNX-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Raspberry Pi](https://img.shields.io/badge/Edge%20AIoT-Raspberry%20Pi-C51A4A?logo=raspberrypi&logoColor=white)](https://www.raspberrypi.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

[Tính năng](#tính-năng-nổi-bật) · [Kiến trúc](#kiến-trúc-hệ-thống) · [Cấu trúc dự án](#cấu-trúc-dự-án) · [Cài đặt nhanh](#cài-đặt--chạy-phát-triển) · [Docker & Triển khai](#docker--triển-khai)

</div>

---

## Tổng quan

**SmartFace AIoT** là nền tảng quản trị nhân sự và chấm công đầu-cuối (end-to-end) kết hợp giữa **ứng dụng web hiện đại**, **dịch vụ nhận diện khuôn mặt AI có chống giả mạo (PAD)** và **thiết bị chấm công biên Raspberry Pi**. Hệ thống đồng bộ dữ liệu theo thời gian thực từ lượt quét đầu ngày đến bước đối chiếu ca làm, xét duyệt OT/khoản phạt và chốt phiếu lương cuối kỳ với đầy đủ căn cứ.

---

## Tính năng nổi bật

- **Chấm công sinh trắc học AI & Chống giả mạo (PAD)**: Nhận diện khuôn mặt thời gian thực qua OpenCV + ONNX Runtime kết hợp vector embedding trên PostgreSQL (`pgvector`), hỗ trợ thiết bị biên Raspberry Pi và cảm biến vân tay.
- **Đối chiếu ca làm & Nhật ký realtime**: Phân biệt rõ dữ liệu thô, cặp vào/ra hợp lệ, đi muộn/về sớm và vắng ca; cập nhật tức thời lên bảng điều khiển qua Socket.IO.
- **Xét duyệt OT, khoản phạt & Tính lương minh bạch**: Quản lý xem căn cứ và duyệt từng khoản phát sinh theo ngày; tính lương tạm tính, phụ cấp, điều chỉnh và chốt kỳ lương giữ nguyên lịch sử đơn giá.
- **Phân quyền 3 vai trò rõ ràng**:
  - **Quản trị viên (Admin)**: Quản lý nhân viên, sinh trắc học, thiết bị AIoT, chính sách đơn giá và đối soát bảng lương toàn hệ thống.
  - **Quản lý (Manager)**: Theo dõi lịch làm, chấm công và duyệt OT/phạt theo phạm vi phụ trách.
  - **Nhân viên (Employee)**: Tự xem lịch ca, nhật ký vào/ra, lương tạm tính, phiếu lương theo kỳ và sổ tay chính sách công ty.
- **Giao diện hiện đại**: Trang giới thiệu & sổ tay chính sách công khai cố định Light mode; không gian làm việc nội bộ hỗ trợ chuyển đổi **Light / Dark mode** sắc nét.

---

## Kiến trúc hệ thống

```mermaid
flowchart LR
    subgraph Client["Người dùng & Thiết bị biên"]
        WEB["Frontend Web<br/>(React + Vite + TS)"]
        PI["Raspberry Pi AIoT<br/>(Camera + Cảm biến)"]
    end

    subgraph Core["Dịch vụ lõi"]
        BE["Backend API & Realtime<br/>(Express + Prisma + Socket.IO)"]
        FA["Face Auth Service<br/>(FastAPI + OpenCV + ONNX)"]
        TB["ThingsBoard IoT<br/>(HTTP / Telemetry)"]
    end

    subgraph Data["Lưu trữ"]
        DB[("PostgreSQL + pgvector")]
    end

    WEB <-->|"REST API / Socket.IO"| BE
    PI -->|"HTTP / Telemetry"| TB
    PI -->|"Gửi ảnh / Sự kiện chấm công"| BE
    TB <--> BE
    BE <-->|"Trích xuất & So khớp Vector"| FA
    BE <-->|"Prisma ORM"| DB
    FA <-->|"Vector Similarity"| DB
```

---

## Công nghệ sử dụng

| Tầng | Công nghệ chính |
| --- | --- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, React Query, Lucide Icons, Socket.IO Client |
| **Backend** | Node.js 22, Express, TypeScript, Prisma ORM, Socket.IO, JWT Authentication |
| **Database** | PostgreSQL với extension `pgvector` (hỗ trợ local hoặc cloud như Neon) |
| **Face Auth (AI)** | Python 3.11, FastAPI, OpenCV, ONNX Runtime, Presentation Attack Detection (PAD) |
| **Edge / AIoT** | Raspberry Pi OS 64-bit, Camera, cảm biến phần cứng, tích hợp ThingsBoard |
| **DevOps** | Docker, Docker Compose (local / HTTPS / cloud / IoT), Railway |

---

## Cấu trúc dự án

| Thư mục / Tệp | Vai trò | Tài liệu |
| --- | --- | --- |
| `frontend/` | Ứng dụng web React + TypeScript + Vite (Public, Admin, Manager, Employee) | [frontend/README.md](frontend/README.md) |
| `backend/` | API nghiệp vụ Express + Prisma (Nhân sự, Ca làm, Chấm công, Lương, Realtime) | [backend/README.md](backend/README.md) |
| `face_auth/` | Dịch vụ Python FastAPI nhận diện khuôn mặt & chống giả mạo (PAD) | [face_auth/README.md](face_auth/README.md) |
| `hardware/` | Mã nguồn thiết bị Raspberry Pi (Camera, cảm biến, kết nối HTTP/ThingsBoard) | [hardware/README.md](hardware/README.md) |
| `docs/` | Quy định nghiệp vụ, kiến trúc và hướng dẫn triển khai | [docs/README.md](docs/README.md) |
| `thingsboard_config/` | Rule chain và dashboard cấu hình cho ThingsBoard IoT | — |
| `scripts/` | Script hỗ trợ phát triển & vận hành | — |
| `run.bat` / `run.sh` | Script quản lý và khởi chạy nhanh toàn hệ thống (Windows / macOS / Linux) | — |
| `docker-compose*.yml` | Cấu hình Docker Compose cho local, HTTPS, cloud và IoT | — |

---

## Cài đặt & Chạy phát triển

### Yêu cầu môi trường

- **Node.js 22** & **npm** (cho `backend/` và `frontend/`, khớp với Dockerfile).
- **Python 3.11** (cho `face_auth/`, khớp với Dockerfile).
- **PostgreSQL** đã bật extension `vector` (chạy local hoặc trên cloud).
- **Raspberry Pi OS 64-bit** và phần cứng tương ứng (chỉ cần nếu chạy `hardware/`).

> [!NOTE]
> Cài đặt dependencies riêng cho từng thành phần theo manifest/lockfile của thư mục đó. Prisma CLI và schema nằm tại `backend/` — mọi lệnh Prisma cần chạy trong thư mục `backend/`. Trên Windows PowerShell nếu bị chặn `npm.ps1`, hãy dùng `npm.cmd`.

### Chạy nhanh toàn bộ dự án (Khuyến nghị)

Dự án tích hợp sẵn script quản lý tương tác cho phép cài đặt, migrate database và khởi chạy đồng thời **Backend + Frontend + Face Auth**:

```bash
# Windows (PowerShell / CMD)
.\run.bat

# macOS / Linux
chmod +x run.sh
./run.sh
```

Menu hỗ trợ chọn nhanh:
- `[1]` Chạy toàn bộ (Backend, Frontend, Face Auth) với Cloud DB *(mặc định)*
- `[2]` Chạy toàn bộ kèm Docker Database Local (PostgreSQL + pgAdmin)
- `[3]` / `[4]` / `[5]` Chạy riêng từng thành phần (Backend, Frontend, Docker DB)
- `[6]` Cài đặt dependencies · `[7]` Prisma Generate & Migrate · `[8]` Mở Prisma Studio (`localhost:5555`)

### Chạy thủ công từng thành phần

Nếu muốn tự chạy riêng lẻ từng dịch vụ, xem hướng dẫn chi tiết trong README của từng thư mục:

1. **Backend**: Cài dependencies, tạo `.env`, cấu hình PostgreSQL và chạy migrations theo [backend/README.md](backend/README.md).
2. **Face Auth** *(nếu dùng tính năng khuôn mặt)*: Cài môi trường Python và khởi chạy FastAPI theo [face_auth/README.md](face_auth/README.md).
3. **Frontend**: Mở terminal mới, cài dependencies và chạy Vite dev server theo [frontend/README.md](frontend/README.md).
4. **Hardware** *(tùy chọn)*: Cấu hình thiết bị Raspberry Pi theo [hardware/README.md](hardware/README.md).

### Địa chỉ dịch vụ mặc định

| Thành phần | URL mặc định (Local) |
| --- | --- |
| **Frontend** | `http://localhost:5173` |
| **Backend API** | `http://localhost:3000` |
| **Face Auth API** | `http://localhost:5000` |

---

## Docker & Triển khai

Dự án cung cấp sẵn nhiều cấu hình Docker Compose cho từng kịch bản:

- **Chạy full stack local**: Dùng `docker-compose.yml` (có thể kết hợp `docker-compose.local-https.yml` cho HTTPS local) — xem [hướng dẫn chạy full stack](docs/tutorial/deployment/run_full_stack.md).
- **Chạy với database cloud**: Dùng `docker-compose.cloud.yml` — xem [hướng dẫn chạy cloud stack](docs/tutorial/deployment/run_cloud_stack.md).
- **Hướng dẫn triển khai tổng thể**: Xem [hướng dẫn triển khai](docs/tutorial/deployment/DEPLOYMENT_GUIDE.md) và [runbook nghiệm thu & scale](docs/DEPLOYMENT_ACCEPTANCE_RUNBOOK.md).
- **Tích hợp ThingsBoard & Raspberry Pi**: Dùng `docker-compose.iot.yml` — xem [hướng dẫn ThingsBoard/Pi](docs/tutorial/thingsboard/THINGSBOARD_PI_SETUP.md).

---

## Kiểm tra & Build

```bash
# Kiểm tra build Backend
npm --prefix backend run build

# Kiểm tra lint & build Frontend
npm --prefix frontend run lint
npm --prefix frontend run build
```

Chi tiết các bộ test của từng dịch vụ nằm trong README tương ứng. Các bài test tích hợp cơ sở dữ liệu chỉ nên chạy trên database kiểm thử cô lập.

---

### Dữ liệu mẫu (Seed Data)

Để khởi tạo nhanh dữ liệu mẫu phục vụ kiểm thử và demo (tài khoản, phòng ban, ca làm, chấm công), xem hướng dẫn tại [backend/prisma/seeds/README-SEED.md](backend/prisma/seeds/README-SEED.md).

---

## Lưu ý bảo mật

- **Không commit** tệp `.env`, khóa bí mật (JWT secret, API key) hoặc dữ liệu sinh trắc học thật lên kho mã nguồn.
- Sử dụng các tệp mẫu (`.env.*.example`) để cấu hình cho từng môi trường phát triển và triển khai.

---

<div align="center">
  <sub>SmartFace AIoT — Dự án PBL6 · Hệ thống Quản lý Nhân sự & Chấm công Thông minh</sub>
</div>

# SmartFace Deployment Acceptance & Scale Runbook (Mức 3)

Tài liệu này tổng hợp các bước kiểm chứng trên **môi trường đại diện (Staging / Production / Railway / Docker Compose)** để chốt nghiệm thu triển khai (DB thật, tải p95/p99, header proxy/TLS, RUM Web Vitals và scale đa replica với Redis).

---

## 1. Kích hoạt chế độ đa replica với Redis (`REDIS_URL`)

Backend mặc định chạy đơn nút (in-memory) không cần Redis. Khi scale từ 2 replica trở lên, cấu hình biến môi trường:

```bash
REDIS_URL=redis://redis:6379
```

Khi `REDIS_URL` được thiết lập, Backend tự động kích hoạt:
1. **Socket.IO Redis Adapter** (`@socket.io/redis-adapter`) đồng bộ realtime `/attendance`, `/devices`, `/fingerprint`, `/operations` giữa các replica ([server.ts](../backend/src/server.ts)).
2. **Shared Rate-Limit Store** (`createRedisRateLimitStore`, Lua `INCR + PEXPIRE` nguyên tử) cho `/api` và `/api/telemetry/web-vitals` ([redis.ts](../backend/src/config/redis.ts)).
3. **Cross-Replica MQTT Replay Protection** (`claimReplayKeyInRedis`, `SET NX PX` nguyên tử) chống replay bản tin thiết bị giữa các replica ([device.mqtt.handler.ts](../backend/src/modules/devices/integrations/device.mqtt.handler.ts)).
4. **Readiness probe `/ready`** kiểm tra đồng thời PostgreSQL (`SELECT 1`) và Redis (`PING`).

Chạy cục bộ bằng Docker Compose kèm Redis:
```bash
docker compose --profile app --profile scale up -d --build
```

---

## 2. Chạy bộ 79 Integration / Concurrency / Socket Tests trên PostgreSQL thật

Chuẩn bị `backend/.env.testing` trỏ tới database test cô lập (tuyệt đối không trùng host production), sau đó chạy:

```bash
cd backend
npm run test:neon
```

Bộ runner [run-neon-tests.mjs](../backend/validation/tools/run-neon-tests.mjs) tự động tạo DB tạm, chạy `prisma migrate reset`, chạy toàn bộ 16 suite tích hợp (bao gồm race condition, khóa chốt công, payroll adjustment, Socket.IO auth) và dọn DB tạm sau khi kết thúc.

---

## 3. Đo tải API (p50 / p95 / p99 & error rate)

```bash
cd backend
npm run benchmark:p95 -- --url https://<api-host> --path /ready --requests 300 --concurrency 30 --p95-budget-ms 250
npm run benchmark:p95 -- --url https://<api-host> --path /api/auth/session --requests 300 --concurrency 30 --p95-budget-ms 250
```

Script [benchmark-p95.mjs](../backend/scripts/benchmark-p95.mjs) trả JSON chi tiết (`rps`, `errorRatePct`, `p50Ms`, `p95Ms`, `p99Ms`) và thoát mã khác `0` nếu `errorRatePct > 1%` hoặc `p95Ms > p95BudgetMs`.

---

## 4. Xác minh Header bảo mật & Cache trên Nginx / Railway thật

```bash
node scripts/verify-deployment-headers.mjs --web-url https://<frontend-host> --api-url https://<api-host>
```

Script [verify-deployment-headers.mjs](../scripts/verify-deployment-headers.mjs) kiểm tra trực tiếp:
- `Content-Security-Policy` (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`)
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`
- `Cache-Control: immutable` cho bundle `/assets/index-*.js`
- `GET /health` (`200`) và `GET /ready` (`200`, `database: ok`)

---

## 5. Thu thập RUM Core Web Vitals thực địa (LCP, INP, CLS, FCP, TTFB)

Khi build Frontend cho Staging/Production, bật biến môi trường:

```bash
VITE_RUM_ENABLED=true
# Tùy chọn nếu muốn gửi sang collector ngoài thay vì /api/telemetry/web-vitals:
# VITE_RUM_ENDPOINT=https://metrics.example.com/web-vitals
```

Module [webVitals.ts](../frontend/src/utils/webVitals.ts) tự động đo `LCP`, `INP`, `CLS`, `FCP`, `TTFB`, ẩn toàn bộ query string/ID trong đường dẫn (không gửi PII), và gửi qua `navigator.sendBeacon` về `POST /api/telemetry/web-vitals` ([telemetry.routes.ts](../backend/src/modules/telemetry/telemetry.routes.ts)). Ngưỡng mục tiêu ở phân vị 75 (p75): **LCP <= 2,5s · INP <= 200ms · CLS <= 0,1**.

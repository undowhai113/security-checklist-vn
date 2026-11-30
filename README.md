# Cẩm nang & Checklist An toàn Số Cá nhân

Ứng dụng web tự rà soát an toàn thông tin cá nhân bằng tiếng Việt, được Việt hoá và chọn lọc từ dự án mã nguồn mở [Personal Security Checklist](https://github.com/lissy93/personal-security-checklist) (MIT License), lược bỏ nhóm **Smart Home** để tập trung vào **11 nhóm / 244 mục** thực tế nhất.

## Tính năng chính

- **11 nhóm / 244 mục tiếng Việt tự nhiên**:
  - Phân rõ 3 cấp độ: **Thiết yếu (87)** · **Khuyến nghị (98)** · **Nâng cao (59)**.
  - Tìm kiếm tức thì (hỗ trợ tìm không dấu tiếng Việt), lọc theo cấp độ và trạng thái (*Chưa làm / Đã làm / Bỏ qua*).
  - Giữ nguyên toàn bộ liên kết công cụ gợi ý (`softwareLinks`) và hướng dẫn thực hành chi tiết.
- **Tài khoản cá nhân & lưu tiến độ**:
  - Xem trước toàn bộ nội dung công khai; đăng ký bằng **Họ tên + Email + Mật khẩu** (kèm Đơn vị tùy chọn) để lưu và đồng bộ tiến độ trên SQLite.
  - Khi chưa đăng nhập mà bấm tích một mục, hệ thống tự nhớ mục vừa chọn và lưu ngay sau khi đăng ký/đăng nhập.
  - Quản lý hồ sơ, đổi mật khẩu (tự thu hồi các phiên cũ), xuất bản sao lưu JSON cá nhân, đặt lại từng nhóm hoặc toàn bộ.
- **Trang Quản trị `/admin`**:
  - Theo dõi tỷ lệ hoàn thành trung bình toàn hệ thống, tỷ lệ từng nhóm trong 11 nhóm, tìm kiếm người dùng và **Xuất báo cáo Excel (`.csv` chuẩn UTF-8 BOM)**.
- **Bảo mật mặc định**:
  - Mật khẩu băm bằng `scrypt` với muối ngẫu nhiên 16 byte; phiên đăng nhập lưu bằng cookie `HttpOnly` + `SameSite=Lax` (chỉ lưu hash SHA-256 trong SQLite).
  - Bảo vệ CSRF double-submit + kiểm tra `Origin`, chống timing enumeration khi đăng nhập, giới hạn tần suất (rate-limit), chống CSV formula injection, tắt OpenAPI docs khi `APP_ENV=production`, font **Be Vietnam Pro** đóng gói cục bộ (chạy tốt cả trong mạng nội bộ không có Internet).

---

## Triển khai nhanh bằng Docker

```bash
cp .env.example .env
# Chỉnh sửa ADMIN_PASSWORD, ALLOWED_HOSTS, COOKIE_SECURE trong .env
docker compose up -d --build
```

Kiểm tra dịch vụ:

```bash
curl http://127.0.0.1:8000/api/health
```

---

## Chạy cục bộ (Local Development)

```bash
# 1. Build giao diện Frontend
cd frontend
npm install
npm run build

# 2. Chạy Backend FastAPI (phục vụ cả API và Frontend tại cổng 8000)
cd ../backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

- Trang người dùng: `http://127.0.0.1:8000/`
- Trang quản trị: `http://127.0.0.1:8000/admin` (mật khẩu mặc định khi chưa đặt `ADMIN_PASSWORD`: `Checklist@2026!Admin`)

## Chạy kiểm thử tự động

```bash
cd backend
pytest -v
```

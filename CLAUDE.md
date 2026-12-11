# CLAUDE.md — Làm sạch & sắp xếp nhãn đơn hàng

Web tool (Vite + TypeScript, pdfjs-dist + pdf-lib) làm sạch và sắp xếp nhãn đơn hàng PDF của
TikTok Shop, Shopee (SPX / VNPost / GHN) và Viettel Post. Xem README.md để biết tính năng và cấu trúc.

## Luật bắt buộc

- Xử lý 100% trên trình duyệt. KHÔNG gửi file/nội dung nhãn lên server (có thông tin khách).
- KHÔNG làm hỏng barcode, mã vận đơn, thông tin vận chuyển: giữ dạng vector, chỉ xoá đúng lệnh vẽ
  chữ của dòng cần bỏ (`removeTextInRegions`), không rasterize, không co nhãn nếu vừa khổ giấy.
- KHÔNG commit nhãn thật. Nhãn thật chỉ để trong `fixtures/private/` (đã gitignore).
- **Mỗi sàn mới phải có file mẫu trong `fixtures/` và test riêng:**
  - file mẫu GIẢ (dữ liệu bịa, đúng toạ độ nhãn thật) sinh bằng `scripts/make-fixture-*.ts`
    từ `src/core/testkit*.ts`, commit vào `fixtures/sample-<sàn>.pdf`;
  - nhãn thật của sàn đó trong `fixtures/private/` (không commit);
  - test riêng cho parser của sàn (nhận diện sàn, số đơn, tên/phân loại/SL, quà) — trên mẫu giả
    luôn chạy, trên nhãn thật thì `describe.skipIf` khi không có file;
  - thêm sàn vào `Platform`, `PLATFORM_LABEL`, `PLATFORM_ORDER` và nhãn màu trong `style.css`.
- Mọi parser trả về cùng dạng `Order` (sàn, mã vận đơn, mã đơn, người nhận, địa chỉ, `rows`).
  Nhãn không phải TikTok dùng `Order.generic` (vùng nhãn, dòng tổng SL, số thứ tự, chỗ đặt dải nhóm).

## Cách làm

- TDD: viết test trước, chạy cho fail, rồi mới code.
- Mỗi tính năng một nhánh `feat/...`, commit nhỏ, gộp vào `main` bằng `--no-ff`.
- Chỉ `git push` khi người dùng đồng ý — mỗi lần push lên `main` Vercel tự deploy.
- Giao diện, thông báo, commit message phần mô tả: tiếng Việt cho người dùng; tên biến/hàm tiếng Anh.

## Lệnh

```bash
npm test               # Vitest (unit + nhãn thật nếu có)
npm run test:e2e       # Playwright, Chromium + Edge, cổng 5179
npx tsc --noEmit -p .  # kiểm tra kiểu
npm run build
```

## Lưu ý kỹ thuật

- `describe()` của Vitest không được là hàm async — dùng `beforeAll`.
- Ghép dòng SPX: SPX ngắt dòng theo số ký tự và bỏ dấu cách ở chỗ ngắt → `joinCharWrapped`
  (quy tắc âm tiết tiếng Việt). VNPost/GHN/Viettel ngắt theo từ → ghép bằng dấu cách.
- Khi sửa file bằng script, đừng chạy `sed`/chuẩn hoá xuống dòng lên file nhị phân (`src/assets/*.ttf`).
- Vitest đôi khi báo `Cannot read properties of undefined (reading 'config')` / "no tests" ngay sau
  khi vừa chạy build hoặc Playwright — lỗi khởi động chập chờn, chạy lại `npm test` là qua.

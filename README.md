# TikTok Label Cleaner — Lồng Chim Trần Gia

Kéo thả file PDF nhãn (Shipping label + Packing slip) tải từ TikTok Seller Center,
công cụ sẽ:

- Xoá các dòng `[QUÀ TẶNG KHÔNG BÁN] …` (xoá thật, không che trắng) và sửa lại `Qty Total`.
  Mục *Loại trừ sản phẩm*: ô này tích sẵn cho người dùng mới; có thể loại trừ thêm SP khác
  theo một phần tên (hỏi xác nhận trước, xem trước số dòng sẽ bỏ, lưu trên máy).
- Gộp trang tràn → mỗi đơn đúng 1 trang nhãn.
- Sắp xếp: nhóm theo **tên SP** (mọi phân loại của cùng SP chung 1 nhóm); trong nhóm các đơn
  cùng phân loại đứng liền nhau, SL tăng dần. Đơn mua nhiều phân loại của cùng 1 SP vẫn thuộc nhóm đó.
- In dải nhóm: tên SP, phân loại và SL của SKU (`TRE GIÀ` / `THÁI ĐẤU · SL 2`), dấu to `x2`/`x3`, cờ `CÙNG KHÁCH 1/2`.
- Trang tổng kết (danh sách nhặt hàng) ở đầu file, tuỳ chọn trang ngăn cách giữa các nhóm.
- Xem trước PDF ngay trên màn hình; In ngay / Tải PDF / Tải CSV đối soát / Làm lại.

**Mọi xử lý chạy trong trình duyệt. File không được gửi lên mạng.**
Barcode, mã vận đơn, thông tin vận chuyển được giữ nguyên dạng vector (có test so từng điểm ảnh).
Khổ giấy giữ nguyên như file gốc (A6 298×420pt) — khi in chọn **Tỉ lệ 100% / Kích thước thực**.

## Chạy

```bash
npm install
npm run dev          # mở http://localhost:5173 bằng Chrome hoặc Edge
npm run build        # bản tĩnh trong dist/ — mở bằng bất kỳ web server tĩnh nào
```

## Test

```bash
npm test             # Vitest: parser, sắp xếp, dựng PDF, so ảnh barcode
npm run test:e2e     # Playwright trên Chromium + Edge (lần đầu: npx playwright install chromium)
node scripts/make-fixture.ts   # tạo lại fixtures/sample-34-orders.pdf (34 đơn giả, 65 trang)
```

- `fixtures/sample-34-orders.pdf` — nhãn GIẢ cùng bố cục, dữ liệu bịa, commit được.
- `fixtures/private/` — nhãn THẬT để kiểm tra thêm; **đã gitignore** vì có thông tin khách.
  Test trên file thật tự bỏ qua nếu thư mục này trống.

## Cấu trúc

| File | Việc |
|---|---|
| `src/core/contentStream.ts` | Tokenizer + thông dịch content stream; xoá lệnh vẽ chữ theo vùng |
| `src/core/extract.ts` | pdfjs (chữ) + bộ thông dịch (đường kẻ) → `PageLayout` |
| `src/core/parser.ts` | Nhãn TikTok → `Order[]` (xem `.claude/skills/tiktok-label-parser`) |
| `src/core/arrange.ts` | Nhóm, sắp xếp, đánh dấu trùng khách |
| `src/core/compose.ts` | Dựng PDF: ghép lát cắt vector, dải nhóm, trang tổng kết |
| `src/core/pipeline.ts` | `analyzeFiles` → `buildOutput` |
| `src/main.ts`, `src/ui/*` | Giao diện |

## Quyết định

- **Đơn nhiều SP khác nhau** (chốt 11/12/2026): gom vào nhóm "Đơn hỗn hợp" ở cuối file.
  Phần lõi vẫn hỗ trợ cách "xếp theo SP chính + ghi '+ SP khác'" (`mixedMode: 'primary'`)
  nhưng không hiện trên giao diện.
- **Tên ngắn trên dải nhóm** — mặc định là tên SP đầy đủ (bị cắt bớt); đặt tên ngắn
  như "TRE GIÀ" trong mục *Tên ngắn cho dải nhóm*, được lưu trên máy cho lần sau.

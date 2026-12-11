# Làm sạch & sắp xếp nhãn đơn hàng — Lồng Chim Trần Gia

Kéo thả file PDF nhãn đơn hàng của **TikTok Shop**, **Shopee** (SPX, VNPost, GHN) và
**Viettel Post**. File thả vào chỉ được đưa vào **danh sách chờ** (tên file, số trang, sàn
nhận ra, nút ✕). Bấm **BẮT ĐẦU** thì công cụ gộp mọi file rồi:

- Xoá dòng quà tặng ở mọi sàn (xoá thật, không che trắng) và sửa lại tổng SL
  (`Qty Total` của TikTok, `Tổng SL sản phẩm` của Shopee). Từ khóa quà mặc định:
  `[QUÀ TẶNG KHÔNG BÁN]` (khớp ở **đầu** tên), `tặng kèm`, `quà tặng` (khớp ở **cuối** tên) —
  nên `[ MUA 1 TẶNG 1 ] Nước giặt…` vẫn là SP thật. `[QUÀ TẶNG KHÔNG BÁN]` được **khoá cứng** — luôn xoá,
  không tắt/bỏ được. Các từ khóa còn lại sửa được trong mục *Loại trừ sản phẩm*;
  có thể loại trừ thêm SP khác theo một phần tên (hỏi xác nhận trước, lưu trên máy).
- TikTok: gộp trang tràn → mỗi đơn đúng 1 trang. Shopee/Viettel: giữ nguyên cả nhãn,
  chỉ xoá dòng quà tại chỗ; Viettel được cắt đúng vùng nhãn trên trang A4 và **in đè số thứ tự mới**.
- Sắp xếp chung, không quan tâm sàn: **tên SP + phân loại → SL tăng dần → sàn**
  (bỏ qua nhãn trong ngoặc ở đầu tên như `[Tự Ráp]` khi xếp). Cùng 1 SP ở nhiều sàn vẫn liền nhau.
- Dải nhóm trên nhãn (tên SP · phân loại · SL), dấu to `x2`/`x3`, cờ `CÙNG KHÁCH 1/2` (mọi sàn).
- Trang tổng kết (danh sách nhặt hàng chung), có ghi nguồn khi gộp nhiều sàn: `SPX 2 · TikTok 3`.
- Cảnh báo đỏ khi nhãn Shopee có thể **ẩn bớt sản phẩm** (Tổng SL lớn hơn số SP in trên nhãn).
- Trang không nhận ra mẫu đơn: báo "Không nhận ra mẫu đơn", vẫn in nguyên bản ở cuối, không sắp xếp.
- Khung *Trước/Sau* tô đỏ các dòng bị xoá. In ngay / Tải PDF / Tải CSV đối soát / Làm lại.

**Mọi xử lý chạy trong trình duyệt. File không được gửi lên mạng.**
Barcode, mã vận đơn, thông tin vận chuyển được giữ nguyên dạng vector (có test so từng điểm ảnh).

**Khổ giấy:** mỗi sàn có khổ nhãn khác nhau mà hộp thoại in chỉ dùng 1 khổ, nên mọi nhãn được
đặt vào giữa một khổ chung ở tỉ lệ 100%. Mặc định *Tự động* = khổ của nhãn lớn nhất (chỉ in
TikTok thì giữ nguyên A6 298×420pt như file gốc). Chọn khổ máy in trong *Tùy chọn* (A6, 100×150,
100×100, A5, A4); nhãn lớn hơn khổ giấy được thu nhỏ vừa đủ kèm cảnh báo kiểm tra barcode.
Khi in chọn **Tỉ lệ 100% / Kích thước thực**.

## Chạy

```bash
npm install
npm run dev          # mở http://localhost:5173 bằng Chrome hoặc Edge
npm run build        # bản tĩnh trong dist/ — mở bằng bất kỳ web server tĩnh nào
```

## Test

```bash
npm test             # Vitest: parser từng sàn, sắp xếp, dựng PDF, so ảnh barcode
npm run test:e2e     # Playwright trên Chromium + Edge (lần đầu: npx playwright install chromium)
node scripts/make-fixture.ts             # tạo lại fixtures/sample-34-orders.pdf (TikTok, 34 đơn giả)
node scripts/make-fixture-platforms.ts   # tạo lại fixtures/sample-shopee.pdf, sample-viettel.pdf
```

- `fixtures/sample-*.pdf` — nhãn GIẢ đúng bố cục từng sàn, dữ liệu bịa, commit được.
- `fixtures/private/` — nhãn THẬT để kiểm tra thêm; **đã gitignore** vì có thông tin khách.
  Mọi PDF thả vào đây được test tự động; test trên file thật tự bỏ qua nếu thư mục trống.

## Cấu trúc

| File | Việc |
|---|---|
| `src/core/contentStream.ts` | Tokenizer + thông dịch content stream; xoá lệnh vẽ chữ theo vùng |
| `src/core/extract.ts` | pdfjs (chữ) + bộ thông dịch (đường kẻ, khung nội dung) → `PageLayout` |
| `src/core/platforms.ts` | Nhận diện sàn từng trang, gọi đúng parser |
| `src/core/parsers/` | `tiktok.ts` (→ `parser.ts`), `shopee.ts` (SPX/VNPost/GHN), `viettel.ts` — cùng trả về `Order` |
| `src/core/gifts.ts`, `exclusions.ts` | Từ khóa quà, luật loại trừ |
| `src/core/arrange.ts` | Nhóm, sắp xếp, đánh dấu trùng khách |
| `src/core/compose.ts` | Dựng PDF: lát cắt vector (TikTok), nhãn nguyên khối (sàn khác), khổ giấy, dải nhóm, tổng kết |
| `src/core/pipeline.ts` | `scanFile` (danh sách chờ) → `analyzeFiles` → `buildOutput` |
| `src/main.ts`, `src/ui/*` | Giao diện |

## Quyết định

- **Đơn nhiều SP khác nhau** (chốt 11/12/2026): gom vào nhóm "Đơn hỗn hợp" ở cuối file.
- **Xoá quà ở mọi sàn**, giống TikTok (chốt 11/12/2026).
- **Sắp xếp theo SP trước, không quan tâm sàn**; sàn chỉ dùng để xếp các đơn giống hệt nhau.
- **Tên ngắn trên dải nhóm** — mặc định là tên SP đầy đủ (bị cắt bớt); đặt tên ngắn
  như "TRE GIÀ" trong mục *Tên ngắn cho dải nhóm*, được lưu trên máy cho lần sau.

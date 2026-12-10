---
name: tiktok-label-parser
description: Định dạng nhãn "Shipping label + Packing slip" của TikTok Shop (Việt Nam, J&T) và cách parser/composer của dự án đọc + dựng lại nó. Dùng khi sửa src/core/parser.ts, compose.ts, contentStream.ts, khi nhãn mới bị đọc sai, hoặc khi TikTok đổi bố cục.
---

# Định dạng nhãn TikTok (đo trên file thật 11/2026)

## Trang
- Khổ A6: **298 × 420 pt** (105 × 148 mm), MediaBox gốc (0,0), không xoay.
- PDF xuất từ Chrome/Skia: content stream lật trục (`0.24 0 0 -0.24 5.76 417.12 cm`),
  mỗi glyph vẽ riêng bằng `Td <xxxx> Tj` trong khối `BT…ET` của từng dòng.
  Có rất nhiều clip `re W* n`. Font CID có ToUnicode → pdfjs đọc ra tiếng Việt chuẩn.
- Mỗi đơn = 1 nhãn; nhãn có thể tràn sang trang 2. **Trang nào cũng có footer
  `Order ID: <18 số>`** (cỡ chữ ~5.9, x≈208) → khoá để gom trang theo đơn.

## Bố cục (toạ độ PDF, gốc dưới-trái)
| Vùng | Nhận diện | Toạ độ tiêu biểu |
|---|---|---|
| Barcode + mã vận đơn | ảnh/vector, số 12 chữ số cỡ ~22.7 | y 340–415 |
| Mã vận đơn dọc 2 bên | chữ xoay (`transform[1] ≠ 0`) | x≈13 / x≈282 |
| Người nhận | chữ cạnh nhãn "Người nhận", cỡ lớn nhất | y≈307 |
| SĐT che | `(+84)94*****59` | |
| Mã phân loại tuyến | cỡ ~19.9, chữ+số (vd. `A263B03`) | x≈192 |
| Địa chỉ | cột trái x<110, cỡ ≥7.5, giữa "Người nhận" và "Trọng lượng" | y 190–270 |
| COD | chữ `COD` xoay dọc | |
| In transit by | `In transit by: dd/mm/yyyy hh:mm` | y≈120.6 |
| Header bảng | `Product Name` x5.8 · `SKU` x129.6 · `Seller SKU` x172.2 · `Qty` x264.6 | y≈110.1 |
| Đường kẻ dưới header | fill mảnh, chạy suốt bảng | y≈105.5 |
| Dòng SP | nằm giữa 2 đường kẻ ngang liên tiếp; tên SP xuống dòng mỗi 8.2pt | |
| Qty Total | `Qty Total:` x≈252 (đậm) + số x≈288 (thường), có kẻ dưới | |
| Footer | logo TikTok Shop (ảnh) + `Order ID: …`, kẻ dưới | |

- Đường kẻ ngang được vẽ thành nhiều đoạn theo cột (5.8–129.6, 129.6–172.2,
  172.2–249, 249–292.3) → `tableLines()` gộp theo y rồi lọc đoạn dài ≥ 90% bảng.
- **Trang tràn**: chỉ có `In transit by` + header (y≈400) + `Qty Total` + footer.
- Đơn 1 trang: `Qty Total` nằm ngay dưới dòng SP cuối trên trang 1.

## Quà tặng
- Nhận diện theo TIỀN TỐ tên SP: `^\s*\[\s*QUÀ TẶNG KHÔNG BÁN\s*\]` (NFC, không phân biệt hoa thường).
- Đã gặp: "Thẻ Bảo Hành Sản Phẩm Và Thư Cảm Ơn…", "Dầu Ủ Lồng 1 Lọ…". Phân loại quà: "Mặc định".
- Dòng quà có thể đứng trước hoặc sau SP thật.
- `Qty Total` in trên nhãn **có cộng cả quà** → phải tính lại.

## Cách dựng lại nhãn (compose.ts)
1. Xoá thật glyph trong dải dòng quà + con số Qty Total cũ (`removeTextInRegions`, giữ nguyên mọi byte khác).
2. Mỗi lát (dải ngang) → Form XObject riêng, BBox = dải, chỉ giữ chữ thuộc dải, Resources dùng chung.
3. Ghép: [đỉnh trang → hết kẻ header] + [các dòng SP thật] + [Qty Total, vẽ số mới] + [footer].
   Phần vận chuyển đặt đúng vị trí cũ → barcode khớp từng điểm ảnh (có test).
4. Dải nhóm / xN đặt bên phải dòng `In transit by` (vùng trống sẵn, y≈118–136).
5. Không đủ thông tin bố cục → `composable=false` → giữ nguyên trang gốc (vẫn xoá chữ quà, sửa Qty Total).

## Khi nhãn mới bị đọc sai
1. `node scripts/dump.mjs <file.pdf> 1 2` — xem chữ + toạ độ từ pdfjs.
2. `node scripts/check-interp.ts <file.pdf> 1` — baseline glyph + đường kẻ theo bộ thông dịch.
3. `node scripts/render.mjs <file.pdf> <out-prefix> 1 2` — render PNG để nhìn.
4. Thêm trường hợp vào `src/core/testkit.ts` / test trước, rồi mới sửa parser.
File nhãn thật để ở `fixtures/private/` (đã gitignore — có thông tin khách).

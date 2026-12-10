/** Chạy toàn bộ quy trình trên 1 file thật và tự kiểm tra kết quả. */
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS } from '../src/core/pipeline.ts';
import { extractLayouts } from '../src/core/extract.ts';
import { parseOrders } from '../src/core/parser.ts';
import { productQty, giftRows } from '../src/core/types.ts';
import { renderPageRgba } from '../src/core/testRender.ts';
const [file, outPrefix] = process.argv.slice(2);
const fonts = { regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')), bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')) };
const src = new Uint8Array(fs.readFileSync(file));
const an = await analyzeFiles([{ name: 'x', bytes: src }], pdfjs as any);
console.log(`Vào: ${an.totalPages} trang, ${an.orders.length} đơn, quà ${an.orders.reduce((s, o) => s + giftRows(o).length, 0)}, không dựng gọn được: ${an.fallbackOrderIds.length}, trùng: ${an.duplicateOrderIds.length}`);
for (const o of an.orders) if (o.printedQtyTotal !== null && o.printedQtyTotal !== o.rows.reduce((s, r) => s + r.qty, 0)) console.log('  ! Qty Total gốc lệch tổng dòng:', o.orderId);
const r = await buildOutput(an, { ...DEFAULT_BUILD_OPTIONS, summaryPage: true }, fonts);
fs.writeFileSync(outPrefix + '.pdf', r.pdf);
console.log('Ra:', r.stats, (r.pdf.length / 1024).toFixed(0) + 'KB');
console.log('Nhóm:', r.groups.map((g) => `${g.isMixed ? 'HỖN HỢP' : g.name.slice(0, 22)}: ${g.orders.map((p) => p.variant + ' x' + p.qty).join(', ')}`).join('\n      '));
const lay = await extractLayouts(r.pdf, 0, pdfjs as any);
const text = lay.map((l) => l.items.map((i) => i.str).join(' '));
const out = parseOrders(lay.slice(r.stats.summaryPages));
let bad = 0;
if (text.some((t) => /QUÀ TẶNG KHÔNG BÁN/i.test(t.normalize('NFC')))) { bad++; console.log('  ! còn chữ quà'); }
if (out.length !== r.placed.length) { bad++; console.log('  ! số đơn đọc lại', out.length); }
out.forEach((o, i) => {
  if (o.orderId !== r.placed[i].order.orderId) { bad++; console.log('  ! sai thứ tự', i); }
  if (o.pages.length !== 1) { bad++; console.log('  ! nhiều trang', o.orderId); }
  if (o.printedQtyTotal !== productQty(o)) { bad++; console.log('  ! Qty Total sai', o.orderId, o.printedQtyTotal, productQty(o)); }
  if (!lay[i + r.stats.summaryPages].items.length) bad++;
});
if (lay.some((l) => l.width !== 298 || l.height !== 420)) { bad++; console.log('  ! sai khổ'); }
let px = 0;
for (let i = 0; i < r.placed.length; i++) {
  const o = r.placed[i].order; const pi = r.pageMap[o.orderId][0];
  const a = await renderPageRgba(src, o.pages[0].pageIndex, 1.5); const b = await renderPageRgba(r.pdf, pi, 1.5);
  const rows = Math.floor((420 - (o.pages[0].inTransit!.y + 20)) * 1.5);
  let d = 0; for (let k = 0; k < rows * a.width * 4; k++) if (Math.abs(a.data[k] - b.data[k]) > 8) d++;
  if (d) { px++; console.log('  ! phần vận chuyển lệch', o.orderId, d); }
  if (r.placed[i].qty >= 2 || i === 0) fs.writeFileSync(`${outPrefix}-${i + r.stats.summaryPages}.png`, b.png());
}
fs.writeFileSync(`${outPrefix}-sum.png`, (await renderPageRgba(r.pdf, 0, 2)).png());
console.log(`Kiểm tra: ${bad} lỗi, ${px} nhãn lệch phần vận chuyển / ${r.placed.length}`);

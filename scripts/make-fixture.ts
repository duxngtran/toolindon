/**
 * Tạo fixtures/sample-34-orders.pdf: 34 đơn giả, 65 trang, 30 dòng quà —
 * mô phỏng đợt in mẫu (đã "che" thông tin khách bằng dữ liệu bịa).
 *   node scripts/make-fixture.ts
 */
import fs from 'node:fs';
import { renderFakePdf } from '../src/core/fakePdf.ts';
import { sample34Orders } from '../src/core/sampleOrders.ts';
import { fakeFile } from '../src/core/testkit.ts';

const font = new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf'));
const pages = fakeFile(sample34Orders());
const bytes = await renderFakePdf(pages, font);
fs.mkdirSync('fixtures', { recursive: true });
fs.writeFileSync('fixtures/sample-34-orders.pdf', bytes);
console.log(`fixtures/sample-34-orders.pdf: ${pages.length} trang, ${(bytes.length / 1024).toFixed(0)} KB`);

import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const SAMPLE = 'fixtures/sample-34-orders.pdf';
const SHOPEE = 'fixtures/sample-shopee.pdf';
const VIETTEL = 'fixtures/sample-viettel.pdf';

/** Giả lập kéo-thả thật: tạo File trong trang rồi bắn sự kiện drop vào vùng thả. */
async function dropFile(page: Page, path: string, name = 'nhan.pdf') {
  await dropBytes(page, fs.readFileSync(path), name);
}

async function dropBytes(page: Page, bytes: Uint8Array, name: string) {
  const b64 = Buffer.from(bytes).toString('base64');
  await page.evaluate(({ b64, name }) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bin], name, { type: 'application/pdf' }));
    const target = document.getElementById('dropzone')!;
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, { b64, name });
}

/** Thả file vào danh sách chờ rồi bấm BẮT ĐẦU. */
async function startWith(page: Page, ...paths: string[]) {
  for (const p of paths) await dropFile(page, p, p.split('/').pop());
  const btn = page.locator('#btn-start');
  await expect(btn).toBeEnabled({ timeout: 60_000 });
  await btn.click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('kéo file vào → xem trước hiện ra → nút In gọi lệnh in', async ({ page }) => {
  await expect(page.getByText('Kéo thả file PDF nhãn vào đây')).toBeVisible();

  // không có request nào gửi file đi (xử lý 100% trên máy)
  const posts: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') posts.push(r.url()); });

  await dropFile(page, SAMPLE);
  // thả vào chỉ thêm vào danh sách chờ, chưa xử lý
  await expect(page.locator('#queue-list li')).toHaveCount(1);
  await expect(page.locator('#queue-list')).toContainText('TikTok');
  await expect(page.locator('#btn-start')).toHaveText('BẮT ĐẦU (1 file · 65 trang)', { timeout: 60_000 });
  await expect(page.locator('#view-result')).toBeHidden();
  await page.locator('#btn-start').click();
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 65 → 35 trang', { timeout: 60_000 });
  await expect(page.locator('#pdf-frame')).toHaveAttribute('src', /^blob:/);

  const printed = page.evaluate(() => new Promise<string>((resolve) => {
    window.addEventListener('tlc:print', (e) => resolve((e as CustomEvent).detail.mode), { once: true });
  }));
  await page.getByRole('button', { name: 'In ngay' }).click();
  expect(await printed).toBe('iframe');
  await expect(page.locator('#print-frame')).toHaveAttribute('src', /^blob:/);
  expect(posts).toEqual([]);
});

test('bỏ chọn đơn, đổi tùy chọn, so sánh trước/sau', async ({ page }) => {
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });

  await page.locator('#orders input[type=checkbox]').first().uncheck();
  await expect(page.locator('#stats')).toContainText('33 đơn · bỏ', { timeout: 30_000 });

  await page.getByText('Trang ngăn cách giữa các nhóm').click();
  await expect(page.locator('#stats')).toContainText('trang ngăn cách', { timeout: 30_000 });

  await page.locator('#orders button[data-compare]').nth(1).click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page.locator('#compare-before canvas')).toHaveCount(2, { timeout: 30_000 });
  await expect(page.locator('#compare')).toContainText('dòng bị xóa tô đỏ');
  await expect(page.locator('#compare-after canvas')).toHaveCount(1, { timeout: 30_000 });
});

test('thả cùng 1 file 2 lần → cảnh báo trùng, không nhân đôi', async ({ page }) => {
  await dropFile(page, SAMPLE, 'dot1.pdf');
  await dropFile(page, SAMPLE, 'dot2.pdf');
  await expect(page.locator('#btn-start')).toBeEnabled({ timeout: 60_000 });
  await page.locator('#btn-start').click();
  await expect(page.locator('#warnings')).toContainText('34 đơn bị trùng', { timeout: 60_000 });
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 130 → 35 trang');
});

test('tải CSV đối soát', async ({ page }) => {
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải CSV' }).click()]);
  const text = fs.readFileSync((await dl.path())!, 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text.trim().split('\n')).toHaveLength(35);
});

test('đơn nhiều SP khác nhau luôn gom vào nhóm "Đơn hỗn hợp" ở cuối', async ({ page }) => {
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });
  await expect(page.locator('#orders .group-title').last()).toContainText('Đơn hỗn hợp');
  await expect(page.locator('#options input[type=radio]')).toHaveCount(0);
});

test('loại trừ sản phẩm: mặc định bỏ quà, hỏi xác nhận trước khi loại trừ thêm', async ({ page }) => {
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà', { timeout: 60_000 });

  // người dùng mới: ô loại bỏ quà được tích sẵn
  const giftBox = page.getByLabel(/Loại bỏ quà tặng/);
  await expect(giftBox).toBeChecked();
  // [QUÀ TẶNG KHÔNG BÁN] khoá cứng: luôn hiện, không có nút xoá
  const locked = page.locator('#gift-list .gift-chip.locked');
  await expect(locked).toHaveText(/\[QUÀ TẶNG KHÔNG BÁN\]/);
  await expect(locked.locator('button')).toHaveCount(0);
  await expect(page.locator('#gift-list')).toContainText('tặng kèm');
  await expect(page.locator('#gift-list')).toContainText('quà tặng');

  // bấm "Loại trừ thêm" → hỏi xác nhận; chọn Không thì KHÔNG hiện ô nhập
  await page.getByRole('button', { name: '+ Loại trừ thêm sản phẩm khác' }).click();
  await expect(page.locator('#confirm-extra')).toBeVisible();
  await page.getByRole('button', { name: 'Không', exact: true }).click();
  await expect(page.locator('#extra-form')).toBeHidden();

  // chọn Có → hiện ô nhập, xem trước số dòng sẽ bỏ, rồi loại trừ
  await page.getByRole('button', { name: '+ Loại trừ thêm sản phẩm khác' }).click();
  await page.getByRole('button', { name: 'Có, tôi muốn loại bỏ' }).click();
  await expect(page.locator('#extra-input')).toBeVisible();
  await page.locator('#extra-input').fill('combo ráp sẵn');
  await expect(page.locator('#extra-preview')).toContainText('Sẽ bỏ');
  await page.getByRole('button', { name: 'Loại trừ', exact: true }).click();
  await expect(page.locator('#stats')).toContainText('dòng loại trừ', { timeout: 30_000 });
  await expect(page.locator('#extra-list')).toContainText('combo ráp sẵn');

  // lưu lại cho lần sau; bỏ luật thì quay về như cũ
  await page.reload();
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('dòng loại trừ', { timeout: 60_000 });
  await page.locator('#extra-list').getByRole('button', { name: /Bỏ luật/ }).click();
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 65', { timeout: 30_000 });

  // bỏ tích → dòng [QUÀ TẶNG KHÔNG BÁN] vẫn bị xoá (khoá cứng)
  await giftBox.uncheck();
  await page.locator('#gift-list').getByRole('button', { name: /Bỏ từ khóa/ }).first().click();
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 65', { timeout: 30_000 });
  // "Mặc định" và tải lại trang vẫn giữ từ khóa khoá cứng
  await page.getByRole('button', { name: 'Mặc định' }).click();
  await page.reload();
  await startWith(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà', { timeout: 60_000 });
  await expect(page.locator('#gift-list .gift-chip.locked')).toHaveText(/\[QUÀ TẶNG KHÔNG BÁN\]/);
});

test('đa sàn: thả 2 file → nút BẮT ĐẦU; thả file thứ 3 → 3 dòng chờ; bấm → PDF đủ trang của cả 3 file', async ({ page }) => {
  await dropFile(page, SAMPLE, 'tiktok.pdf');
  await dropFile(page, SHOPEE, 'shopee.pdf');
  const btn = page.locator('#btn-start');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('BẮT ĐẦU (2 file · 71 trang)', { timeout: 60_000 });
  const rows = page.locator('#queue-list li');
  await expect(rows.nth(1)).toContainText('SPX');
  await expect(rows.nth(1)).toContainText('VNPost');
  await expect(rows.nth(1)).toContainText('GHN');

  await dropFile(page, VIETTEL, 'viettel.pdf');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toContainText('Viettel Post');
  await expect(btn).toHaveText('BẮT ĐẦU (3 file · 75 trang)', { timeout: 60_000 });
  await expect(page.locator('#view-result')).toBeHidden(); // chưa xử lý gì

  await btn.click();
  // 34 TikTok + 6 Shopee + 4 Viettel = 44 nhãn + 2 trang tổng kết
  await expect(page.locator('#stats')).toContainText('44 đơn · bỏ 32 dòng quà · 75 → 46 trang', { timeout: 90_000 });
  await expect(page.locator('#orders')).toContainText('Viettel Post');
  await expect(page.locator('#orders')).toContainText('VNPost');
});

test('danh sách chờ: nút ✕ xóa file; file lạ báo "Không nhận ra mẫu đơn" nhưng vẫn in; file hỏng không tính', async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([297, 419]).drawText('Hoa don ban le', { x: 20, y: 380, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) });
  const odd = await doc.save();

  await dropFile(page, SHOPEE, 'shopee.pdf');
  await dropFile(page, VIETTEL, 'viettel.pdf');
  await expect(page.locator('#queue-list li')).toHaveCount(2);
  await page.getByRole('button', { name: 'Xóa viettel.pdf khỏi danh sách' }).click();
  await expect(page.locator('#queue-list li')).toHaveCount(1);

  await dropBytes(page, odd, 'hoa-don.pdf');
  await expect(page.locator('#queue-list li').nth(1)).toContainText('Không nhận ra mẫu đơn', { timeout: 60_000 });
  await dropBytes(page, new TextEncoder().encode('xin chao'), 'ghi-chu.pdf');
  await expect(page.locator('#queue-list li').nth(2)).toContainText('Không đọc được file', { timeout: 60_000 });
  await expect(page.locator('#btn-start')).toHaveText('BẮT ĐẦU (2 file · 7 trang)');

  await page.locator('#btn-start').click();
  await expect(page.locator('#stats')).toContainText('6 đơn · bỏ 1 dòng quà · 7 → 8 trang', { timeout: 60_000 });
  await expect(page.locator('#warnings')).toContainText('1 trang không nhận ra mẫu đơn');
  await expect(page.locator('#warnings')).toContainText('khách đặt nhiều đơn');
});

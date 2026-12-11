import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SAMPLE = 'fixtures/sample-34-orders.pdf';

/** Giả lập kéo-thả thật: tạo File trong trang rồi bắn sự kiện drop vào vùng thả. */
async function dropFile(page: Page, path: string, name = 'nhan.pdf') {
  const b64 = fs.readFileSync(path).toString('base64');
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
  await dropFile(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });

  await page.locator('#orders input[type=checkbox]').first().uncheck();
  await expect(page.locator('#stats')).toContainText('33 đơn · bỏ', { timeout: 30_000 });

  await page.getByText('Trang ngăn cách giữa các nhóm').click();
  await expect(page.locator('#stats')).toContainText('trang ngăn cách', { timeout: 30_000 });

  await page.locator('#orders button[data-compare]').nth(1).click();
  await expect(page.locator('#compare')).toBeVisible();
  await expect(page.locator('#compare-before canvas')).toHaveCount(2, { timeout: 30_000 });
  await expect(page.locator('#compare-after canvas')).toHaveCount(1, { timeout: 30_000 });
});

test('thả thêm file thứ 2 trùng đơn → cảnh báo trùng, không nhân đôi', async ({ page }) => {
  await dropFile(page, SAMPLE, 'dot1.pdf');
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });
  await dropFile(page, SAMPLE, 'dot2.pdf');
  await expect(page.locator('#warnings')).toContainText('34 đơn bị trùng', { timeout: 60_000 });
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 130 → 35 trang');
});

test('tải CSV đối soát', async ({ page }) => {
  await dropFile(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải CSV' }).click()]);
  const text = fs.readFileSync((await dl.path())!, 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text.trim().split('\n')).toHaveLength(35);
});

test('đơn nhiều SP khác nhau luôn gom vào nhóm "Đơn hỗn hợp" ở cuối', async ({ page }) => {
  await dropFile(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn', { timeout: 60_000 });
  await expect(page.locator('#orders .group-title').last()).toContainText('Đơn hỗn hợp');
  await expect(page.locator('#options input[type=radio]')).toHaveCount(0);
});

test('loại trừ sản phẩm: mặc định bỏ quà, hỏi xác nhận trước khi loại trừ thêm', async ({ page }) => {
  await dropFile(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà', { timeout: 60_000 });

  // người dùng mới: ô loại bỏ quà được tích sẵn
  const giftBox = page.getByLabel('Loại bỏ [QUÀ TẶNG KHÔNG BÁN]');
  await expect(giftBox).toBeChecked();

  // bấm "Loại trừ thêm" → hỏi xác nhận; chọn Không thì KHÔNG hiện ô nhập
  await page.getByRole('button', { name: '+ Loại trừ thêm sản phẩm khác' }).click();
  await expect(page.locator('#confirm-extra')).toBeVisible();
  await page.getByRole('button', { name: 'Không' }).click();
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
  await dropFile(page, SAMPLE);
  await expect(page.locator('#stats')).toContainText('dòng loại trừ', { timeout: 60_000 });
  await page.locator('#extra-list').getByRole('button', { name: /Bỏ luật/ }).click();
  await expect(page.locator('#stats')).toContainText('34 đơn · bỏ 30 dòng quà · 65', { timeout: 30_000 });

  // bỏ tích → giữ dòng quà trên nhãn
  await giftBox.uncheck();
  await expect(page.locator('#stats')).toContainText('bỏ 0 dòng quà', { timeout: 30_000 });
});

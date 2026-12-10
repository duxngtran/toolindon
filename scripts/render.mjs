import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
const [file, out, ...pages] = process.argv.slice(2);
const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
for (const p of pages) {
  const page = await doc.getPage(+p);
  const vp = page.getViewport({ scale: 2 });
  const canvas = createCanvas(vp.width, vp.height);
  await page.render({ canvas, viewport: vp }).promise;
  fs.writeFileSync(`${out}-${p}.png`, canvas.toBuffer('image/png'));
}
console.log('ok');

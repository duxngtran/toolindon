import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analyzeFiles, buildOutput, DEFAULT_BUILD_OPTIONS } from '../src/core/pipeline.ts';
import { renderPageRgba } from '../src/core/testRender.ts';
const file = process.argv[2];
const fonts = { regular: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_400Regular.ttf')), bold: new Uint8Array(fs.readFileSync('src/assets/BeVietnamPro_700Bold.ttf')) };
const src = new Uint8Array(fs.readFileSync(file));
const an = await analyzeFiles([{ name: 'x', bytes: src }], pdfjs as any);
const r = await buildOutput(an, { ...DEFAULT_BUILD_OPTIONS, summaryPage: false }, fonts);
fs.writeFileSync(process.argv[3] + '.pdf', r.pdf);
console.log(r.stats, (r.pdf.length / 1024).toFixed(0) + 'KB');
const o = r.placed[0].order;
const a = await renderPageRgba(src, o.pages[0].pageIndex, 2);
const b = await renderPageRgba(r.pdf, 0, 2);
fs.writeFileSync(process.argv[3] + '-out.png', b.png());
const rows = Math.floor((420 - (o.pages[0].inTransit!.y + 20)) * 2);
const pts: string[] = [];
for (let i = 0; i < rows * a.width * 4; i += 4) {
  const d = Math.max(...[0, 1, 2].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
  if (d > 8) pts.push(`(${(i / 4) % a.width},${Math.floor(i / 4 / a.width)}:${d})`);
}
console.log('diff', pts.length, pts.slice(0, 20).join(' '));

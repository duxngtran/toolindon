/** node scripts/render-pages.ts <file.pdf> <out-prefix> <trang 0-based>... */
import fs from 'node:fs';
import { renderPageRgba } from '../src/core/testRender.ts';
const [file, out, ...pages] = process.argv.slice(2);
const b = new Uint8Array(fs.readFileSync(file));
for (const p of pages) fs.writeFileSync(`${out}-${p}.png`, (await renderPageRgba(b, +p, 2)).png());

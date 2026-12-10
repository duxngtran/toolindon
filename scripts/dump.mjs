import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
const [file, from = '1', to = '3'] = process.argv.slice(2);
const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
console.log('pages', doc.numPages);
for (let p = +from; p <= Math.min(+to, doc.numPages); p++) {
  const page = await doc.getPage(p);
  const vp = page.view;
  const tc = await page.getTextContent();
  console.log(`--- page ${p} view=${vp} rotate=${page.rotate}`);
  for (const it of tc.items) if (it.str?.trim()) console.log(it.transform.map(n=>+n.toFixed(1)).join(','), `w=${it.width.toFixed(1)}`, JSON.stringify(it.str));
}

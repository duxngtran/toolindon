import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import fs from 'fs';
import { interpret } from '../src/core/contentStream.ts';
const doc = await PDFDocument.load(fs.readFileSync(process.argv[2]));
const page = doc.getPage(+(process.argv[3] ?? 1) - 1);
const c = page.node.Contents();
const s = (c instanceof PDFArray ? doc.context.lookup(c.get(0)) : c) as PDFRawStream;
const { texts, paths } = interpret(decodePDFRawStream(s).decode());
// gom glyph theo baseline
const rows = new Map<string, number[]>();
for (const t of texts) { const k = t.y.toFixed(1); rows.set(k, [...(rows.get(k) ?? []), t.x]); }
console.log('text baselines (y: n glyphs, minX, fs):');
for (const [y, xs] of [...rows].sort((a, b) => +b[0] - +a[0])) if (+y < 130 || +y > 360) console.log(y, xs.length, Math.min(...xs).toFixed(1));
console.log('painted paths in table area:');
for (const p of paths) if (p.y1 < 130 || p.y0 > 360) console.log(p.op, [p.x0, p.y0, p.x1, p.y1].map((n) => n.toFixed(1)).join(','));

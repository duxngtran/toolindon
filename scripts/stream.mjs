import { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import fs from 'fs';
const [file, pageNo='1'] = process.argv.slice(2);
const doc = await PDFDocument.load(fs.readFileSync(file));
const page = doc.getPage(+pageNo-1);
const c = page.node.Contents();
const streams = c instanceof PDFArray ? c.asArray().map(r=>doc.context.lookup(r)) : [c];
console.log('streams', streams.length, 'resources', page.node.Resources().keys().map(String));
const xo = page.node.Resources().get(PDFName.of('XObject'));
if (xo) console.log('xobjects', doc.context.lookup(xo).keys().map(String));
for (const s of streams) {
  const txt = Buffer.from(decodePDFRawStream(s).decode()).toString('latin1');
  console.log('len', txt.length); console.log(txt.slice(0, +process.argv[4]||3000));
}

import { PDFArray, PDFDocument, PDFName, PDFPage, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib';

function streamBytes(s: unknown): Uint8Array {
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
  if (s instanceof PDFStream) return s.getContents();
  return new Uint8Array();
}

/** Nội dung (đã giải nén) của trang, nối các stream bằng xuống dòng. */
export function getPageContent(doc: PDFDocument, page: PDFPage): Uint8Array {
  const c = page.node.get(PDFName.of('Contents'));
  if (!c) return new Uint8Array();
  const resolved = doc.context.lookup(c);
  const parts = resolved instanceof PDFArray
    ? resolved.asArray().map((r) => streamBytes(doc.context.lookup(r)))
    : [streamBytes(resolved)];
  const total = parts.reduce((s, p) => s + p.length + 1, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; out[o++] = 0x0a; }
  return out;
}

export function setPageContent(doc: PDFDocument, page: PDFPage, bytes: Uint8Array) {
  const stream = doc.context.flateStream(bytes);
  page.node.set(PDFName.of('Contents'), doc.context.register(stream));
}

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFPage, PDFRawStream, PDFStream, decodePDFRawStream, type PDFObject } from 'pdf-lib';
import type { FormResolver, Matrix } from './contentStream.ts';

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

/** Resolver để bộ thông dịch đi vào Form XObject (/Name Do). */
export function formResolver(doc: PDFDocument, resources: unknown): FormResolver {
  return (rawName: string) => {
    const res = doc.context.lookup(resources as PDFObject);
    if (!(res instanceof PDFDict)) return null;
    const xobjs = res.lookup(PDFName.of('XObject'));
    if (!(xobjs instanceof PDFDict)) return null;
    const obj = xobjs.lookup(PDFName.of(rawName.replace(/^\//, '')));
    if (!(obj instanceof PDFStream) || obj.dict.get(PDFName.of('Subtype'))?.toString() !== '/Form') return null;
    const nums = (key: string, def: number[]) => {
      const a = obj.dict.lookup(PDFName.of(key));
      return a instanceof PDFArray ? a.asArray().map((n) => (n instanceof PDFNumber ? n.asNumber() : 0)) : def;
    };
    return {
      bytes: streamBytes(obj),
      matrix: nums('Matrix', [1, 0, 0, 1, 0, 0]) as Matrix,
      bbox: nums('BBox', [-1e5, -1e5, 1e5, 1e5]) as [number, number, number, number],
      resolve: formResolver(doc, obj.dict.get(PDFName.of('Resources')) ?? resources),
    };
  };
}

/**
 * Bộ tokenizer + thông dịch tối giản cho PDF content stream.
 *
 * Mục đích: biết mỗi lệnh vẽ chữ / vẽ đường nằm ở đâu trên trang (toạ độ
 * trang, gốc dưới-trái), để XOÁ THẬT các glyph của dòng quà tặng thay vì
 * chỉ che trắng. Mọi byte không bị xoá được giữ nguyên 100% → barcode,
 * QR, mã vận đơn không bị đụng tới.
 */

export type TokenType =
  | 'number' | 'name' | 'string' | 'hex' | 'op'
  | 'arrayStart' | 'arrayEnd' | 'dictStart' | 'dictEnd' | 'inlineImage';

export interface Token {
  type: TokenType;
  raw: string;
  start: number; // vị trí byte
  end: number;   // vị trí byte (không bao gồm)
}

export type Matrix = [number, number, number, number, number, number];

export interface TextShow {
  x: number;
  y: number;
  fontSize: number;
  /** khoảng byte của toán hạng + toán tử (để xoá) */
  start: number;
  end: number;
}

export interface PaintedPath {
  x0: number; y0: number; x1: number; y1: number;
  op: string;
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

const bytesToStr = (b: Uint8Array, s: number, e: number) => {
  let out = '';
  for (let i = s; i < e; i++) out += String.fromCharCode(b[i]);
  return out;
};

export function tokenize(b: Uint8Array): Token[] {
  const toks: Token[] = [];
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 0x25) { // % comment
      while (i < n && b[i] !== 0x0a && b[i] !== 0x0d) i++;
      continue;
    }
    const start = i;
    if (c === 0x28) { // ( string
      let depth = 0;
      while (i < n) {
        const ch = b[i];
        if (ch === 0x5c) { i += 2; continue; }
        if (ch === 0x28) depth++;
        else if (ch === 0x29) { depth--; if (depth === 0) { i++; break; } }
        i++;
      }
      toks.push({ type: 'string', raw: bytesToStr(b, start, i), start, end: i });
      continue;
    }
    if (c === 0x3c) { // < hex or <<
      if (b[i + 1] === 0x3c) { i += 2; toks.push({ type: 'dictStart', raw: '<<', start, end: i }); continue; }
      while (i < n && b[i] !== 0x3e) i++;
      i++;
      toks.push({ type: 'hex', raw: bytesToStr(b, start, i), start, end: i });
      continue;
    }
    if (c === 0x3e && b[i + 1] === 0x3e) { i += 2; toks.push({ type: 'dictEnd', raw: '>>', start, end: i }); continue; }
    if (c === 0x5b) { i++; toks.push({ type: 'arrayStart', raw: '[', start, end: i }); continue; }
    if (c === 0x5d) { i++; toks.push({ type: 'arrayEnd', raw: ']', start, end: i }); continue; }
    if (c === 0x2f) { // /name
      i++;
      while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
      toks.push({ type: 'name', raw: bytesToStr(b, start, i), start, end: i });
      continue;
    }
    // số hoặc toán tử
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    if (i === start) { i++; continue; } // ký tự lạ ({ } >) – bỏ qua
    const raw = bytesToStr(b, start, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw)) {
      toks.push({ type: 'number', raw, start, end: i });
    } else if (raw === 'BI') {
      // ảnh inline: nhảy tới sau "EI"
      let j = i;
      while (j < n - 2) {
        if (WS.has(b[j]) && b[j + 1] === 0x45 && b[j + 2] === 0x49 && (j + 3 >= n || WS.has(b[j + 3]))) { j += 3; break; }
        j++;
      }
      i = j;
      toks.push({ type: 'inlineImage', raw: 'BI', start, end: i });
    } else {
      toks.push({ type: 'op', raw, start, end: i });
    }
  }
  return toks;
}

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** a × b theo quy ước PDF (vector hàng) */
export function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

const apply = (m: Matrix, x: number, y: number): [number, number] =>
  [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

const TEXT_SHOW = new Set(['Tj', 'TJ', "'", '"']);
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);

export interface FormXObject {
  bytes: Uint8Array;
  matrix: Matrix;
  bbox: [number, number, number, number];
  resolve?: FormResolver;
}
export type FormResolver = (name: string) => FormXObject | null;

export function interpret(bytes: Uint8Array, initialCtm: Matrix = IDENTITY, resolveForm?: FormResolver, depth = 0) {
  const toks = tokenize(bytes);
  const texts: TextShow[] = [];
  const paths: PaintedPath[] = [];

  let ctm: Matrix = initialCtm;
  const stack: Matrix[] = [];
  let tm: Matrix = IDENTITY;
  let tlm: Matrix = IDENTITY;
  let fontSize = 0;
  let leading = 0;
  let pathPts: [number, number][] = [];

  // toán hạng đang chờ: lưu index token bắt đầu
  let operandStart = 0;
  const operands: Token[] = [];
  let arrayDepth = 0;

  const num = (k: number) => parseFloat(operands[operands.length - k]?.raw ?? '0');

  const newLine = (tx: number, ty: number) => {
    tlm = mul([1, 0, 0, 1, tx, ty], tlm);
    tm = tlm;
  };

  for (let t = 0; t < toks.length; t++) {
    const tok = toks[t];
    if (operands.length === 0 && arrayDepth === 0) operandStart = tok.start;
    if (tok.type === 'arrayStart') { arrayDepth++; operands.push(tok); continue; }
    if (tok.type === 'arrayEnd') { arrayDepth--; operands.push(tok); continue; }
    if (tok.type === 'inlineImage') {
      const [x0, y0] = apply(ctm, 0, 0); const [x1, y1] = apply(ctm, 1, 1);
      paths.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), op: 'BI' });
      operands.length = 0; continue;
    }
    if (tok.type !== 'op' || arrayDepth > 0) { operands.push(tok); continue; }

    const op = tok.raw;
    switch (op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() ?? initialCtm; break;
      case 'cm': ctm = mul([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); break;
      case 'BT': tm = IDENTITY; tlm = IDENTITY; break;
      case 'Tf': fontSize = num(1); break;
      case 'TL': leading = num(1); break;
      case 'Tm': tm = tlm = [num(6), num(5), num(4), num(3), num(2), num(1)]; break;
      case 'Td': newLine(num(2), num(1)); break;
      case 'TD': leading = -num(1); newLine(num(2), num(1)); break;
      case 'T*': newLine(0, -leading); break;
      case 'm': case 'l': pathPts.push(apply(ctm, num(2), num(1))); break;
      case 'c': pathPts.push(apply(ctm, num(2), num(1))); break;
      case 'v': case 'y': pathPts.push(apply(ctm, num(2), num(1))); break;
      case 're': {
        const x = num(4), y = num(3), w = num(2), h = num(1);
        pathPts.push(apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h));
        break;
      }
      case 'n': pathPts = []; break; // kết thúc path không vẽ (thường sau W clip)
      case 'Do': {
        const form = depth < 8 ? resolveForm?.(operands[operands.length - 1]?.raw ?? '') : null;
        if (form) {
          const fctm = mul(form.matrix, ctm);
          const [bx0, by0, bx1, by1] = form.bbox;
          const c = [apply(fctm, bx0, by0), apply(fctm, bx1, by1), apply(fctm, bx0, by1), apply(fctm, bx1, by0)];
          const clip = { x0: Math.min(...c.map((p) => p[0])), x1: Math.max(...c.map((p) => p[0])), y0: Math.min(...c.map((p) => p[1])), y1: Math.max(...c.map((p) => p[1])) };
          const sub = interpret(form.bytes, fctm, form.resolve, depth + 1);
          for (const p of sub.paths) {
            const x0 = Math.max(p.x0, clip.x0), x1 = Math.min(p.x1, clip.x1);
            const y0 = Math.max(p.y0, clip.y0), y1 = Math.min(p.y1, clip.y1);
            if (x1 > x0 && y1 > y0) paths.push({ ...p, x0, x1, y0, y1 });
          }
          break;
        }
        const [x0, y0] = apply(ctm, 0, 0); const [x1, y1] = apply(ctm, 1, 1);
        paths.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), op: 'Do' });
        break;
      }
      default:
        if (TEXT_SHOW.has(op)) {
          if (op === "'" || op === '"') newLine(0, -leading);
          const trm = mul([fontSize, 0, 0, fontSize, 0, 0], mul(tm, ctm));
          const [x, y] = apply(mul(tm, ctm), 0, 0);
          texts.push({ x, y, fontSize: Math.hypot(trm[2], trm[3]), start: operandStart, end: tok.end });
        } else if (PAINT.has(op)) {
          if (pathPts.length) {
            const xs = pathPts.map((p) => p[0]); const ys = pathPts.map((p) => p[1]);
            paths.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), op });
          }
          pathPts = [];
        }
    }
    operands.length = 0;
  }
  return { texts, paths };
}

const inRect = (x: number, y: number, r: Rect) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

/**
 * Xoá các lệnh vẽ chữ (Tj/TJ/'/") có điểm gốc nằm trong một trong các vùng.
 * Các toán tử định vị (Td, Tm…) được giữ lại nên glyph phía sau không lệch.
 */
export function removeTextInRegions(bytes: Uint8Array, regions: Rect[], initialCtm: Matrix = IDENTITY): Uint8Array {
  if (!regions.length) return bytes;
  const { texts } = interpret(bytes, initialCtm);
  const drop = texts.filter((t) => regions.some((r) => inRect(t.x, t.y, r)));
  if (!drop.length) return bytes;
  const out = new Uint8Array(bytes.length);
  let w = 0; let r = 0;
  for (const d of drop) {
    out.set(bytes.subarray(r, d.start), w); w += d.start - r;
    r = d.end;
  }
  out.set(bytes.subarray(r), w); w += bytes.length - r;
  return out.slice(0, w);
}

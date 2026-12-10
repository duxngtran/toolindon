import { describe, expect, it } from 'vitest';
import { IDENTITY, tokenize, interpret, removeTextInRegions } from './contentStream.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

describe('tokenize', () => {
  it('tách số, tên, chuỗi hex, chuỗi thường và toán tử', () => {
    const toks = tokenize(enc('/F1 12 Tf (a\\)b) Tj <00AB> Tj [1 (x)] TJ'));
    expect(toks.map((t) => t.type)).toEqual([
      'name', 'number', 'op', 'string', 'op', 'hex', 'op',
      'arrayStart', 'number', 'string', 'arrayEnd', 'op',
    ]);
    expect(toks[3].raw).toBe('(a\\)b)');
  });

  it('xử lý chuỗi lồng ngoặc', () => {
    const toks = tokenize(enc('(a(b)c) Tj'));
    expect(toks[0].raw).toBe('(a(b)c)');
    expect(toks[1].raw).toBe('Tj');
  });
});

describe('interpret', () => {
  it('tính vị trí glyph theo CTM + Tm + Td (kiểu Skia lật trục y)', () => {
    // Giống file TikTok: cm lật trục y, Tm lật lại, Td dịch từng glyph
    const src = '0.5 0 0 -0.5 10 400 cm BT /F1 20 Tf 1 0 0 -1 0 0 Tm 0 -100 Td <0001> Tj 10 0 Td <0002> Tj ET';
    const { texts } = interpret(enc(src));
    expect(texts).toHaveLength(2);
    expect(texts[0].x).toBeCloseTo(10);
    expect(texts[0].y).toBeCloseTo(350); // Tm lật: y_user=+100 → 400 - 0.5*100
    expect(texts[1].x).toBeCloseTo(15);
    expect(texts[1].fontSize).toBeCloseTo(10);
  });

  it('q/Q khôi phục CTM', () => {
    const src = 'q 1 0 0 1 100 100 cm Q BT 1 0 0 1 5 5 Tm (a) Tj ET';
    const { texts } = interpret(enc(src));
    expect(texts[0].x).toBeCloseTo(5);
    expect(texts[0].y).toBeCloseTo(5);
  });

  it('ghi nhận đường kẻ đã vẽ (fill/stroke) với bbox, bỏ qua clip', () => {
    const src = '0 0 m 100 0 l 100 1 l 0 1 l h W n 10 20 m 200 20 l 200 21 l 10 21 l h f 5 5 50 2 re S';
    const { paths } = interpret(enc(src));
    expect(paths).toHaveLength(2);
    expect(paths[0]).toMatchObject({ x0: 10, y0: 20, x1: 200, y1: 21 });
    expect(paths[1]).toMatchObject({ x0: 5, y0: 5, x1: 55, y1: 7 });
  });
});

describe('interpret + Form XObject', () => {
  it('đi vào form, áp Matrix và cắt đường kẻ theo BBox', () => {
    const form = enc('0 10 300 1 re f 0 500 300 1 re f');
    const { paths } = interpret(enc('q 1 0 0 1 0 100 cm /S1 Do Q'), IDENTITY, (name) =>
      name === '/S1' ? { bytes: form, matrix: IDENTITY, bbox: [0, 0, 300, 50] } : null);
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatchObject({ y0: 110, y1: 111 });
  });
});

describe('removeTextInRegions', () => {
  it('chỉ bỏ lệnh vẽ chữ nằm trong vùng, giữ nguyên phần còn lại từng byte', () => {
    const src = 'BT 1 0 0 1 10 100 Tm (keep) Tj ET\nBT 1 0 0 1 10 50 Tm (drop) Tj [(x) 3 (y)] TJ ET q 1 0 0 1 0 0 cm Q';
    const out = dec(removeTextInRegions(enc(src), [{ x0: 0, y0: 40, x1: 300, y1: 60 }]));
    expect(out).toContain('(keep) Tj');
    expect(out).not.toContain('drop');
    expect(out).not.toContain('TJ');
    expect(out).toContain('1 0 0 1 10 50 Tm');
    expect(out).toContain('q 1 0 0 1 0 0 cm Q');
  });

  it('không đụng tới ảnh (Do) dù nằm trong vùng', () => {
    const src = 'q 100 0 0 30 0 40 cm /Im1 Do Q';
    const out = dec(removeTextInRegions(enc(src), [{ x0: 0, y0: 0, x1: 300, y1: 100 }]));
    expect(out).toBe(src);
  });
});

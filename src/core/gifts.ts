/**
 * Nhận diện dòng QUÀ TẶNG theo từ khóa (dùng chung cho mọi sàn).
 *  - Từ khóa trong ngoặc vuông, vd "[QUÀ TẶNG KHÔNG BÁN]": khớp ở ĐẦU tên.
 *  - Từ khóa thường, vd "tặng kèm", "quà tặng": khớp ở CUỐI tên.
 * Nhờ vậy "[ MUA 1 TẶNG 1 ] Nước giặt…" hay "Khung lồng Tặng Kèm Dầu Ủ" vẫn là SP thật.
 * So sánh sau khi chuẩn hoá: NFC, không phân biệt hoa thường, gom khoảng trắng,
 * bỏ dấu cách sát ngoặc, bỏ dấu câu ở cuối tên.
 */
export const DEFAULT_GIFT_KEYWORDS: readonly string[] = ['[QUÀ TẶNG KHÔNG BÁN]', 'tặng kèm', 'quà tặng'];

/** Từ khóa khoá cứng: dòng có tiền tố này LUÔN bị xoá, người dùng không tắt / bỏ được. */
export const LOCKED_GIFT_KEYWORD = '[QUÀ TẶNG KHÔNG BÁN]';

export const normalizeName = (s: string) =>
  s.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();

const normBrackets = (s: string) => normalizeName(s).replace(/\[\s+/g, '[').replace(/\s+\]/g, ']');
const stripTrailingPunct = (s: string) => s.replace(/[\s\p{P}]+$/u, '');

/** Danh sách từ khóa người dùng sửa được = bỏ từ khóa khoá cứng ra. */
export function editableGiftKeywords(list: readonly string[]): string[] {
  const locked = normBrackets(LOCKED_GIFT_KEYWORD);
  return list.filter((k) => normBrackets(k) !== locked);
}

/** Dòng có tiền tố khoá cứng [QUÀ TẶNG KHÔNG BÁN] */
export const isLockedGiftName = (name: string) => isGiftName(name, [LOCKED_GIFT_KEYWORD]);

export function isGiftName(name: string, keywords: readonly string[] = DEFAULT_GIFT_KEYWORDS): boolean {
  const n = normBrackets(name);
  const tail = stripTrailingPunct(n);
  return keywords.some((raw) => {
    const k = normBrackets(raw);
    if (!k) return false;
    if (k.startsWith('[')) return n.startsWith(k);
    const kk = stripTrailingPunct(k);
    return kk.length > 0 && (tail === kk || tail.endsWith(' ' + kk));
  });
}

import { describe, expect, it } from 'vitest';
import { DEFAULT_GIFT_KEYWORDS, LOCKED_GIFT_KEYWORD, editableGiftKeywords, isGiftName } from './gifts.ts';

describe('isGiftName — từ khóa quà tặng (mọi sàn)', () => {
  it('mặc định có 3 từ khóa', () => {
    expect(DEFAULT_GIFT_KEYWORDS).toEqual(['[QUÀ TẶNG KHÔNG BÁN]', 'tặng kèm', 'quà tặng']);
  });

  it('[QUÀ TẶNG KHÔNG BÁN] là từ khóa khoá cứng, không nằm trong danh sách người dùng sửa', () => {
    expect(LOCKED_GIFT_KEYWORD).toBe('[QUÀ TẶNG KHÔNG BÁN]');
    expect(editableGiftKeywords(DEFAULT_GIFT_KEYWORDS)).toEqual(['tặng kèm', 'quà tặng']);
    expect(editableGiftKeywords(['[ quà tặng không bán ]', 'hàng tặng'])).toEqual(['hàng tặng']);
  });

  it('từ khóa trong ngoặc: chỉ khớp ở ĐẦU tên (bỏ qua dấu cách trong ngoặc, hoa thường, NFD)', () => {
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] Thẻ Bảo Hành Sản Phẩm')).toBe(true);
    expect(isGiftName('  [ Quà tặng không bán ]Dầu Ủ Lồng 1 Lọ')).toBe(true);
    expect(isGiftName('[QUÀ TẶNG KHÔNG BÁN] Dầu'.normalize('NFD'))).toBe(true);
    expect(isGiftName('Thẻ [QUÀ TẶNG KHÔNG BÁN]')).toBe(false);
  });

  it('"tặng kèm" / "quà tặng": chỉ khớp ở CUỐI tên', () => {
    expect(isGiftName('Miếng chà xanh tặng kèm')).toBe(true);
    expect(isGiftName('Móc khóa quà tặng')).toBe(true);
    expect(isGiftName('Túi vải QUÀ TẶNG.')).toBe(true); // dấu câu cuối tên không tính
    expect(isGiftName('Khung Lồng Tre Già Tặng Kèm Dầu Ủ Lồng')).toBe(false);
    expect(isGiftName('Quà tặng sinh nhật hộp gỗ')).toBe(false);
  });

  it('KHÔNG xoá "[ MUA 1 TẶNG 1 ] Nước giặt…" (sản phẩm thật)', () => {
    expect(isGiftName('[ MUA 1 TẶNG 1 ]Nước giặt Thái Lan Hygiene túi 1800ml')).toBe(false);
  });

  it('dùng được bộ từ khóa người dùng tự sửa', () => {
    expect(isGiftName('Miếng chà xanh tặng kèm', ['[KM]'])).toBe(false);
    expect(isGiftName('[KM] Bàn chải', ['[KM]'])).toBe(true);
    expect(isGiftName('Bàn chải hàng tặng', ['hàng tặng', '  '])).toBe(true);
    expect(isGiftName('Bất kỳ', [])).toBe(false);
  });
});

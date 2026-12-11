/** Lưu tùy chọn + tên ngắn trên máy (localStorage) — không gửi đi đâu. */
import { DEFAULT_GIFT_KEYWORDS, editableGiftKeywords } from '../core/gifts.ts';
import type { PaperSize } from '../core/pipeline.ts';

export interface UiOptions {
  /** Loại bỏ dòng [QUÀ TẶNG KHÔNG BÁN] — mặc định BẬT cho người dùng mới */
  removeGifts: boolean;
  summaryPage: boolean;
  separatorPages: boolean;
  groupBand: boolean;
  qtyMarker: boolean;
  autoPrint: boolean;
  /** Khổ giấy của máy in; 'auto' = theo nhãn lớn nhất */
  paper: PaperSize;
}

const KEY_OPTS = 'tlc.options.v1';
const KEY_ALIAS = 'tlc.aliases.v1';
const KEY_EXTRA = 'tlc.exclusions.v1';
const KEY_GIFT = 'tlc.giftKeywords.v1';

export const DEFAULT_UI_OPTIONS: UiOptions = {
  removeGifts: true,
  summaryPage: true,
  separatorPages: false,
  groupBand: true,
  qtyMarker: true,
  autoPrint: false,
  paper: 'auto',
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

export const loadOptions = () => read<UiOptions>(KEY_OPTS, { ...DEFAULT_UI_OPTIONS });
export const saveOptions = (o: UiOptions) => localStorage.setItem(KEY_OPTS, JSON.stringify(o));
export const loadAliases = () => read<Record<string, string>>(KEY_ALIAS, {});
export const saveAliases = (a: Record<string, string>) => localStorage.setItem(KEY_ALIAS, JSON.stringify(a));

/** Các đoạn chữ loại trừ thêm do người dùng nhập */
export function loadExtraExclusions(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY_EXTRA) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}
export const saveExtraExclusions = (list: string[]) => localStorage.setItem(KEY_EXTRA, JSON.stringify(list));

/** Từ khóa quà tặng người dùng sửa được (không gồm [QUÀ TẶNG KHÔNG BÁN] — khoá cứng); chưa lưu → bộ mặc định */
export function loadGiftKeywords(): string[] {
  try {
    const raw = localStorage.getItem(KEY_GIFT);
    const v = raw ? JSON.parse(raw) : null;
    return editableGiftKeywords(Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : DEFAULT_GIFT_KEYWORDS);
  } catch {
    return editableGiftKeywords(DEFAULT_GIFT_KEYWORDS);
  }
}
export const saveGiftKeywords = (list: string[]) => localStorage.setItem(KEY_GIFT, JSON.stringify(list));

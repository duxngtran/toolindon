/** Lưu tùy chọn + tên ngắn trên máy (localStorage) — không gửi đi đâu. */
import type { MixedMode } from '../core/arrange.ts';

export interface UiOptions {
  mixedMode: MixedMode;
  summaryPage: boolean;
  separatorPages: boolean;
  groupBand: boolean;
  qtyMarker: boolean;
  autoPrint: boolean;
}

const KEY_OPTS = 'tlc.options.v1';
const KEY_ALIAS = 'tlc.aliases.v1';

export const DEFAULT_UI_OPTIONS: UiOptions = {
  mixedMode: 'separate',
  summaryPage: true,
  separatorPages: false,
  groupBand: true,
  qtyMarker: true,
  autoPrint: false,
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

import './style.css';
import boldUrl from './assets/BeVietnamPro_700Bold.ttf?url';
import regularUrl from './assets/BeVietnamPro_400Regular.ttf?url';
import { arrangeOrders, MIXED_KEY } from './core/arrange.ts';
import { aliasKey, type Fonts } from './core/compose.ts';
import {
  analyzeFiles, buildOutput, PAPER_SIZES, scanFile, statsLine,
  type Analysis, type BuildResult, type PaperSize, type SourceFile,
} from './core/pipeline.ts';
import { giftRows, productRows, type Order, type Platform } from './core/types.ts';
import { browserPdfjs, renderPagesInto, type MarkRect } from './ui/pdfjs.ts';
import { printPdf } from './ui/print.ts';
import {
  loadAliases, loadExtraExclusions, loadGiftKeywords, loadOptions, saveAliases, saveExtraExclusions,
  saveGiftKeywords, saveOptions, type UiOptions,
} from './ui/storage.ts';
import { applyExclusions, countExclusionMatches, matchesExtra } from './core/exclusions.ts';
import { DEFAULT_GIFT_KEYWORDS, LOCKED_GIFT_KEYWORD, editableGiftKeywords } from './core/gifts.ts';
import { PLATFORM_LABEL } from './core/platforms.ts';

/** Đã chốt (11/12/2026): đơn nhiều SP khác nhau gom vào nhóm "Đơn hỗn hợp" ở cuối. */
const MIXED_MODE = 'separate' as const;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const views = { drop: $('view-drop'), busy: $('view-busy'), result: $('view-result') };
const fileInput = $<HTMLInputElement>('file-input');
const dropzone = $('dropzone');
const pdfFrame = $<HTMLIFrameElement>('pdf-frame');
const printFrame = $<HTMLIFrameElement>('print-frame');

/** 1 file trong danh sách chờ */
interface QueuedFile extends SourceFile {
  id: number;
  status: 'reading' | 'ok' | 'error';
  pages: number;
  platforms: Platform[];
  unknownPages: number;
  error?: string;
}

let nextId = 1;

const state = {
  queue: [] as QueuedFile[],
  files: [] as SourceFile[],
  analysis: null as Analysis | null,
  result: null as BuildResult | null,
  url: null as string | null,
  excluded: new Set<string>(),
  opts: loadOptions() as UiOptions,
  aliases: loadAliases(),
  extraExclusions: loadExtraExclusions(),
  giftKeywords: loadGiftKeywords(),
  building: false,
  pending: false,
};

let fontsPromise: Promise<Fonts> | null = null;
const loadFonts = () =>
  (fontsPromise ??= Promise.all([regularUrl, boldUrl].map((u) => fetch(u).then((r) => r.arrayBuffer())))
    .then(([regular, bold]) => ({ regular: new Uint8Array(regular), bold: new Uint8Array(bold) })));

function show(view: keyof typeof views) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== view;
}

function setBusy(text: string) {
  $('busy-text').textContent = text;
  show('busy');
}

function dropError(msg: string | null) {
  const el = $('drop-error');
  el.hidden = !msg;
  el.textContent = msg ?? '';
}

/* ---------------- danh sách chờ ---------------- */

/** Thả file: CHƯA xử lý, chỉ thêm vào danh sách chờ (đếm trang + nhận sàn). */
async function addFiles(list: FileList | File[]) {
  const files = Array.from(list);
  if (!files.length) return;
  dropError(null);
  show('drop');
  const added: QueuedFile[] = files.map((f) => ({
    id: nextId++, name: f.name, bytes: new Uint8Array(), status: 'reading', pages: 0, platforms: [], unknownPages: 0,
  }));
  state.queue.push(...added);
  renderQueue();
  await Promise.all(files.map(async (f, i) => {
    const q = added[i];
    try {
      q.bytes = new Uint8Array(await f.arrayBuffer());
      if (!new TextDecoder().decode(q.bytes.subarray(0, 1024)).includes('%PDF')) throw new Error('Không phải file PDF');
      const info = await scanFile(q.bytes, browserPdfjs);
      Object.assign(q, info, { status: 'ok' });
    } catch (err) {
      Object.assign(q, { status: 'error', error: (err as Error).message || 'Không đọc được file' });
    }
    renderQueue();
  }));
}

const okFiles = () => state.queue.filter((q) => q.status === 'ok');

function platformBadges(q: QueuedFile): string {
  if (q.status === 'reading') return '<span class="badge badge-wait">đang đọc…</span>';
  if (q.status === 'error') return `<span class="badge badge-err">Không đọc được file</span>`;
  const known = q.platforms.map((p) => `<span class="badge badge-${p}">${esc(PLATFORM_LABEL[p])}</span>`).join('');
  const unknown = q.unknownPages
    ? `<span class="badge badge-warn" title="In nguyên bản ở cuối, không sắp xếp">Không nhận ra mẫu đơn${q.platforms.length ? ` (${q.unknownPages} trang)` : ''}</span>`
    : '';
  return known + unknown;
}

function renderQueue() {
  const ok = okFiles();
  const pages = ok.reduce((s, q) => s + q.pages, 0);
  const reading = state.queue.some((q) => q.status === 'reading');
  $('queue').hidden = !state.queue.length;
  $('queue-summary').textContent = `${state.queue.length} file`;
  $('queue-list').innerHTML = state.queue.map((q) => `
    <li class="queue-item ${q.status}">
      <svg class="qi-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z M14 3v5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
      <div class="qi-main">
        <div class="qi-name" title="${esc(q.name)}">${esc(q.name)}</div>
        <div class="qi-meta">${q.status === 'ok' ? `${q.pages} trang` : q.status === 'error' ? esc(q.error ?? '') : ''} ${platformBadges(q)}</div>
      </div>
      <button class="qi-remove" type="button" data-remove="${q.id}" aria-label="Xóa ${esc(q.name)} khỏi danh sách">✕</button>
    </li>`).join('');
  $('queue-list').querySelectorAll<HTMLButtonElement>('button[data-remove]').forEach((b) => {
    b.addEventListener('click', () => {
      state.queue = state.queue.filter((q) => q.id !== +b.dataset.remove!);
      renderQueue();
    });
  });
  const btn = $<HTMLButtonElement>('btn-start');
  btn.disabled = !ok.length || reading;
  btn.textContent = ok.length ? `BẮT ĐẦU (${ok.length} file · ${pages} trang)` : 'BẮT ĐẦU';
  $('btn-back').hidden = !state.result;
}

/** BẮT ĐẦU: gộp mọi file → xóa quà → sắp xếp chung → picking list chung → hiện PDF. */
async function start() {
  const ok = okFiles();
  if (!ok.length) return;
  dropError(null);
  state.files = ok.map((q) => ({ name: q.name, bytes: q.bytes }));
  state.excluded = new Set();
  setBusy(`Đang đọc ${ok.length} file…`);
  try {
    state.analysis = await analyzeFiles(state.files, browserPdfjs, (m) => setBusy(m));
    if (!state.analysis.orders.length && !state.analysis.unknownPages.length) {
      state.analysis = null;
      show('drop');
      dropError('Không tìm thấy nhãn nào trong các file đã chọn.');
      return;
    }
    setBusy('Đang sắp xếp và dựng file in…');
    await rebuild();
    show('result');
    renderSidebar();
    if (state.opts.autoPrint) doPrint();
  } catch (err) {
    console.error(err);
    show('drop');
    dropError(`Lỗi khi xử lý: ${(err as Error).message}`);
  }
}

/* ---------------- dựng PDF ---------------- */

async function rebuild() {
  if (!state.analysis) return;
  if (state.building) { state.pending = true; return; }
  state.building = true;
  $<HTMLButtonElement>('btn-print').disabled = true;
  try {
    do {
      state.pending = false;
      const fonts = await loadFonts();
      state.result = await buildOutput(state.analysis, {
        ...state.opts, mixedMode: MIXED_MODE, excluded: state.excluded, aliases: state.aliases,
        extraExclusions: state.extraExclusions, giftKeywords: state.giftKeywords,
      }, fonts);
    } while (state.pending);
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(new Blob([state.result.pdf as BlobPart], { type: 'application/pdf' }));
    pdfFrame.src = `${state.url}#view=Fit`;
    renderStats();
    renderOrders();
  } finally {
    state.building = false;
    $<HTMLButtonElement>('btn-print').disabled = !state.result?.stats.orders;
  }
}

let rebuildTimer = 0;
const scheduleRebuild = (ms = 120) => {
  clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(rebuild, ms);
};

/* ---------------- sidebar ---------------- */

function renderStats() {
  const r = state.result!;
  const a = state.analysis!;
  $('stats').innerHTML = `
    <div class="stats-main">${esc(statsLine(r.stats))}</div>
    <div class="stats-sub">${a.files.length} file · ${r.groups.length} nhóm${r.stats.summaryPages ? ` · ${r.stats.summaryPages} trang tổng kết` : ''}${r.stats.separatorPages ? ` · ${r.stats.separatorPages} trang ngăn cách` : ''} · khổ ${paperText(r)}</div>`;
  $('order-count').textContent = `${r.stats.orders}/${a.orders.length}`;

  const warns: string[] = [];
  const byId = new Map(a.orders.map((o) => [o.orderId, o]));
  if (a.suspectOrderIds.length) {
    warns.push(`<div class="warn warn-red"><b>Đơn này có thể thiếu sản phẩm trên nhãn</b> (Tổng SL sản phẩm lớn hơn số SP in trên nhãn — Shopee ẩn bớt khi danh sách dài). Mở đơn trên Shopee để kiểm tra: ${a.suspectOrderIds.map((id) => esc(`${byId.get(id)?.recipientName ?? ''} (…${id.slice(-6)})`)).join(', ')}.</div>`);
  }
  if (r.scaledOrderIds.length) {
    warns.push(`<div class="warn warn-red"><b>${r.scaledOrderIds.length} nhãn lớn hơn khổ giấy</b> nên đã được thu nhỏ — in thử và kiểm tra barcode còn quét được không, hoặc chọn khổ giấy lớn hơn trong Tùy chọn.</div>`);
  }
  if (a.unknownPages.length) {
    warns.push(`<b>${a.unknownPages.length} trang không nhận ra mẫu đơn</b> — vẫn in nguyên bản ở cuối file, không sắp xếp: ${[...new Set(a.unknownPages.map((u) => a.files[u.fileIndex].name))].map(esc).join(', ')}.`);
  }
  if (a.duplicateOrderIds.length) warns.push(`<b>${a.duplicateOrderIds.length} đơn bị trùng</b> (cùng Order ID ở nhiều file) — chỉ giữ 1 bản.`);
  if (a.fallbackOrderIds.length) warns.push(`<b>${a.fallbackOrderIds.length} đơn</b> có bố cục lạ nên giữ nguyên trang gốc (vẫn đã xóa dòng quà): …${a.fallbackOrderIds.map((x) => esc(x.slice(-6))).join(', …')}`);
  const empty = r.placed.filter((p) => !productRows(p.order).length);
  if (empty.length) warns.push(`<b>${empty.length} đơn không còn sản phẩm nào</b> sau khi loại trừ — kiểm tra lại mục "Loại trừ sản phẩm": ${empty.map((p) => esc(p.order.recipientName)).join(', ')}.`);
  const same = r.placed.filter((p) => p.sameCustomer?.index === 1);
  if (same.length) warns.push(`<b>${same.length} khách đặt nhiều đơn</b> — nhãn có ghi "CÙNG KHÁCH", nên gói chung: ${same.map((p) => esc(p.order.recipientName)).join(', ')}.`);
  $('warnings').innerHTML = warns.map((w) => (w.startsWith('<div') ? w : `<div class="warn">${w}</div>`)).join('');
}

function paperText(r: BuildResult) {
  const mm = (pt: number) => Math.round((pt / 72) * 25.4);
  const p = state.opts.paper;
  return p === 'auto' ? `tự động ${mm(r.stats.paperW)}×${mm(r.stats.paperH)} mm` : PAPER_SIZES[p].label;
}

function renderSidebar() {
  renderOptions();
  renderAliases();
  renderExclusions();
}

/* ---------------- loại trừ sản phẩm ---------------- */

const removeGiftsBox = $<HTMLInputElement>('opt-remove-gifts');
const extraForm = $('extra-form');
const extraInput = $<HTMLInputElement>('extra-input');
const confirmDlg = $<HTMLDialogElement>('confirm-extra');

/** Tên SP (khác quà) khớp đoạn chữ — để người dùng thấy trước sẽ xoá gì */
function matchedNames(text: string): string[] {
  const names = new Set<string>();
  for (const o of state.analysis?.orders ?? []) {
    for (const r of o.rows) if (!r.isGift && matchesExtra(r.name, [text])) names.add(r.name);
  }
  return [...names];
}

const giftInput = $<HTMLInputElement>('gift-input');

function renderGiftKeywords() {
  const locked = `<span class="gift-chip locked" title="Luôn xoá — không tắt được">🔒 ${esc(LOCKED_GIFT_KEYWORD)}</span>`;
  $('gift-list').innerHTML = locked + state.giftKeywords
    .map((k, i) => `<span class="gift-chip">${esc(k)}<button type="button" data-remove-gift="${i}" aria-label="Bỏ từ khóa ${esc(k)}">✕</button></span>`).join('');
  $('gift-list').querySelectorAll<HTMLButtonElement>('button[data-remove-gift]').forEach((b) => {
    b.addEventListener('click', () => {
      state.giftKeywords.splice(+b.dataset.removeGift!, 1);
      saveGiftKeywords(state.giftKeywords);
      renderExclusions();
      scheduleRebuild();
    });
  });
}

function addGiftKeyword() {
  const t = giftInput.value.trim();
  if (!t) { giftInput.focus(); return; }
  if (editableGiftKeywords([t]).length && !state.giftKeywords.some((k) => k.toLocaleLowerCase('vi') === t.toLocaleLowerCase('vi'))) {
    state.giftKeywords.push(t);
    saveGiftKeywords(state.giftKeywords);
  }
  giftInput.value = '';
  renderExclusions();
  scheduleRebuild();
}

giftInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addGiftKeyword(); } });
$('gift-add').addEventListener('click', addGiftKeyword);
$('gift-reset').addEventListener('click', () => {
  state.giftKeywords = editableGiftKeywords(DEFAULT_GIFT_KEYWORDS);
  saveGiftKeywords(state.giftKeywords);
  renderExclusions();
  scheduleRebuild();
});

function renderExclusions() {
  removeGiftsBox.checked = state.opts.removeGifts;
  renderGiftKeywords();
  const orders = state.analysis?.orders ?? [];
  $('extra-list').innerHTML = state.extraExclusions.map((t, i) => {
    const n = countExclusionMatches(orders, t, state.giftKeywords);
    return `<div class="extra-chip"><span>Loại trừ: <b>${esc(t)}</b> <small>(${n ? `${n} dòng` : 'chưa khớp dòng nào'})</small></span>
      <button class="btn btn-sm" type="button" data-remove-extra="${i}" aria-label="Bỏ luật ${esc(t)}">Bỏ</button></div>`;
  }).join('');
  $('extra-list').querySelectorAll<HTMLButtonElement>('button[data-remove-extra]').forEach((b) => {
    b.addEventListener('click', () => {
      state.extraExclusions.splice(+b.dataset.removeExtra!, 1);
      saveExtraExclusions(state.extraExclusions);
      renderExclusions();
      scheduleRebuild();
    });
  });
  updateExtraPreview();
}

function updateExtraPreview() {
  const t = extraInput.value.trim();
  const el = $('extra-preview');
  if (!t) { el.textContent = 'Sản phẩm nào có tên chứa đoạn chữ này sẽ bị bỏ khỏi nhãn.'; return; }
  const names = matchedNames(t);
  const n = countExclusionMatches(state.analysis?.orders ?? [], t, state.giftKeywords);
  el.innerHTML = n
    ? `Sẽ bỏ <b>${n} dòng</b>: ${names.slice(0, 3).map(esc).join('; ')}${names.length > 3 ? '…' : ''}`
    : 'Chưa khớp sản phẩm nào trong file hiện tại (vẫn áp dụng cho file sau).';
}

function closeExtraForm() {
  extraInput.value = '';
  extraForm.hidden = true;
  $('btn-extra').hidden = false;
}

function addExtra() {
  const t = extraInput.value.trim();
  if (!t) { extraInput.focus(); return; }
  if (!state.extraExclusions.some((x) => x.toLocaleLowerCase('vi') === t.toLocaleLowerCase('vi'))) {
    state.extraExclusions.push(t);
    saveExtraExclusions(state.extraExclusions);
  }
  closeExtraForm();
  renderExclusions();
  scheduleRebuild();
}

removeGiftsBox.addEventListener('change', () => {
  state.opts.removeGifts = removeGiftsBox.checked;
  saveOptions(state.opts);
  scheduleRebuild();
});
$('btn-extra').addEventListener('click', () => {
  confirmDlg.returnValue = '';
  confirmDlg.showModal();
});
confirmDlg.addEventListener('close', () => {
  if (confirmDlg.returnValue !== 'yes') return;
  extraForm.hidden = false;
  $('btn-extra').hidden = true;
  updateExtraPreview();
  extraInput.focus();
});
extraInput.addEventListener('input', updateExtraPreview);
extraInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(); } });
$('extra-add').addEventListener('click', addExtra);
$('extra-cancel').addEventListener('click', closeExtraForm);

function renderOptions() {
  const o = state.opts;
  const box = (key: keyof UiOptions, title: string, hint: string) => `
    <label class="opt"><input type="checkbox" data-opt="${key}" ${o[key] ? 'checked' : ''}/>
      <span>${title}<small>${hint}</small></span></label>`;
  $('options').innerHTML = `
    ${box('summaryPage', 'Trang tổng kết đầu file', 'Danh sách nhặt hàng: số lượng theo từng mẫu/phân loại')}
    ${box('groupBand', 'Dải ghi nhóm trên nhãn', 'Ví dụ "TRE GIÀ · THÁI ĐẤU · SL 2"')}
    ${box('qtyMarker', 'Đánh dấu to "x2", "x3"', 'Cho đơn có số lượng lớn hơn 1')}
    ${box('separatorPages', 'Trang ngăn cách giữa các nhóm', 'Thêm 1 trang ghi tên nhóm trước mỗi nhóm')}
    ${box('autoPrint', 'Tự mở hộp thoại in khi xử lý xong', 'Áp dụng cho lần bấm BẮT ĐẦU tiếp theo')}
    <label class="opt opt-select"><span>Khổ giấy máy in<small>Mỗi nhãn đặt giữa khổ này ở tỉ lệ 100%; nhãn lớn hơn khổ giấy sẽ được thu nhỏ</small></span>
      <select id="opt-paper">
        <option value="auto">Tự động (theo nhãn lớn nhất)</option>
        ${Object.entries(PAPER_SIZES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}
      </select></label>`;
  const paperSel = $<HTMLSelectElement>('opt-paper');
  paperSel.value = o.paper;
  paperSel.addEventListener('change', () => {
    state.opts.paper = paperSel.value as PaperSize;
    saveOptions(state.opts);
    scheduleRebuild();
  });
  $('options').querySelectorAll<HTMLInputElement>('input[data-opt]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.opt as keyof UiOptions;
      (state.opts[key] as boolean) = el.checked;
      saveOptions(state.opts);
      if (key !== 'autoPrint') scheduleRebuild();
    });
  });
}

function renderAliases() {
  const names = new Map<string, string>();
  for (const o of state.analysis!.orders) for (const r of productRows(o)) names.set(aliasKey(r.name), r.name);
  $('aliases').innerHTML = [...names].map(([k, name], i) => `
    <div class="alias">
      <label for="alias-${i}">${esc(name)}</label>
      <input id="alias-${i}" data-key="${esc(k)}" value="${esc(state.aliases[k] ?? '')}" placeholder="Tên ngắn, vd. TRE GIÀ" maxlength="40" />
    </div>`).join('');
  $('aliases').querySelectorAll<HTMLInputElement>('input').forEach((el) => {
    el.addEventListener('input', () => {
      const k = el.dataset.key!;
      const v = el.value.trim();
      if (v) state.aliases[k] = v; else delete state.aliases[k];
      saveAliases(state.aliases);
      scheduleRebuild(500);
    });
  });
}

function renderOrders() {
  const a = state.analysis!;
  const r = state.result!;
  // hiện cả đơn đã bỏ chọn, theo đúng thứ tự nhóm
  const shown = applyExclusions(a.orders, { removeGifts: state.opts.removeGifts, extraExclusions: state.extraExclusions, giftKeywords: state.giftKeywords });
  const suspect = new Set(a.suspectOrderIds);
  const scaled = new Set(r.scaledOrderIds);
  const { groups } = arrangeOrders(shown, { mixedMode: MIXED_MODE });
  const placedById = new Map(r.placed.map((p) => [p.order.orderId, p]));
  const alias = (name: string) => state.aliases[aliasKey(name)] || name;

  $('orders').innerHTML = groups.map((g) => `
    <div>
      <div class="group-title">${esc(g.key === MIXED_KEY ? 'Đơn hỗn hợp' : alias(g.name))}
        <span>${g.key === MIXED_KEY ? '' : `${g.variants.length} phân loại · `}${g.orders.length} đơn</span></div>
      ${g.orders.map((p) => {
        const o = p.order;
        const on = !state.excluded.has(o.orderId);
        const placed = placedById.get(o.orderId);
        const gifts = giftRows(o).length;
        return `
        <div class="order ${on ? '' : 'off'}">
          <input type="checkbox" data-id="${o.orderId}" ${on ? 'checked' : ''} aria-label="In đơn ${o.orderId}" />
          <div class="order-main">
            <div class="order-name" title="${esc(o.recipientName)}">${esc(o.recipientName || '(không rõ tên)')}</div>
            ${p.variant ? `<div class="order-variant">${esc(p.variant)}</div>` : ''}
            <div class="order-meta">
              <span class="tag tag-pf tag-${o.platform}">${esc(PLATFORM_LABEL[o.platform])}</span>
              ${suspect.has(o.orderId) ? '<span class="tag tag-red" title="Đơn này có thể thiếu sản phẩm trên nhãn">thiếu SP?</span>' : ''}
              ${scaled.has(o.orderId) ? '<span class="tag tag-red" title="Đã thu nhỏ cho vừa khổ giấy">thu nhỏ</span>' : ''}
              ${p.qty > 1 ? `<span class="tag tag-qty">x${p.qty}</span>` : ''}
              ${gifts ? `<span class="tag tag-gift">−${gifts} dòng</span>` : ''}
              ${placed?.sameCustomer ? `<span class="tag tag-same">cùng khách ${placed.sameCustomer.index}/${placed.sameCustomer.count}</span>` : ''}
              …${esc(o.orderId.slice(-6))}${placed ? ` · ${placed.indexInGroup}/${placed.groupSize}` : ''}
            </div>
          </div>
          <button class="btn btn-sm" type="button" data-compare="${o.orderId}">Trước/Sau</button>
        </div>`;
      }).join('')}
    </div>`).join('');

  $('orders').querySelectorAll<HTMLInputElement>('input[data-id]').forEach((el) => {
    el.addEventListener('change', () => {
      if (el.checked) state.excluded.delete(el.dataset.id!); else state.excluded.add(el.dataset.id!);
      el.closest('.order')!.classList.toggle('off', !el.checked);
      scheduleRebuild(250);
    });
  });
  $('orders').querySelectorAll<HTMLButtonElement>('button[data-compare]').forEach((el) => {
    el.addEventListener('click', () => openCompare(el.dataset.compare!));
  });
  $('orders').querySelectorAll<HTMLElement>('.order-main').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.parentElement!.querySelector<HTMLInputElement>('input[data-id]')!.dataset.id!;
      const pages = state.result?.pageMap[id];
      if (pages && state.url) pdfFrame.src = `${state.url}#page=${pages[0] + 1}&view=Fit`;
    });
  });
}

async function openCompare(orderId: string) {
  const a = state.analysis!;
  const o = a.orders.find((x) => x.orderId === orderId) as Order;
  const dlg = $<HTMLDialogElement>('compare');
  $('compare-title').textContent = `${o.recipientName} · Order …${orderId.slice(-6)}`;
  dlg.showModal();
  const before = $('compare-before');
  const after = $('compare-after');
  before.textContent = after.textContent = 'Đang vẽ…';
  // dòng bị xóa (theo luật hiện tại) → tô đỏ trên nhãn gốc
  const cur = applyExclusions([o], { removeGifts: state.opts.removeGifts, extraExclusions: state.extraExclusions, giftKeywords: state.giftKeywords })[0];
  const marks = new Map<number, MarkRect[]>();
  for (const row of cur.rows) {
    if (!row.isGift) continue;
    const pg = o.pages[row.pageRef];
    const list = marks.get(pg.pageIndex) ?? [];
    list.push({ x0: row.x0 ?? 4, x1: row.x1 ?? pg.width - 4, y0: row.band.bottom, y1: row.band.top });
    marks.set(pg.pageIndex, list);
  }
  await renderPagesInto(a.files[o.pages[0].fileIndex].bytes, o.pages.map((p) => p.pageIndex), before, 480, marks);
  const pages = state.result?.pageMap[orderId];
  if (pages && state.result) await renderPagesInto(state.result.pdf, pages, after);
  else after.textContent = 'Đơn này đang bị bỏ chọn — sẽ không in.';
}

/* ---------------- nút ---------------- */

function download(bytes: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

function doPrint() {
  if (state.url && state.result?.stats.orders) printPdf(state.url, printFrame);
}

function reset() {
  if (state.url) URL.revokeObjectURL(state.url);
  Object.assign(state, { queue: [], files: [], analysis: null, result: null, url: null, excluded: new Set() });
  pdfFrame.removeAttribute('src');
  printFrame.removeAttribute('src');
  fileInput.value = '';
  dropError(null);
  renderQueue();
  show('drop');
}

$('btn-print').addEventListener('click', doPrint);
$('btn-download').addEventListener('click', () => state.result && download(state.result.pdf as BlobPart, `nhan-da-lam-sach-${stamp()}.pdf`, 'application/pdf'));
$('btn-csv').addEventListener('click', () => state.result && download('﻿' + state.result.csv, `doi-soat-${stamp()}.csv`, 'text/csv;charset=utf-8'));
$('btn-add').addEventListener('click', () => { renderQueue(); show('drop'); fileInput.click(); });
$('btn-start').addEventListener('click', start);
$('btn-back').addEventListener('click', () => { if (state.result) show('result'); });
$('btn-reset').addEventListener('click', reset);
fileInput.addEventListener('change', () => { if (fileInput.files?.length) addFiles(fileInput.files); fileInput.value = ''; });
dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });

/* kéo thả: vùng lớn ở giữa + cả cửa sổ (để thêm file khi đang xem kết quả) */
let dragDepth = 0;
const overlay = $('drag-overlay');
const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  if (views.drop.hidden) overlay.hidden = false; else dropzone.classList.add('over');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) { overlay.hidden = true; dropzone.classList.remove('over'); }
});
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  overlay.hidden = true;
  dropzone.classList.remove('over');
  if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files);
});

// nạp sẵn font để lần xử lý đầu nhanh hơn
loadFonts();
show('drop');

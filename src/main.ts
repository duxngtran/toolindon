import './style.css';
import boldUrl from './assets/BeVietnamPro_700Bold.ttf?url';
import regularUrl from './assets/BeVietnamPro_400Regular.ttf?url';
import { arrangeOrders, MIXED_KEY } from './core/arrange.ts';
import { aliasKey, type Fonts } from './core/compose.ts';
import { analyzeFiles, buildOutput, statsLine, type Analysis, type BuildResult, type SourceFile } from './core/pipeline.ts';
import { giftRows, productRows, type Order } from './core/types.ts';
import { browserPdfjs, renderPagesInto } from './ui/pdfjs.ts';
import { printPdf } from './ui/print.ts';
import { loadAliases, loadExtraExclusions, loadOptions, saveAliases, saveExtraExclusions, saveOptions, type UiOptions } from './ui/storage.ts';
import { applyExclusions, countExclusionMatches, matchesExtra } from './core/exclusions.ts';

/** Đã chốt (11/12/2026): đơn nhiều SP khác nhau gom vào nhóm "Đơn hỗn hợp" ở cuối. */
const MIXED_MODE = 'separate' as const;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const views = { drop: $('view-drop'), busy: $('view-busy'), result: $('view-result') };
const fileInput = $<HTMLInputElement>('file-input');
const dropzone = $('dropzone');
const pdfFrame = $<HTMLIFrameElement>('pdf-frame');
const printFrame = $<HTMLIFrameElement>('print-frame');

const state = {
  files: [] as SourceFile[],
  analysis: null as Analysis | null,
  result: null as BuildResult | null,
  url: null as string | null,
  excluded: new Set<string>(),
  opts: loadOptions() as UiOptions,
  aliases: loadAliases(),
  extraExclusions: loadExtraExclusions(),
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

/* ---------------- nhận file ---------------- */

async function readPdfs(list: FileList | File[]): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const f of Array.from(list)) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const head = new TextDecoder().decode(bytes.subarray(0, 1024));
    if (!head.includes('%PDF')) continue;
    out.push({ name: f.name, bytes });
  }
  return out;
}

async function addFiles(list: FileList | File[]) {
  const incoming = await readPdfs(list);
  if (!incoming.length) {
    dropError('Không có file PDF nào hợp lệ. Hãy chọn file nhãn PDF tải từ TikTok Seller Center.');
    return;
  }
  dropError(null);
  const hadResult = !!state.result;
  state.files.push(...incoming);
  setBusy(`Đang đọc ${state.files.length} file…`);
  try {
    state.analysis = await analyzeFiles(state.files, browserPdfjs, (m) => setBusy(m));
    if (!state.analysis.orders.length) {
      state.files = [];
      state.analysis = null;
      show('drop');
      dropError('Không tìm thấy nhãn TikTok nào trong file. File có đúng là "Shipping label + Packing slip" không?');
      return;
    }
    setBusy('Đang sắp xếp và dựng file in…');
    await rebuild();
    show('result');
    renderSidebar();
    if (state.opts.autoPrint && !hadResult) doPrint();
  } catch (err) {
    console.error(err);
    state.files.splice(state.files.length - incoming.length);
    show(state.result ? 'result' : 'drop');
    dropError(`Lỗi khi đọc file: ${(err as Error).message}`);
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
        extraExclusions: state.extraExclusions,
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
    <div class="stats-sub">${a.files.length} file · ${r.groups.length} nhóm${r.stats.summaryPages ? ` · ${r.stats.summaryPages} trang tổng kết` : ''}${r.stats.separatorPages ? ` · ${r.stats.separatorPages} trang ngăn cách` : ''}</div>`;
  $('order-count').textContent = `${r.stats.orders}/${a.orders.length}`;

  const warns: string[] = [];
  if (a.duplicateOrderIds.length) warns.push(`<b>${a.duplicateOrderIds.length} đơn bị trùng</b> (cùng Order ID ở nhiều file) — chỉ giữ 1 bản.`);
  if (a.fallbackOrderIds.length) warns.push(`<b>${a.fallbackOrderIds.length} đơn</b> có bố cục lạ nên giữ nguyên trang gốc (vẫn đã xóa dòng quà): …${a.fallbackOrderIds.map((x) => esc(x.slice(-6))).join(', …')}`);
  const empty = r.placed.filter((p) => !productRows(p.order).length);
  if (empty.length) warns.push(`<b>${empty.length} đơn không còn sản phẩm nào</b> sau khi loại trừ — kiểm tra lại mục "Loại trừ sản phẩm": ${empty.map((p) => esc(p.order.recipientName)).join(', ')}.`);
  const same = r.placed.filter((p) => p.sameCustomer?.index === 1);
  if (same.length) warns.push(`<b>${same.length} khách đặt nhiều đơn</b> — nhãn có ghi "CÙNG KHÁCH", nên gói chung: ${same.map((p) => esc(p.order.recipientName)).join(', ')}.`);
  $('warnings').innerHTML = warns.map((w) => `<div class="warn">${w}</div>`).join('');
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

function renderExclusions() {
  removeGiftsBox.checked = state.opts.removeGifts;
  const orders = state.analysis?.orders ?? [];
  $('extra-list').innerHTML = state.extraExclusions.map((t, i) => {
    const n = countExclusionMatches(orders, t);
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
  const n = countExclusionMatches(state.analysis?.orders ?? [], t);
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
    ${box('autoPrint', 'Tự mở hộp thoại in khi xử lý xong', 'Áp dụng cho lần thả file tiếp theo')}`;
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
  const shown = applyExclusions(a.orders, { removeGifts: state.opts.removeGifts, extraExclusions: state.extraExclusions });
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
  await renderPagesInto(a.files[o.pages[0].fileIndex].bytes, o.pages.map((p) => p.pageIndex), before);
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
  Object.assign(state, { files: [], analysis: null, result: null, url: null, excluded: new Set() });
  pdfFrame.removeAttribute('src');
  printFrame.removeAttribute('src');
  fileInput.value = '';
  dropError(null);
  show('drop');
}

$('btn-print').addEventListener('click', doPrint);
$('btn-download').addEventListener('click', () => state.result && download(state.result.pdf as BlobPart, `nhan-da-lam-sach-${stamp()}.pdf`, 'application/pdf'));
$('btn-csv').addEventListener('click', () => state.result && download('﻿' + state.result.csv, `doi-soat-${stamp()}.csv`, 'text/csv;charset=utf-8'));
$('btn-add').addEventListener('click', () => fileInput.click());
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

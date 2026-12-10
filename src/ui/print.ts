/**
 * In PDF: Chrome/Edge → nạp vào iframe ẩn rồi gọi print() (mở thẳng hộp
 * thoại in). Safari không in được PDF trong iframe → mở tab mới.
 */
export function isSafari(ua = navigator.userAgent) {
  return /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg\//.test(ua);
}

export type PrintMode = 'iframe' | 'tab';

export function printPdf(url: string, frame: HTMLIFrameElement): PrintMode {
  const mode: PrintMode = isSafari() ? 'tab' : 'iframe';
  // cho test E2E (và tiện gỡ lỗi) biết lệnh in đã được gọi
  window.dispatchEvent(new CustomEvent('tlc:print', { detail: { mode, url } }));
  if (mode === 'tab') {
    window.open(url, '_blank', 'noopener');
    return mode;
  }
  const go = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  };
  if (frame.dataset.url === url && frame.dataset.loaded === '1') {
    go();
  } else {
    frame.dataset.loaded = '0';
    frame.onload = () => {
      frame.dataset.loaded = '1';
      // đợi trình xem PDF dựng xong trước khi gọi in
      setTimeout(go, 300);
    };
    frame.dataset.url = url;
    frame.src = url;
  }
  return mode;
}

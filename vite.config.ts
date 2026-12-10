import { defineConfig } from 'vite';

export default defineConfig({
  // pdf-lib + fontkit + pdfjs khá nặng; công cụ dùng nội bộ nên chấp nhận bundle lớn
  build: { chunkSizeWarningLimit: 2500 },
});

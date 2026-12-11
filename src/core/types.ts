/** Một mẩu chữ đọc từ pdfjs (toạ độ trang PDF, gốc dưới-trái). */
export interface TextItem {
  str: string;
  x: number;
  y: number; // baseline
  w: number;
  fs: number; // cỡ chữ hiệu dụng
  rotated?: boolean;
}

/** Đường kẻ ngang đã gộp (từ các lệnh fill/stroke mảnh). */
export interface HLine {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
}

/** Sàn / đơn vị vận chuyển của nhãn */
export type Platform = 'tiktok' | 'spx' | 'vnpost' | 'ghn' | 'shopee' | 'viettel';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

export interface PageLayout {
  fileIndex: number;
  pageIndex: number;
  width: number;
  height: number;
  items: TextItem[];
  hLines: HLine[];
  /** Khung bao mọi nét vẽ/ảnh trên trang (bỏ nền trắng phủ cả trang) */
  contentBox?: Rect;
}

/** Dải ngang trên trang: top > bottom. */
export interface Band {
  top: number;
  bottom: number;
}

export interface OrderRow {
  name: string;
  variant: string;
  sellerSku: string;
  qty: number;
  /** true = bị loại khỏi nhãn (quà đã bỏ hoặc luật loại trừ thêm) */
  isGift: boolean;
  /** Tên khớp từ khóa quà (kể cả khi người dùng chọn giữ quà) — không tính vào nhặt hàng */
  giftLike?: boolean;
  /** index trong Order.pages */
  pageRef: number;
  band: Band;
  /** Phạm vi ngang được xoá khi bỏ dòng này (mặc định: cả bề ngang trang) */
  x0?: number;
  x1?: number;
}

export interface OrderPageInfo {
  fileIndex: number;
  pageIndex: number;
  width: number;
  height: number;
  hasShipping: boolean;
  /** Dải từ đỉnh trang đến hết đường kẻ dưới header bảng */
  topBand?: Band;
  /** Dải chỉ gồm "In transit by" + header bảng (dùng cho trang nối tiếp) */
  tableHeaderBand?: Band;
  qtyTotalBand?: Band;
  /** Vị trí chữ "Qty Total:" và con số đi kèm (nếu tách được) */
  qtyTotalLabel?: { x: number; y: number; w: number; fs: number };
  qtyTotalNumber?: { x: number; y: number; w: number; fs: number };
  footerBand?: Band;
  /** Vị trí dòng "In transit by" để đặt dải nhóm */
  inTransit?: { x: number; y: number; w: number; fs: number };
  tableX0: number;
  tableX1: number;
}

/**
 * Bố cục nhãn không phải TikTok (Shopee-family, Viettel): giữ nguyên cả nhãn,
 * chỉ xoá dòng quà tại chỗ, vẽ lại tổng SL / số thứ tự, rồi cắt đúng vùng nhãn.
 */
export interface GenericLayout {
  /** Vùng nhãn trên trang nguồn (toạ độ PDF) */
  labelBox: Rect;
  /** Dòng "Nội dung hàng (Tổng SL sản phẩm: N)" của Shopee — vẽ lại khi N đổi */
  totalLine?: { x: number; y: number; fs: number; x1: number; band: Band; template: string };
  /** Số thứ tự in sẵn (Viettel) — che đi và in số mới theo thứ tự sau khi sắp xếp */
  seqNo?: { x: number; y: number; w: number; fs: number; band: Band; x0: number; x1: number };
  /** Vùng trống để đặt dải nhóm: từ dưới dòng SP cuối cùng còn giữ đến `floor` */
  bandSlot: { x0: number; x1: number; floor: number; top: number };
}

export interface Order {
  platform: Platform;
  orderId: string;
  trackingNo: string;
  recipientName: string;
  phone: string;
  address: string;
  sortCode: string;
  weight: string;
  orderTime: string;
  cod: boolean;
  rows: OrderRow[];
  /** Qty Total in trên nhãn gốc (đã tính cả quà) */
  printedQtyTotal: number | null;
  pages: OrderPageInfo[];
  /** Có đủ thông tin bố cục để dựng lại nhãn gọn 1 trang */
  composable: boolean;
  /** Chỉ có ở nhãn không phải TikTok */
  generic?: GenericLayout;
}

export const productRows = (o: Order) => o.rows.filter((r) => !r.isGift);
export const giftRows = (o: Order) => o.rows.filter((r) => r.isGift);
export const productQty = (o: Order) => productRows(o).reduce((s, r) => s + r.qty, 0);

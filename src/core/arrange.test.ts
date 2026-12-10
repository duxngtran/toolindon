import { describe, expect, it } from 'vitest';
import { arrangeOrders, customerKey } from './arrange.ts';
import { parseOrders } from './parser.ts';
import { CAGE, GIFT_CARD, fakeFile, type FakeOrder, type FakeRow } from './testkit.ts';

const BIRD: FakeRow = { name: ['Lồng Chim Chào Mào Inox'], variant: ['Size Lớn'], qty: 1 };
const id = (n: number) => '5870000000000000' + String(n).padStart(2, '0');

function build(list: FakeOrder[]) {
  return parseOrders(fakeFile(list));
}

describe('arrangeOrders', () => {
  const VA = ['Vuông', 'Đấu'];
  const VB = ['Vuông', 'Cao'];
  const orders = build([
    { orderId: id(1), rows: [GIFT_CARD, CAGE(VA, 3)] },
    { orderId: id(2), rows: [{ ...BIRD, qty: 2 }] },
    { orderId: id(3), rows: [CAGE(VB, 1), GIFT_CARD] },
    { orderId: id(4), rows: [CAGE(VA, 1)] },
    { orderId: id(5), rows: [CAGE(VA, 2), BIRD] }, // hỗn hợp
    { orderId: id(6), rows: [CAGE(VA, 1), GIFT_CARD] },
    { orderId: id(7), rows: [BIRD] },
  ]);

  it('nhóm theo TÊN SP: các phân loại khác nhau của cùng SP nằm chung 1 nhóm', () => {
    const { groups, placed } = arrangeOrders(orders, { mixedMode: 'separate' });
    expect(groups.map((g) => `${g.isMixed ? 'MIX' : g.name.slice(0, 8)}|${g.orders.length}`)).toEqual([
      '[Tự Ráp]|4', // Vuông Cao + Vuông Đấu chung 1 nhóm
      'Lồng Chi|2',
      'MIX|1', // nhóm Đơn hỗn hợp ở cuối
    ]);
    const cage = groups[0];
    // trong nhóm: cùng phân loại đứng liền nhau, rồi SL tăng dần, ổn định khi bằng nhau
    expect(cage.orders.map((p) => `${p.variant}:${p.qty}`)).toEqual([
      'Vuông Cao:1', 'Vuông Đấu:1', 'Vuông Đấu:1', 'Vuông Đấu:3',
    ]);
    expect(cage.orders.map((p) => p.order.orderId)).toEqual([id(3), id(4), id(6), id(1)]);
    expect(cage.orders.map((p) => `${p.indexInGroup}/${p.groupSize}`)).toEqual(['1/4', '2/4', '3/4', '4/4']);
    expect(cage.variants).toEqual([
      { variant: 'Vuông Cao', orders: 1, qty: 1 },
      { variant: 'Vuông Đấu', orders: 3, qty: 5 },
    ]);
    expect(placed.map((p) => p.order.orderId)).toEqual([id(3), id(4), id(6), id(1), id(7), id(2), id(5)]);
  });

  it('đơn mua nhiều phân loại của CÙNG 1 SP không phải đơn hỗn hợp', () => {
    const list = build([
      { orderId: id(1), rows: [CAGE(VA, 1)] },
      { orderId: id(2), rows: [CAGE(VA, 1), CAGE(VB, 1), GIFT_CARD] },
    ]);
    const { groups } = arrangeOrders(list, { mixedMode: 'separate' });
    expect(groups).toHaveLength(1);
    const two = groups[0].orders.find((p) => p.order.orderId === id(2))!;
    expect(two.isMixed).toBe(false);
    expect(two.qty).toBe(2);
    expect(two.variant).toBe('Vuông Cao + Vuông Đấu');
  });

  it('chế độ "SP chính": đơn hỗn hợp vào nhóm SP có SL lớn nhất, ghi + SP khác', () => {
    const { groups } = arrangeOrders(orders, { mixedMode: 'primary' });
    expect(groups.some((g) => g.isMixed)).toBe(false);
    const cage = groups[0];
    const mixed = cage.orders.find((p) => p.order.orderId === id(5))!;
    expect(mixed.isMixed).toBe(true);
    expect(mixed.qty).toBe(3);
    // xếp theo SL của SP chính, đơn hỗn hợp đứng sau đơn thuần cùng SL
    expect(cage.orders.map((p) => p.order.orderId)).toEqual([id(3), id(4), id(6), id(5), id(1)]);
  });

  it('đánh dấu đơn trùng khách/địa chỉ', () => {
    const list = build([
      { orderId: id(1), recipient: 'Nguyễn Văn A', rows: [CAGE(VA, 1)] },
      { orderId: id(2), recipient: 'Trần B', rows: [CAGE(VA, 1)] },
      { orderId: id(3), recipient: 'Nguyễn  Văn A', rows: [BIRD] },
    ]);
    const { placed } = arrangeOrders(list, { mixedMode: 'separate' });
    const a = placed.filter((p) => p.sameCustomer);
    expect(a.map((p) => p.order.orderId).sort()).toEqual([id(1), id(3)]);
    expect(a.map((p) => `${p.sameCustomer!.index}/${p.sameCustomer!.count}`).sort()).toEqual(['1/2', '2/2']);
    expect(placed.find((p) => p.order.orderId === id(2))!.sameCustomer).toBeUndefined();
  });

  it('customerKey bỏ qua khác biệt hoa/thường, dấu cách', () => {
    const [o1, o2] = build([
      { orderId: id(1), recipient: 'Lê C', address: ['Số 1 Ngõ 2,', 'Hà Nội'], rows: [BIRD] },
      { orderId: id(2), recipient: 'lê  c', address: ['Số 1 ngõ 2,', 'Hà  Nội'], rows: [BIRD] },
    ]);
    expect(customerKey(o1)).toBe(customerKey(o2));
  });
});

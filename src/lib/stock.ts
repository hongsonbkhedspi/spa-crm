import "server-only";
import type { Prisma, StockMoveKind } from "@prisma/client";
import { strToDate } from "./dates";

type Tx = Prisma.TransactionClient;

export const MOVE_LABEL: Record<StockMoveKind, string> = {
  opening: "Tồn đầu kỳ",
  receipt: "Nhập hàng",
  sale: "Bán",
  sale_return: "Hoàn kho",
  adjust: "Điều chỉnh",
};

type Move = {
  productId: number;
  kind: StockMoveKind;
  /** Signed change in units (0 only for an opening count of nothing). */
  quantity: number;
  /** Calendar date of the movement (YYYY-MM-DD). */
  date: string;
  /**
   * Incoming goods with a price (receipt, opening, sale_return): folded into the weighted-average
   * cost. Ignored for outgoing moves, which record the average cost at that moment instead.
   */
  unitCost?: number | null;
  note?: string | null;
  receiptId?: number;
  productSaleId?: number;
  userId: number;
};

/**
 * Changes products.stock and writes the matching ledger row, inside the caller's transaction.
 * The UPDATE is a single statement, so concurrent sales can't lose a decrement. Stock may go
 * below 0 (sold before the receipt was entered).
 */
export async function moveStock(tx: Tx, m: Move) {
  if (!Number.isInteger(m.quantity) || (m.quantity === 0 && m.kind !== "opening")) throw new Error("moveStock: bad quantity");
  const cost = m.quantity > 0 && m.unitCost != null && m.unitCost >= 0 ? Math.round(m.unitCost) : null;
  // Old values on the right-hand side: avg = (old stock × old avg + qty × cost) / (old stock + qty).
  // With nothing (or less than nothing) in stock the new price simply becomes the average.
  const rows =
    cost === null
      ? await tx.$queryRaw<{ stock: number; avg_cost: number }[]>`
          UPDATE products SET stock = stock + ${m.quantity} WHERE id = ${m.productId}
          RETURNING stock, avg_cost`
      : await tx.$queryRaw<{ stock: number; avg_cost: number }[]>`
          UPDATE products SET
            avg_cost = CASE WHEN stock <= 0 THEN ${cost}::int
                            ELSE ROUND((stock::numeric * avg_cost + ${m.quantity}::numeric * ${cost}) / (stock + ${m.quantity}))::int END,
            stock = stock + ${m.quantity}
          WHERE id = ${m.productId}
          RETURNING stock, avg_cost`;
  const row = rows[0];
  if (!row) throw new Error(`moveStock: product ${m.productId} not found`);
  await tx.stockMovement.create({
    data: {
      productId: m.productId,
      kind: m.kind,
      quantity: m.quantity,
      stockAfter: row.stock,
      unitCost: cost ?? (m.quantity < 0 ? row.avg_cost : null),
      moveDate: strToDate(m.date),
      note: m.note?.trim() || null,
      receiptId: m.receiptId,
      productSaleId: m.productSaleId,
      createdBy: m.userId,
    },
  });
  return row.stock;
}

/** Ledger entry for a sale just created; called next to every productSale.create. */
export function sellStock(
  tx: Tx,
  sale: { id: number; productId: number; quantity: number; date: string; customerName: string },
  userId: number,
) {
  return moveStock(tx, {
    productId: sale.productId,
    kind: "sale",
    quantity: -sale.quantity,
    date: sale.date,
    note: sale.customerName,
    productSaleId: sale.id,
    userId,
  });
}

/**
 * Puts back the goods of sales about to be deleted, at the cost they left at. Sales recorded
 * before stock tracking have no ledger row and are skipped (their stock was never taken out).
 */
export async function returnSalesStock(tx: Tx, saleIds: number[], date: string, note: string, userId: number) {
  if (!saleIds.length) return 0;
  const outs = await tx.stockMovement.findMany({ where: { productSaleId: { in: saleIds }, kind: "sale" } });
  for (const o of outs) {
    await moveStock(tx, {
      productId: o.productId,
      kind: "sale_return",
      quantity: -o.quantity,
      date,
      unitCost: o.unitCost || null,
      note,
      userId,
    });
  }
  return outs.length;
}

/** "Cần nhập thêm": an alert level is set and stock has reached it. */
export function isLowStock(p: { stock: number; minStock: number }) {
  return p.minStock > 0 && p.stock <= p.minStock;
}

/** Same rule as isLowStock, for counting in SQL. */
export async function countLowStock(db: { $queryRaw: Tx["$queryRaw"] }) {
  const r = await db.$queryRaw<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM products WHERE active AND min_stock > 0 AND stock <= min_stock`;
  return r[0]?.n ?? 0;
}

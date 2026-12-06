"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { run, UserError, type ActionResult } from "@/lib/action";
import { isDateStr, strToDate, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { moveStock } from "@/lib/stock";

const ReceiptInput = z.object({
  receiptDate: z.string().refine(isDateStr),
  supplier: z.string().max(200).optional(),
  note: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int(),
        quantity: z.number().int().min(1).max(99999),
        /** Line total; the unit cost is derived from it so hand-rounded totals stay exact. */
        lineTotal: z.number().int().min(0).max(2_000_000_000),
      }),
    )
    .max(200),
});
export type ReceiptInput = z.input<typeof ReceiptInput>;

/** Owner only: a delivery of goods. Stock goes up and each product's average cost is recomputed. */
export async function createReceipt(raw: ReceiptInput): Promise<ActionResult<{ id: number }>> {
  return run(async () => {
    const user = await requireOwner();
    const parsed = ReceiptInput.safeParse(raw);
    if (!parsed.success) throw new UserError("Dữ liệu không hợp lệ, hãy kiểm tra lại");
    const input = parsed.data;
    if (!input.items.length) throw new UserError("Chọn ít nhất một mỹ phẩm");
    if (input.receiptDate > todayStr()) throw new UserError("Ngày nhập không được sau hôm nay");
    if (new Set(input.items.map((i) => i.productId)).size !== input.items.length) {
      throw new UserError("Mỗi mỹ phẩm chỉ nên có 1 dòng trong phiếu");
    }
    const products = await db.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) } }, select: { id: true } });
    if (products.length !== input.items.length) throw new UserError("Không tìm thấy mỹ phẩm");

    const total = input.items.reduce((s, i) => s + i.lineTotal, 0);
    const id = await db.$transaction(async (tx) => {
      const r = await tx.stockReceipt.create({
        data: {
          receiptDate: strToDate(input.receiptDate),
          supplier: input.supplier?.normalize("NFC").trim() || null,
          note: input.note?.normalize("NFC").trim() || null,
          total,
          createdBy: user.id,
          items: {
            create: input.items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              unitCost: Math.round(i.lineTotal / i.quantity),
              lineTotal: i.lineTotal,
            })),
          },
        },
      });
      for (const i of input.items) {
        await moveStock(tx, {
          productId: i.productId,
          kind: "receipt",
          quantity: i.quantity,
          date: input.receiptDate,
          unitCost: i.lineTotal / i.quantity,
          note: input.supplier?.trim() || null,
          receiptId: r.id,
          userId: user.id,
        });
      }
      return r.id;
    });
    revalidatePath("/", "layout");
    return { ok: true, data: { id }, message: `Đã nhập ${input.items.length} mặt hàng · ${fmtMoney(total)}` };
  });
}

const CountInput = z.object({
  rows: z
    .array(
      z.object({
        productId: z.number().int(),
        /** Units actually on the shelf. */
        actual: z.number().int().min(0).max(99999),
        /** Purchase price, used only for a product's first count (tồn đầu kỳ). */
        unitCost: z.number().int().min(0).nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
  reason: z.string().max(300).optional(),
});
export type CountInput = z.input<typeof CountInput>;

/**
 * Owner only: set stock to what was counted. A product's first count is its opening balance
 * (tồn đầu kỳ, may carry a purchase price); later ones are adjustments and need a reason.
 */
export async function countStock(raw: CountInput): Promise<ActionResult<{ changed: number }>> {
  return run(async () => {
    const user = await requireOwner();
    const parsed = CountInput.safeParse(raw);
    if (!parsed.success) throw new UserError("Số lượng không hợp lệ");
    const { rows } = parsed.data;
    const reason = parsed.data.reason?.normalize("NFC").trim() ?? "";
    if (new Set(rows.map((r) => r.productId)).size !== rows.length) throw new UserError("Dữ liệu bị trùng");
    const today = todayStr();

    const changed = await db.$transaction(async (tx) => {
      let n = 0;
      const tracked = new Set(
        (
          await tx.stockMovement.groupBy({ by: ["productId"], where: { productId: { in: rows.map((r) => r.productId) } } })
        ).map((g) => g.productId),
      );
      for (const r of rows) {
        // Lock the row so a sale in between can't make the difference wrong.
        const cur = await tx.$queryRaw<{ stock: number }[]>`SELECT stock FROM products WHERE id = ${r.productId} FOR UPDATE`;
        if (!cur[0]) throw new UserError("Không tìm thấy mỹ phẩm");
        const delta = r.actual - cur[0].stock;
        const opening = !tracked.has(r.productId);
        // An opening count of 0 is still recorded, so the product counts as tracked from now on.
        if (delta === 0 && !opening) continue;
        if (!opening && !reason) throw new UserError("Nhập lý do điều chỉnh");
        await moveStock(tx, {
          productId: r.productId,
          kind: opening ? "opening" : "adjust",
          quantity: delta,
          date: today,
          unitCost: opening ? r.unitCost || null : null,
          note: opening ? reason || null : reason,
          userId: user.id,
        });
        n++;
      }
      return n;
    });
    revalidatePath("/", "layout");
    return { ok: true, data: { changed }, message: changed ? `Đã cập nhật tồn ${changed} mặt hàng` : "Không có thay đổi" };
  });
}

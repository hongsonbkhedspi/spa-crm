"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner, requireUser } from "@/lib/auth";
import { run, UserError, type ActionResult } from "@/lib/action";
import { refundSession } from "@/lib/packages";
import { returnSalesStock } from "@/lib/stock";
import { fmtDate, fmtInstantDate, instantToTimeStr, todayStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";

export type VisitPayments = {
  total: number;
  debt: number;
  payments: { id: number; amount: number; date: string; time: string; by: string | null }[];
};

/** Payment history of one visit, for the "Trả nợ" popup. */
export async function getVisitPayments(visitId: number): Promise<VisitPayments | null> {
  await requireUser();
  const v = await db.visit.findUnique({
    where: { id: visitId },
    include: {
      items: { select: { price: true } },
      productSales: { select: { price: true } },
      packagesSold: { select: { paidAmount: true } },
      payments: { include: { creator: { select: { fullName: true } } }, orderBy: { paidAt: "asc" } },
    },
  });
  if (!v) return null;
  return {
    total:
      v.items.reduce((s, i) => s + i.price, 0) +
      v.productSales.reduce((s, p) => s + p.price, 0) +
      v.packagesSold.reduce((s, p) => s + p.paidAmount, 0),
    debt: v.debt,
    payments: v.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      date: fmtInstantDate(p.paidAt),
      time: instantToTimeStr(p.paidAt),
      by: p.creator?.fullName ?? null,
    })),
  };
}

/** Record money the customer pays towards a visit's debt (staff may do this at the counter). */
export async function addVisitPayment(visitId: number, amount: number): Promise<ActionResult> {
  return run(async () => {
    const user = await requireUser();
    if (!Number.isInteger(amount) || amount <= 0) throw new UserError("Nhập số tiền khách trả");
    const left = await db.$transaction(async (tx) => {
      // Conditional decrement: two people paying at once can never push the debt below 0.
      const r = await tx.visit.updateMany({ where: { id: visitId, debt: { gte: amount } }, data: { debt: { decrement: amount } } });
      if (r.count === 0) {
        const v = await tx.visit.findUnique({ where: { id: visitId }, select: { debt: true } });
        if (!v) throw new UserError("Lượt ghi nhận không còn tồn tại");
        throw new UserError(v.debt > 0 ? `Số tiền lớn hơn số nợ còn lại (${fmtMoney(v.debt)})` : "Lượt này đã trả đủ");
      }
      await tx.visitPayment.create({ data: { visitId, amount, createdBy: user.id } });
      return (await tx.visit.findUniqueOrThrow({ where: { id: visitId }, select: { debt: true } })).debt;
    });
    revalidatePath("/", "layout");
    return { ok: true, message: left > 0 ? `Đã thu ${fmtMoney(amount)} · còn nợ ${fmtMoney(left)}` : `Đã thu ${fmtMoney(amount)} · đã trả đủ` };
  });
}

/** Owner only: delete a visit, give package sessions back, drop its product sales. */
export async function deleteVisit(id: number): Promise<ActionResult> {
  return run(async () => {
    const user = await requireOwner();
    let refunded = 0;
    await db.$transaction(async (tx) => {
      const v = await tx.visit.findUnique({
        where: { id },
        include: { items: true, productSales: { select: { id: true } }, customer: { select: { name: true } } },
      });
      if (!v) throw new UserError("Lượt ghi nhận không còn tồn tại");
      for (const it of v.items) {
        if (it.customerPackageItemId) {
          await refundSession(tx, it.customerPackageItemId);
          refunded++;
        }
      }
      await returnSalesStock(
        tx,
        v.productSales.map((s) => s.id),
        todayStr(),
        `Xoá lượt ${fmtDate(v.visitDate)} · ${v.customer.name}`,
        user.id,
      );
      await tx.productSale.deleteMany({ where: { visitId: id } });
      await tx.visit.delete({ where: { id } });
    });
    revalidatePath("/", "layout");
    return { ok: true, message: refunded ? `Đã xoá · hoàn ${refunded} buổi vào gói` : "Đã xoá lượt ghi nhận" };
  });
}

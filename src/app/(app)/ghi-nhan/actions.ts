"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { run, UserError, type ActionResult } from "@/lib/action";
import { dateToStr, isDateStr, isTimeStr, strToDate, toInstant, todayStr } from "@/lib/dates";
import { deductSession, expireOverduePackages } from "@/lib/packages";
import { computeRunOut } from "@/lib/products";
import { sellStock } from "@/lib/stock";
import { fmtMoney } from "@/lib/format";

export type CustomerPackageCtx = {
  id: number;
  name: string;
  status: "active" | "expired";
  expiryDate: string | null;
  intervalDays: number | null;
  items: { id: number; serviceId: number; serviceName: string; used: number; total: number }[];
};

/** Packages with sessions left (active, or expired but still holding sessions). */
export async function getCustomerPackages(customerId: number): Promise<CustomerPackageCtx[]> {
  await requireUser();
  await expireOverduePackages();
  const rows = await db.customerPackage.findMany({
    where: { customerId, status: { in: ["active", "expired"] } },
    include: {
      package: { select: { name: true, intervalDays: true } },
      items: { include: { service: { select: { name: true } } }, orderBy: { id: "asc" } },
    },
    orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
  });
  return rows
    .filter((cp) => cp.items.some((i) => i.usedSessions < i.totalSessions))
    .map((cp) => ({
      id: cp.id,
      name: cp.package.name,
      status: cp.status === "expired" ? "expired" : "active",
      expiryDate: cp.expiryDate ? dateToStr(cp.expiryDate) : null,
      intervalDays: cp.package.intervalDays,
      items: cp.items.map((i) => ({
        id: i.id,
        serviceId: i.serviceId,
        serviceName: i.service.name,
        used: i.usedSessions,
        total: i.totalSessions,
      })),
    }));
}

const PkgRef = z.union([
  z.object({ kind: z.literal("existing"), itemId: z.number().int() }),
  /** `sale` = the `ref` of a package in `packageSales`. */
  z.object({ kind: z.literal("new"), sale: z.number().int(), serviceId: z.number().int() }),
]);

const VisitInput = z.object({
  customerId: z.number().int(),
  visitDate: z.string().refine(isDateStr),
  note: z.string().max(1000).optional(),
  appointmentId: z.number().int().nullable().optional(),
  allowExpired: z.boolean().default(false),
  lines: z.array(
    z.object({
      serviceId: z.number().int(),
      price: z.number().int().min(0),
      pkg: PkgRef.nullable(),
    }),
  ),
  products: z.array(
    z.object({
      productId: z.number().int(),
      quantity: z.number().int().min(1).max(99),
      price: z.number().int().min(0),
    }),
  ),
  /** Packages sold in this visit; `ref` is a client key that lines and `next` point at. */
  packageSales: z
    .array(
      z.object({
        ref: z.number().int(),
        packageId: z.number().int(),
        price: z.number().int().min(0),
        expiryDate: z.string().refine(isDateStr).nullable(),
        items: z.array(z.object({ serviceId: z.number().int(), sessions: z.number().int().min(1).max(500) })).min(1),
      }),
    )
    .max(20),
  /** Money received now; the rest of the total becomes the visit's debt. Omitted = paid in full. */
  received: z.number().int().min(0).optional(),
  next: z
    .object({
      date: z.string().refine(isDateStr),
      time: z.string().refine(isTimeStr),
      serviceId: z.number().int().nullable(),
      pkg: z
        .union([z.object({ kind: z.literal("existing"), id: z.number().int() }), z.object({ kind: z.literal("new"), sale: z.number().int() })])
        .nullable(),
      note: z.string().max(500).optional(),
    })
    .nullable(),
});

export type VisitInput = z.input<typeof VisitInput>;

export async function saveVisit(raw: VisitInput): Promise<ActionResult<{ visitId: number | null }>> {
  return run(async () => {
    const user = await requireUser();
    const parsed = VisitInput.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.path[0] === "packageSales" && issue.path[2] === "items") {
        throw new UserError("Gói này chưa có dịch vụ nào. Vào Danh mục › Gói để thêm dịch vụ");
      }
      console.error(parsed.error);
      throw new UserError("Dữ liệu không hợp lệ, hãy kiểm tra lại");
    }
    const input = parsed.data;
    if (!input.lines.length && !input.products.length && !input.packageSales.length) {
      throw new UserError("Chọn ít nhất một dịch vụ, mỹ phẩm hoặc gói");
    }
    if (new Set(input.packageSales.map((s) => s.ref)).size !== input.packageSales.length) {
      throw new UserError("Dữ liệu gói không hợp lệ, hãy thử lại");
    }
    const customer = await db.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new UserError("Không tìm thấy khách");

    // Same sum as the Nhật ký row total: services not paid by a package + products + packages sold.
    const total =
      input.lines.reduce((s, l) => s + (l.pkg ? 0 : l.price), 0) +
      input.products.reduce((s, p) => s + p.price, 0) +
      input.packageSales.reduce((s, p) => s + p.price, 0);
    const received = input.received ?? total;
    if (received > total) throw new UserError("Số tiền nhận lớn hơn tổng thu");

    const summary: string[] = [];

    const visitId = await db.$transaction(async (tx) => {
      // 1. Visit row (always — the log shows every counter interaction)
      const visit = await tx.visit.create({
        data: {
          customerId: customer.id,
          visitDate: strToDate(input.visitDate),
          note: input.note?.trim() || null,
          createdBy: user.id,
          debt: total - received,
          ...(received > 0 && { payments: { create: { amount: received, createdBy: user.id } } }),
        },
      });

      // 2. Packages sold in this visit, keyed by the client's ref
      const sold = new Map<number, { packageId: number; itemByService: Map<number, number> }>();
      for (const sale of input.packageSales) {
        const tpl = await tx.package.findUnique({ where: { id: sale.packageId } });
        if (!tpl) throw new UserError("Không tìm thấy gói");
        const cp = await tx.customerPackage.create({
          data: {
            customerId: customer.id,
            packageId: tpl.id,
            purchaseDate: strToDate(input.visitDate),
            paidAmount: sale.price,
            expiryDate: sale.expiryDate ? strToDate(sale.expiryDate) : null,
            createdBy: user.id,
            visitId: visit.id,
            items: {
              create: sale.items.map((i) => ({ serviceId: i.serviceId, totalSessions: i.sessions })),
            },
          },
          include: { items: true },
        });
        const itemByService = new Map<number, number>();
        for (const it of cp.items) if (!itemByService.has(it.serviceId)) itemByService.set(it.serviceId, it.id);
        sold.set(sale.ref, { packageId: cp.id, itemByService });
        summary.push(`Đã bán ${tpl.name}`);
      }

      // 3. Services, deducting package sessions where chosen
      for (const line of input.lines) {
        let itemId: number | null = null;
        if (line.pkg?.kind === "existing") itemId = line.pkg.itemId;
        if (line.pkg?.kind === "new") {
          itemId = sold.get(line.pkg.sale)?.itemByService.get(line.pkg.serviceId) ?? null;
          if (!itemId) throw new UserError("Gói mới không có dịch vụ này");
        }
        let sessionNo: number | null = null;
        if (itemId) {
          const item = await tx.customerPackageItem.findUnique({
            where: { id: itemId },
            include: { customerPackage: true, service: true },
          });
          if (!item || item.customerPackage.customerId !== customer.id || item.serviceId !== line.serviceId) {
            throw new UserError("Gói không khớp với khách hoặc dịch vụ");
          }
          sessionNo = await deductSession(tx, itemId, input.allowExpired);
          summary.push(`${item.service.name} còn ${item.totalSessions - sessionNo}/${item.totalSessions} buổi`);
        }
        await tx.visitItem.create({
          data: {
            visitId: visit.id,
            serviceId: line.serviceId,
            price: itemId ? 0 : line.price,
            customerPackageItemId: itemId,
            sessionNo,
          },
        });
      }

      // 4. Products
      if (input.products.length) {
        const products = await tx.product.findMany({ where: { id: { in: input.products.map((p) => p.productId) } } });
        const byId = new Map(products.map((p) => [p.id, p]));
        for (const p of input.products) {
          const prod = byId.get(p.productId);
          if (!prod) throw new UserError("Không tìm thấy mỹ phẩm");
          const sale = await tx.productSale.create({
            data: {
              customerId: customer.id,
              productId: prod.id,
              visitId: visit.id,
              quantity: p.quantity,
              price: p.price,
              saleDate: strToDate(input.visitDate),
              runOutDate: strToDate(computeRunOut(input.visitDate, prod.usageDays, p.quantity)),
              createdBy: user.id,
            },
          });
          await sellStock(
            tx,
            { id: sale.id, productId: prod.id, quantity: p.quantity, date: input.visitDate, customerName: customer.name },
            user.id,
          );
        }
        if (!summary.length) summary.push(`${input.products.length} mỹ phẩm`);
      }

      // 5. Next appointment
      if (input.next) {
        const scheduledAt = toInstant(input.next.date, input.next.time);
        let customerPackageId: number | null = null;
        if (input.next.pkg?.kind === "existing") customerPackageId = input.next.pkg.id;
        if (input.next.pkg?.kind === "new") customerPackageId = sold.get(input.next.pkg.sale)?.packageId ?? null;
        await tx.appointment.create({
          data: {
            customerId: customer.id,
            serviceId: input.next.serviceId,
            customerPackageId,
            scheduledAt,
            note: input.next.note?.trim() || null,
            sourceVisitId: visit.id,
            createdBy: user.id,
          },
        });
        summary.push(`hẹn ${input.next.date.split("-").reverse().slice(0, 2).join("/")} ${input.next.time}`);
      }

      // 6. Close the appointment the customer came for
      if (input.appointmentId) {
        await tx.appointment.updateMany({
          where: { id: input.appointmentId, customerId: customer.id },
          data: { status: "done" },
        });
      }

      return visit.id;
    });

    if (received < total) summary.push(`còn nợ ${fmtMoney(total - received)}`);
    revalidatePath("/", "layout");
    return { ok: true, data: { visitId }, message: ["Đã lưu", ...summary].join(" · ") };
  });
}

/** Today's date for the client default (server clock, Vietnam time). */
export async function serverToday() {
  return todayStr();
}

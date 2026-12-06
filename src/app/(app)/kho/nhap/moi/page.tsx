import Link from "next/link";
import { PackagePlus } from "lucide-react";
import { db } from "@/lib/db";
import { requireOwnerPage } from "@/lib/auth";
import { todayStr } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page";
import { ReceiptForm, type ReceiptProduct } from "./receipt-form";

export const metadata = { title: "Nhập hàng" };

export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireOwnerPage();
  const { p } = await searchParams;
  const [products, lastCosts, suppliers] = await Promise.all([
    db.product.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    // Most recent purchase price of each product, to prefill the line.
    db.stockReceiptItem.findMany({ distinct: ["productId"], orderBy: [{ productId: "asc" }, { id: "desc" }], select: { productId: true, unitCost: true } }),
    db.stockReceipt.findMany({ where: { supplier: { not: null } }, distinct: ["supplier"], orderBy: { id: "desc" }, take: 30, select: { supplier: true } }),
  ]);
  const last = new Map(lastCosts.map((c) => [c.productId, c.unitCost]));
  const list: ReceiptProduct[] = products.map((x) => ({
    id: x.id,
    name: x.name,
    price: x.price,
    usageDays: x.usageDays,
    stock: x.stock,
    lastCost: last.get(x.id) ?? (x.avgCost || null),
  }));
  const preset = Number(p);

  return (
    <>
      <PageHeader title="Nhập hàng" topic="prod" icon={PackagePlus}>
        <Link href="/kho" className="text-sm text-prod-ink underline-offset-2 hover:underline">
          ‹ Kho mỹ phẩm
        </Link>
      </PageHeader>
      <ReceiptForm
        products={list}
        suppliers={suppliers.map((s) => s.supplier!).filter(Boolean)}
        today={todayStr()}
        presetProductId={list.some((x) => x.id === preset) ? preset : null}
      />
    </>
  );
}

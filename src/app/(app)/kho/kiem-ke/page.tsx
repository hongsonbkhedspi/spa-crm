import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { db } from "@/lib/db";
import { requireOwnerPage } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page";
import { CountForm } from "./count-form";

export const metadata = { title: "Kiểm kê kho" };

export default async function StocktakePage({ searchParams }: { searchParams: Promise<{ "dau-ky"?: string }> }) {
  await requireOwnerPage();
  const sp = await searchParams;
  const [products, tracked] = await Promise.all([
    db.product.findMany({
      where: { OR: [{ active: true }, { stock: { not: 0 } }] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, stock: true },
    }),
    db.stockMovement.groupBy({ by: ["productId"] }),
  ]);
  const trackedIds = new Set(tracked.map((t) => t.productId));

  return (
    <>
      <PageHeader title="Kiểm kê kho" topic="prod" icon={ClipboardCheck}>
        <Link href="/kho" className="text-sm text-prod-ink underline-offset-2 hover:underline">
          ‹ Kho mỹ phẩm
        </Link>
      </PageHeader>
      <CountForm
        rows={products.map((p) => ({ ...p, opening: !trackedIds.has(p.id) }))}
        openingOnly={sp["dau-ky"] === "1"}
      />
    </>
  );
}

import { ClipboardCheck, PackagePlus, ReceiptText } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isLowStock } from "@/lib/stock";
import { fmtMoney } from "@/lib/format";
import { addDays, strToDate, todayStr } from "@/lib/dates";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { SummaryRow, SummaryTile } from "@/components/ui/summary-tile";
import { StockList, type StockRow } from "./stock-list";

export const metadata = { title: "Kho mỹ phẩm" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ low?: string }> }) {
  const me = await requireUser();
  const owner = me.role === "owner";
  const { low } = await searchParams;
  const today = todayStr();

  const [products, tracked, received] = await Promise.all([
    // Inactive products still show while they hold stock.
    db.product.findMany({
      where: { OR: [{ active: true }, { stock: { not: 0 } }] },
      orderBy: { name: "asc" },
      // Purchase costs are owner-only: staff never load them.
      select: { id: true, name: true, active: true, stock: true, minStock: true, avgCost: owner },
    }),
    db.stockMovement.groupBy({ by: ["productId"] }),
    owner
      ? db.stockReceipt.aggregate({ where: { receiptDate: { gte: strToDate(addDays(today, -29)) } }, _sum: { total: true }, _count: true })
      : null,
  ]);
  const trackedIds = new Set(tracked.map((t) => t.productId));

  const rows: StockRow[] = products.map((p) => ({
    id: p.id,
    name: p.name,
    active: p.active,
    stock: p.stock,
    minStock: p.minStock,
    tracked: trackedIds.has(p.id),
    avgCost: owner ? (p.avgCost ?? 0) : null,
  }));
  const lowCount = products.filter((p) => p.active && isLowStock(p)).length;
  const value = owner ? products.reduce((s, p) => s + Math.max(0, p.stock) * (p.avgCost ?? 0), 0) : 0;
  const untracked = rows.filter((r) => r.active && !r.tracked).length;

  return (
    <>
      <PageHeader
        title="Kho mỹ phẩm"
        topic="prod"
        actions={
          owner && (
            <>
              <LinkButton href="/kho/nhap/moi" className="bg-prod hover:bg-prod-ink active:bg-prod-ink">
                <PackagePlus className="size-4" /> Nhập hàng
              </LinkButton>
              <LinkButton href="/kho/kiem-ke" variant="secondary">
                <ClipboardCheck className="size-4" /> Kiểm kê
              </LinkButton>
              <LinkButton href="/kho/nhap" variant="secondary">
                <ReceiptText className="size-4" /> Phiếu nhập
              </LinkButton>
            </>
          )
        }
      />

      <SummaryRow label="Tóm tắt kho">
        <SummaryTile topic="prod" href="/kho" value={rows.filter((r) => r.active).length} label="Mặt hàng" note={`${rows.filter((r) => r.stock > 0).length} mặt hàng còn hàng`} />
        <SummaryTile
          topic={lowCount ? "warn" : "prod"}
          href="/kho?low=1"
          value={lowCount}
          label="Cần nhập thêm"
          note={lowCount ? "Dưới mức tối thiểu" : "Chưa cần nhập"}
        />
        {owner && received && (
          <>
            <SummaryTile topic="money" href="/kho" value={fmtMoney(value)} label="Giá trị tồn" note="Theo giá vốn" small />
            <SummaryTile
              topic="money"
              href="/kho/nhap"
              value={fmtMoney(received._sum.total ?? 0)}
              label="Nhập 30 ngày qua"
              note={`${received._count} phiếu nhập`}
              small
            />
          </>
        )}
      </SummaryRow>

      {owner && untracked > 0 && (
        <LinkButton href="/kho/kiem-ke?dau-ky=1" variant="secondary" className="mt-4 w-full border-prod/40 text-prod-ink sm:w-auto">
          <ClipboardCheck className="size-4" /> Nhập tồn đầu kỳ ({untracked} mặt hàng chưa có số tồn)
        </LinkButton>
      )}

      <div className="mt-5">
        <StockList rows={rows} initialLow={low === "1"} showCost={owner} />
      </div>
    </>
  );
}

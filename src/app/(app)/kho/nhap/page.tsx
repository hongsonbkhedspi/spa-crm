import Link from "next/link";
import { ChevronRight, PackagePlus } from "lucide-react";
import { db } from "@/lib/db";
import { requireOwnerPage } from "@/lib/auth";
import { fmtDate } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { LinkButton } from "@/components/ui/button";
import { Empty, PageHeader } from "@/components/ui/page";

export const metadata = { title: "Phiếu nhập hàng" };

const TAKE = 100;

export default async function ReceiptsPage() {
  await requireOwnerPage();
  const [receipts, count] = await Promise.all([
    db.stockReceipt.findMany({
      orderBy: [{ receiptDate: "desc" }, { id: "desc" }],
      take: TAKE,
      include: {
        creator: { select: { fullName: true } },
        items: { select: { quantity: true, product: { select: { name: true } } }, orderBy: { id: "asc" } },
      },
    }),
    db.stockReceipt.count(),
  ]);

  return (
    <>
      <PageHeader
        title="Phiếu nhập hàng"
        topic="prod"
        actions={
          <LinkButton href="/kho/nhap/moi" className="bg-prod hover:bg-prod-ink active:bg-prod-ink">
            <PackagePlus className="size-4" /> Nhập hàng
          </LinkButton>
        }
      >
        <Link href="/kho" className="text-sm text-prod-ink underline-offset-2 hover:underline">
          ‹ Kho mỹ phẩm
        </Link>
      </PageHeader>

      {receipts.length === 0 ? (
        <Empty
          action={
            <LinkButton href="/kho/nhap/moi" variant="secondary">
              Tạo phiếu nhập đầu tiên
            </LinkButton>
          }
        >
          Chưa có phiếu nhập nào.
        </Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-panel)] border border-prod/25 bg-surface">
          {receipts.map((r) => (
            <li key={r.id}>
              <Link href={`/kho/nhap/${r.id}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-3 hover:bg-prod-wash/50">
                <div className="min-w-0">
                  <p>
                    <span className="num font-semibold">{fmtDate(r.receiptDate)}</span>
                    <span className="num ml-2 text-xs text-muted">#{r.id}</span>
                    {r.supplier && <span className="ml-2 text-sm text-ink-soft">{r.supplier}</span>}
                  </p>
                  <p className="truncate text-sm text-prod-ink">
                    {r.items.map((i) => `${i.product.name} ×${i.quantity}`).join(", ")}
                  </p>
                </div>
                <span className="num text-right font-semibold">{fmtMoney(r.total)}</span>
                <ChevronRight className="size-4 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {count > TAKE && <p className="mt-2 text-xs text-muted">{TAKE} phiếu gần nhất / {count}</p>}
    </>
  );
}

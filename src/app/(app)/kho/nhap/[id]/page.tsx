import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireOwnerPage } from "@/lib/auth";
import { fmtDate, fmtInstantDate, instantToTimeStr } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { PageHeader, Panel } from "@/components/ui/page";

export const metadata = { title: "Phiếu nhập" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const r = await db.stockReceipt.findUnique({
    where: { id },
    include: {
      creator: { select: { fullName: true } },
      items: { include: { product: { select: { id: true, name: true } } }, orderBy: { id: "asc" } },
    },
  });
  if (!r) notFound();
  const units = r.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <>
      <PageHeader title={`Phiếu nhập #${r.id}`} topic="prod">
        <Link href="/kho/nhap" className="text-sm text-prod-ink underline-offset-2 hover:underline">
          ‹ Phiếu nhập hàng
        </Link>
      </PageHeader>

      <dl className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 text-sm md:grid-cols-4">
        <Item label="Ngày nhập">
          <span className="num">{fmtDate(r.receiptDate)}</span>
        </Item>
        <Item label="Nhà cung cấp">{r.supplier ?? "—"}</Item>
        <Item label="Người nhập">
          {r.creator?.fullName ?? "—"}
          <span className="num block text-xs text-muted">
            {fmtInstantDate(r.createdAt)} {instantToTimeStr(r.createdAt)}
          </span>
        </Item>
        <Item label="Tổng tiền">
          <span className="num text-lg font-semibold text-money-ink">{fmtMoney(r.total)}</span>
        </Item>
        {r.note && (
          <Item label="Ghi chú" className="col-span-2 md:col-span-4">
            <span className="whitespace-pre-line">{r.note}</span>
          </Item>
        )}
      </dl>

      <Panel topic="prod" title="Mặt hàng" count={units} bodyClassName="p-0">
        <div className="hidden grid-cols-[1fr_80px_130px_140px] gap-4 border-b border-line px-4 py-2 text-xs font-medium text-muted md:grid">
          <span>Mỹ phẩm</span>
          <span className="text-right">SL</span>
          <span className="text-right">Giá nhập</span>
          <span className="text-right">Thành tiền</span>
        </div>
        <ul className="divide-y divide-line">
          {r.items.map((i) => (
            <li key={i.id} className="grid grid-cols-[1fr_auto] gap-x-4 px-4 py-3 md:grid-cols-[1fr_80px_130px_140px] md:items-center">
              <Link href={`/kho/${i.product.id}`} className="font-medium hover:text-prod-ink hover:underline">
                {i.product.name}
              </Link>
              <span className="num text-right font-semibold md:order-last">{fmtMoney(i.lineTotal)}</span>
              <span className="num text-sm text-ink-soft md:text-right">
                <span className="md:hidden">SL </span>
                {i.quantity}
              </span>
              <span className="num text-right text-sm text-ink-soft">
                {fmtMoney(i.unitCost)}
                <span className="md:hidden">/sp</span>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

function Item({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { PackagePlus } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { MOVE_LABEL } from "@/lib/stock";
import { fmtDate } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LinkButton } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { INFO } from "@/components/ui/field";
import { Empty, PageHeader, Panel } from "@/components/ui/page";
import { Tag } from "@/components/ui/tag";
import { stockTone } from "../tone";
import { AdjustStock } from "./adjust-stock";

export const metadata = { title: "Thẻ kho" };

const TAKE = 200;

export default async function StockCardPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const owner = me.role === "owner";
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();

  // Purchase costs are owner-only: staff never load them.
  const product = await db.product.findUnique({
    where: { id },
    select: { id: true, name: true, active: true, stock: true, minStock: true, avgCost: owner },
  });
  if (!product) notFound();
  const [moves, total] = await Promise.all([
    db.stockMovement.findMany({
      where: { productId: id },
      orderBy: { id: "desc" },
      take: TAKE,
      include: {
        creator: { select: { fullName: true } },
        productSale: { select: { customerId: true } },
      },
    }).then((ms) => (owner ? ms : ms.map((m) => ({ ...m, unitCost: null })))),
    db.stockMovement.count({ where: { productId: id } }),
  ]);
  const tone = total ? stockTone(product) : null;

  return (
    <>
      <PageHeader
        title={product.name}
        topic="prod"
        actions={
          owner && (
            <>
              <AdjustStock productId={product.id} name={product.name} stock={product.stock} opening={total === 0} />
              <LinkButton href={`/kho/nhap/moi?p=${product.id}`} className="bg-prod hover:bg-prod-ink active:bg-prod-ink">
                <PackagePlus className="size-4" /> Nhập hàng
              </LinkButton>
            </>
          )
        }
      >
        <Link href="/kho" className="text-sm text-prod-ink underline-offset-2 hover:underline">
          ‹ Kho mỹ phẩm
        </Link>
        {!product.active && <Tag className="ml-2">Ngừng bán</Tag>}
      </PageHeader>

      <dl className={cn("mb-5 grid gap-2.5", owner ? "grid-cols-3" : "grid-cols-2")}>
        <Stat label="Tồn hiện tại">
          <span className={cn(tone === "lotus" ? "text-lotus" : tone === "turmeric" ? "text-turmeric" : "text-prod-ink")}>{product.stock}</span>
        </Stat>
        <Stat label="Tối thiểu">{product.minStock || "—"}</Stat>
        {owner && (
          <Stat label="Giá vốn" info={INFO.avgCost} small>
            {product.avgCost ? fmtMoney(product.avgCost) : "—"}
          </Stat>
        )}
      </dl>

      <Panel topic="prod" title="Thẻ kho" count={total} bodyClassName="p-0">
        {moves.length === 0 ? (
          <div className="px-4">
            <Empty>Chưa có lần nhập, bán hay kiểm kê nào.</Empty>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {moves.map((m) => (
              <li key={m.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm">
                    <span className="num text-ink-soft">{fmtDate(m.moveDate)}</span>
                    <Tag tone={m.quantity > 0 ? "prod" : "neutral"} className="ml-2">
                      {MOVE_LABEL[m.kind]}
                    </Tag>
                  </p>
                  <p className="truncate text-sm text-ink-soft">
                    {[
                      m.kind === "receipt" && m.receiptId && owner ? (
                        <Link key="n" href={`/kho/nhap/${m.receiptId}`} className="text-prod-ink underline-offset-2 hover:underline">
                          Phiếu #{m.receiptId}
                          {m.note ? ` · ${m.note}` : ""}
                        </Link>
                      ) : m.kind === "sale" && m.productSale ? (
                        <Link key="n" href={`/khach-hang/${m.productSale.customerId}`} className="text-cust-ink underline-offset-2 hover:underline">
                          {m.note}
                        </Link>
                      ) : m.note ? (
                        <span key="n">{m.note}</span>
                      ) : null,
                      owner && m.unitCost ? (
                        <span key="c" className="num">
                          {fmtMoney(m.unitCost)}/sp
                        </span>
                      ) : null,
                      m.creator ? (
                        <span key="u" className="text-muted">
                          {m.creator.fullName}
                        </span>
                      ) : null,
                    ]
                      .filter(Boolean)
                      .flatMap((el, i) => (i ? [" · ", el] : [el]))}
                  </p>
                </div>
                <div className="text-right">
                  <p className={cn("num text-base font-semibold", m.quantity > 0 ? "text-jade-deep" : "text-lotus")}>
                    {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                  </p>
                  <p className="num text-xs text-muted">còn {m.stockAfter}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {total > TAKE && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">{TAKE} dòng gần nhất</p>}
      </Panel>
    </>
  );
}

function Stat({ label, info, small, children }: { label: string; info?: string; small?: boolean; children: React.ReactNode }) {
  return (
    <div className="rounded-[18px] border border-prod/25 bg-prod-wash p-3.5">
      <dt className="flex items-center gap-1 text-sm font-semibold text-prod-ink">
        {label}
        {info && <InfoTip text={info} />}
      </dt>
      <dd className={cn("num mt-1 font-semibold leading-tight text-prod-ink", small ? "text-lg" : "text-3xl")}>{children}</dd>
    </div>
  );
}

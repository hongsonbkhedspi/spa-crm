"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Empty } from "@/components/ui/page";
import { Tag } from "@/components/ui/tag";
import { fmtMoney, fold } from "@/lib/format";
import { cn } from "@/lib/utils";
import { stockTone } from "./tone";

export type StockRow = {
  id: number;
  name: string;
  active: boolean;
  stock: number;
  minStock: number;
  /** Has at least one ledger row (an opening count, a receipt or a sale). */
  tracked: boolean;
  /** null for staff: purchase prices are owner-only. */
  avgCost: number | null;
};

export function StockList({ rows, initialLow, showCost }: { rows: StockRow[]; initialLow: boolean; showCost: boolean }) {
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(initialLow);

  const lowCount = rows.filter((r) => r.active && r.minStock > 0 && r.stock <= r.minStock).length;
  const visible = useMemo(() => {
    const f = fold(q.trim());
    return rows.filter(
      (r) => (!lowOnly || (r.active && r.minStock > 0 && r.stock <= r.minStock)) && (!f || fold(r.name).includes(f)),
    );
  }, [rows, q, lowOnly]);

  const cols = showCost ? "md:grid-cols-[1fr_100px_100px_130px_140px_24px]" : "md:grid-cols-[1fr_100px_100px_24px]";

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input type="search" placeholder="Tìm mỹ phẩm" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <div className="flex gap-1.5">
          {[
            { on: !lowOnly, label: "Tất cả", n: rows.length, set: false },
            { on: lowOnly, label: "Cần nhập thêm", n: lowCount, set: true },
          ].map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={f.on}
              onClick={() => setLowOnly(f.set)}
              className={cn(
                "flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium md:min-h-9",
                f.on ? "border-prod bg-prod text-white" : "border-line-strong bg-surface text-ink-soft hover:border-prod",
              )}
            >
              {f.label}
              <span className={cn("num text-xs", f.on ? "text-white/80" : "text-muted")}>{f.n}</span>
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <Empty>{rows.length === 0 ? "Chưa có mỹ phẩm nào trong danh mục." : lowOnly ? "Chưa có mặt hàng nào cần nhập thêm." : "Không có mục phù hợp."}</Empty>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-prod/25 bg-surface">
          <div className={cn("hidden gap-4 bg-prod-wash px-4 py-2.5 text-xs font-semibold text-prod-ink md:grid", cols)}>
            <span>Mỹ phẩm</span>
            <span className="text-right">Tồn</span>
            <span className="text-right">Tối thiểu</span>
            {showCost && (
              <>
                <span className="text-right">Giá vốn</span>
                <span className="text-right">Giá trị tồn</span>
              </>
            )}
            <span />
          </div>
          <ul className="divide-y divide-line">
            {visible.map((r) => {
              const tone = r.tracked ? stockTone(r) : null;
              return (
                <li key={r.id}>
                  <Link
                    href={`/kho/${r.id}`}
                    className={cn("grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 hover:bg-prod-wash/50 md:gap-x-4", cols)}
                  >
                    <div className="min-w-0">
                      <span className={cn("font-medium", !r.active && "text-muted")}>{r.name}</span>
                      {!r.active && <Tag className="ml-2">Ngừng bán</Tag>}
                      {!r.tracked && <Tag className="ml-2">Chưa có số tồn</Tag>}
                      <p className="num text-xs text-muted md:hidden">
                        {r.minStock > 0 && `Tối thiểu ${r.minStock}`}
                        {showCost && r.avgCost ? `${r.minStock > 0 ? " · " : ""}Giá vốn ${fmtMoney(r.avgCost)}` : ""}
                      </p>
                    </div>
                    <span className="text-right">
                      {tone ? (
                        <Tag tone={tone} className="num px-2.5 text-sm">
                          {r.stock <= 0 ? `Hết · ${r.stock}` : r.stock}
                        </Tag>
                      ) : (
                        <span className={cn("num text-lg font-semibold", r.tracked ? "text-ink" : "text-muted")}>{r.stock}</span>
                      )}
                    </span>
                    <span className="num hidden text-right text-ink-soft md:block">{r.minStock || "—"}</span>
                    {showCost && (
                      <>
                        <span className="num hidden text-right text-ink-soft md:block">{r.avgCost ? fmtMoney(r.avgCost) : "—"}</span>
                        <span className="num hidden text-right font-medium md:block">
                          {r.avgCost && r.stock > 0 ? fmtMoney(r.avgCost * r.stock) : "—"}
                        </span>
                      </>
                    )}
                    <ChevronRight className="size-4 text-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

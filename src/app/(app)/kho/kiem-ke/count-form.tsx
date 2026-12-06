"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, INFO } from "@/components/ui/field";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { Empty } from "@/components/ui/page";
import { Tag } from "@/components/ui/tag";
import { MoneyInput, NumberInput } from "@/app/(app)/danh-muc/_components/money-input";
import { countStock } from "@/actions/stock";
import { fold } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = { id: number; name: string; stock: number; /** No ledger row yet: this count is the opening balance. */ opening: boolean };

/** Owner: type what is on the shelf; only rows that differ from the system are saved. */
export function CountForm({ rows, openingOnly }: { rows: Row[]; openingOnly: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [onlyOpening, setOnlyOpening] = useState(openingOnly && rows.some((r) => r.opening));
  const [actual, setActual] = useState<Record<number, number | null>>({});
  const [cost, setCost] = useState<Record<number, number | null>>({});
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  const visible = useMemo(() => {
    const f = fold(q.trim());
    return rows.filter((r) => (!onlyOpening || r.opening) && (!f || fold(r.name).includes(f)));
  }, [rows, q, onlyOpening]);

  const changes = rows.filter((r) => actual[r.id] != null && (r.opening || actual[r.id] !== r.stock));
  const needReason = changes.some((r) => !r.opening);

  const save = () => {
    if (pending) return;
    if (!changes.length) return void toast.error("Chưa nhập số lượng thực tế nào khác hệ thống");
    if (needReason && !reason.trim()) return void toast.error("Nhập lý do điều chỉnh");
    start(async () => {
      const r = await countStock({
        rows: changes.map((c) => ({ productId: c.id, actual: actual[c.id]!, unitCost: c.opening ? (cost[c.id] ?? null) : null })),
        reason,
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Đã lưu");
      router.push("/kho");
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const openingCount = rows.filter((r) => r.opening).length;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input type="search" placeholder="Tìm mỹ phẩm" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        {openingCount > 0 && (
          <label className="flex min-h-11 items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" className="size-5 accent-prod" checked={onlyOpening} onChange={(e) => setOnlyOpening(e.target.checked)} />
            Chỉ mặt hàng chưa có số tồn ({openingCount})
          </label>
        )}
      </div>

      {visible.length === 0 ? (
        <Empty>Không có mục phù hợp.</Empty>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-prod/25 bg-surface">
          <div className="hidden grid-cols-[1fr_90px_110px_150px] gap-4 bg-prod-wash px-4 py-2.5 text-xs font-semibold text-prod-ink md:grid">
            <span>Mỹ phẩm</span>
            <span className="text-right">Hệ thống</span>
            <span>Thực tế</span>
            <span className="flex items-center gap-1">
              Giá nhập / sp <InfoTip text={INFO.openingCount} />
            </span>
          </div>
          <ul className="divide-y divide-line">
            {visible.map((r) => {
              const a = actual[r.id] ?? null;
              const delta = a === null ? 0 : a - r.stock;
              return (
                <li
                  key={r.id}
                  className={cn(
                    "grid grid-cols-[1fr_6.5rem] items-center gap-x-3 gap-y-2 px-4 py-3 md:grid-cols-[1fr_90px_110px_150px] md:gap-x-4",
                    delta !== 0 && "bg-prod-wash/40",
                  )}
                >
                  <div className="min-w-0">
                    <span className="font-medium">{r.name}</span>
                    {r.opening && <Tag tone="prod" className="ml-2">Đầu kỳ</Tag>}
                    <p className="num text-xs text-muted md:hidden">
                      Hệ thống {r.stock}
                      {delta !== 0 && (
                        <span className={delta > 0 ? "text-jade-deep" : "text-lotus"}> · {delta > 0 ? `+${delta}` : delta}</span>
                      )}
                    </p>
                  </div>
                  <span className="num hidden text-right text-ink-soft md:block">
                    {r.stock}
                    {delta !== 0 && (
                      <span className={cn("block text-xs font-semibold", delta > 0 ? "text-jade-deep" : "text-lotus")}>
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}
                  </span>
                  <NumberInput
                    aria-label={`Thực tế ${r.name}`}
                    placeholder={String(Math.max(0, r.stock))}
                    value={a}
                    onChange={(n) => setActual((s) => ({ ...s, [r.id]: n }))}
                  />
                  {r.opening ? (
                    <MoneyInput
                      aria-label={`Giá nhập ${r.name}`}
                      className="col-span-2 md:col-span-1"
                      placeholder="Giá nhập / sp"
                      value={cost[r.id] ?? null}
                      onChange={(n) => setCost((s) => ({ ...s, [r.id]: n }))}
                    />
                  ) : (
                    <span className="hidden md:block" />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="mt-4 max-w-md">
        {needReason && (
          <Field label="Lý do điều chỉnh" htmlFor="count-reason" required>
            <Input id="count-reason" value={reason} maxLength={300} placeholder="Kiểm kê cuối tháng, vỡ, hỏng…" onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>

      <div className="fixed inset-x-0 z-20 flex items-center gap-3 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur [bottom:calc(env(safe-area-inset-bottom)+3.75rem)] md:static md:mt-4 md:max-w-md md:rounded-[var(--radius-panel)] md:border md:p-4">
        <span className="num text-sm text-ink-soft">{changes.length} mặt hàng thay đổi</span>
        <Button className="flex-1" onClick={save} disabled={pending || !changes.length}>
          {pending ? "Đang lưu…" : "Lưu kiểm kê"}
          <kbd className="ml-2 hidden rounded bg-white/15 px-1.5 text-xs font-normal md:inline">Ctrl+Enter</kbd>
        </Button>
      </div>
      <div className="h-16 md:hidden" aria-hidden />
    </>
  );
}

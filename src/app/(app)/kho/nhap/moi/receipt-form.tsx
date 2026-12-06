"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Droplet, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Panel } from "@/components/ui/page";
import { MoneyInput, NumberInput } from "@/app/(app)/danh-muc/_components/money-input";
import { QuickAddOption, QuickProduct } from "@/app/(app)/ghi-nhan/quick-add";
import { createReceipt } from "@/actions/stock";
import { fmtMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ReceiptProduct = {
  id: number;
  name: string;
  price: number;
  usageDays: number;
  stock: number;
  /** Last purchase price, to prefill a new line. */
  lastCost: number | null;
};

type Line = { productId: number; qty: number | null; unit: number | null; total: number | null };

const lineFor = (p: ReceiptProduct): Line => ({ productId: p.id, qty: 1, unit: p.lastCost, total: p.lastCost });

export function ReceiptForm({
  products: initial,
  suppliers,
  today,
  presetProductId,
}: {
  products: ReceiptProduct[];
  suppliers: string[];
  today: string;
  presetProductId: number | null;
}) {
  const router = useRouter();
  const [products, setProducts] = useState(initial);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [date, setDate] = useState(today);
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>(() => {
    const p = presetProductId ? initial.find((x) => x.id === presetProductId) : null;
    return p ? [lineFor(p)] : [];
  });
  const [quick, setQuick] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const items = useMemo(
    () => products.map((p) => ({ value: p.id, label: p.name, sub: `Tồn ${p.stock}${p.lastCost ? ` · nhập ${fmtMoney(p.lastCost)}` : ""}` })),
    [products],
  );
  const total = lines.reduce((s, l) => s + (l.total ?? 0), 0);
  const units = lines.reduce((s, l) => s + (l.qty ?? 0), 0);

  const patch = (id: number, f: (l: Line) => Line) => setLines((ls) => ls.map((l) => (l.productId === id ? f(l) : l)));

  const save = () => {
    if (pending) return;
    if (!lines.length) return void toast.error("Chọn ít nhất một mỹ phẩm");
    const bad = lines.find((l) => !l.qty || l.total === null);
    if (bad) return void toast.error(`Nhập số lượng và giá cho ${byId.get(bad.productId)?.name}`);
    start(async () => {
      const r = await createReceipt({
        receiptDate: date,
        supplier,
        note,
        items: lines.map((l) => ({ productId: l.productId, quantity: l.qty!, lineTotal: l.total! })),
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Đã lưu phiếu nhập");
      router.push(`/kho/nhap/${r.data!.id}`);
    });
  };

  // Ctrl+Enter saves from anywhere on the page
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

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-start">
      <div className="flex flex-col gap-5">
        <Panel topic="prod" icon={Droplet} title="Mặt hàng" count={lines.length || undefined} clip={false}>
          {quick !== null ? (
            <QuickProduct
              name={quick}
              onCancel={() => setQuick(null)}
              onCreated={(p) => {
                const rp: ReceiptProduct = { ...p, stock: 0, lastCost: null };
                setProducts((ps) => [...ps, rp].sort((a, b) => a.name.localeCompare(b.name, "vi")));
                setLines((ls) => [...ls, lineFor(rp)]);
                setQuick(null);
              }}
            />
          ) : (
            <Combobox
              items={items}
              autoFocus={lines.length === 0}
              placeholder="Tìm mỹ phẩm để thêm"
              selected={lines.map((l) => l.productId)}
              onSelect={(i) => {
                const p = byId.get(i.value)!;
                setLines((ls) => (ls.some((l) => l.productId === p.id) ? ls.filter((l) => l.productId !== p.id) : [...ls, lineFor(p)]));
              }}
              footer={(q, close) => <QuickAddOption label="Mỹ phẩm mới" q={q} topic="prod" onClick={() => (close(), setQuick(q.trim()))} />}
            />
          )}

          {lines.length > 0 && (
            <ul className="mt-3 divide-y divide-line rounded-[var(--radius-field)] border border-line">
              {lines.map((l) => {
                const p = byId.get(l.productId)!;
                return (
                  <li key={l.productId} className="flex flex-col gap-2 p-3">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 font-medium">
                        {p.name}
                        <span className="num ml-2 text-xs font-normal text-muted">Tồn {p.stock}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Bỏ ${p.name}`}
                        onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}
                        className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-lotus md:size-9"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-[5rem_1fr] gap-2 sm:grid-cols-[5rem_1fr_1fr]">
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        Số lượng
                        <NumberInput
                          aria-label={`Số lượng ${p.name}`}
                          value={l.qty}
                          onChange={(qty) => patch(l.productId, (x) => ({ ...x, qty, total: x.unit !== null && qty ? x.unit * qty : x.total }))}
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        Giá nhập / sp
                        <MoneyInput
                          aria-label={`Giá nhập ${p.name}`}
                          value={l.unit}
                          onChange={(unit) => patch(l.productId, (x) => ({ ...x, unit, total: unit !== null ? unit * (x.qty ?? 0) : null }))}
                        />
                      </label>
                      <label className="col-span-2 flex flex-col gap-1 text-xs text-muted sm:col-span-1">
                        Thành tiền
                        <MoneyInput aria-label={`Thành tiền ${p.name}`} value={l.total} onChange={(t) => patch(l.productId, (x) => ({ ...x, total: t }))} />
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="flex flex-col gap-5 lg:sticky lg:top-4">
        <Panel title="Thông tin phiếu">
          <div className="flex flex-col gap-4">
            <Field label="Ngày nhập" htmlFor="rc-date" required>
              <Input id="rc-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Nhà cung cấp" htmlFor="rc-supplier">
              <Input id="rc-supplier" list="rc-suppliers" autoComplete="off" value={supplier} maxLength={200} onChange={(e) => setSupplier(e.target.value)} />
              <datalist id="rc-suppliers">
                {suppliers.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field label="Ghi chú" htmlFor="rc-note">
              <Textarea id="rc-note" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </Panel>

        {/* Save bar: pinned above the tab bar on phones, in the column on desktop */}
        <div className="fixed inset-x-0 z-20 flex items-center gap-3 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur [bottom:calc(env(safe-area-inset-bottom)+3.75rem)] md:static md:flex-col md:items-stretch md:rounded-[var(--radius-panel)] md:border md:border-money/30 md:bg-money-wash md:p-4">
          <div className="flex flex-col md:flex-row md:items-baseline md:justify-between">
            <span className="text-xs font-medium text-money-ink md:text-sm">
              Tổng tiền<span className="num">{units ? ` · ${units} sp` : ""}</span>
            </span>
            <span className="num text-lg font-semibold text-money-ink md:text-xl">{fmtMoney(total)}</span>
          </div>
          <Button className={cn("flex-1 md:w-full")} onClick={save} disabled={pending}>
            {pending ? "Đang lưu…" : "Lưu phiếu nhập"}
            <kbd className="ml-2 hidden rounded bg-white/15 px-1.5 text-xs font-normal md:inline">Ctrl+Enter</kbd>
          </Button>
        </div>
        <div className="h-16 md:hidden" aria-hidden />
      </div>
    </div>
  );
}

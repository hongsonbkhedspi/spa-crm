"use client";
import { useEffect, useState, useTransition } from "react";
import { Wallet } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { fmtMoney } from "@/lib/format";
import { addVisitPayment, getVisitPayments, type VisitPayments } from "./actions";

/** "Trả nợ" on a Nhật ký row: payment history + record a repayment. */
export function PayDebt({ id, label, debt }: { id: number; label: string; debt: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<VisitPayments | null>(null);
  const [amount, setAmount] = useState(debt);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setData(null);
    setAmount(debt);
    getVisitPayments(id).then((d) => {
      if (!alive) return;
      setData(d);
      if (d) setAmount(d.debt);
    });
    return () => {
      alive = false;
    };
  }, [open, id, debt]);

  const left = data?.debt ?? debt;

  function submit() {
    if (pending) return;
    if (amount <= 0) return void toast.error("Nhập số tiền khách trả");
    if (amount > left) return void toast.error(`Số tiền lớn hơn số nợ còn lại (${fmtMoney(left)})`);
    start(async () => {
      const r = await addVisitPayment(id, amount);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Đã thu");
      setOpen(false);
    });
  }

  return (
    <>
      <Button size="sm" variant="secondary" className="border-money/40 text-money-ink" onClick={() => setOpen(true)}>
        <Wallet className="size-4" /> Trả nợ
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Trả nợ">
        <p className="mb-3 text-sm text-ink-soft">{label}</p>
        {!data ? (
          <p className="py-6 text-center text-sm text-muted">Đang tải…</p>
        ) : (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-3 gap-2 rounded-[var(--radius-field)] bg-money-wash p-3 text-center">
              <Stat label="Tổng tiền" value={fmtMoney(data.total)} />
              <Stat label="Đã trả" value={fmtMoney(data.total - data.debt)} />
              <Stat label="Còn nợ" value={fmtMoney(data.debt)} className={data.debt > 0 ? "text-lotus" : undefined} />
            </dl>

            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-ink-soft">Lịch sử thu tiền</h3>
              {data.payments.length === 0 ? (
                <p className="text-sm text-muted">Chưa thu đồng nào</p>
              ) : (
                <ul className="divide-y divide-line rounded-[var(--radius-field)] border border-line">
                  {data.payments.map((p) => (
                    <li key={p.id} className="flex items-baseline justify-between gap-3 px-3 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="num">
                          {p.date} {p.time}
                        </span>
                        {p.by && <span className="text-muted"> · {p.by}</span>}
                      </span>
                      <span className="num shrink-0 font-semibold text-money-ink">{fmtMoney(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {data.debt > 0 && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <Field label="Khách trả" htmlFor="pay-amount">
                  <Input
                    id="pay-amount"
                    inputMode="numeric"
                    autoFocus
                    className="num text-right"
                    value={amount ? amount.toLocaleString("vi-VN") : "0"}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setAmount(parseInt(e.target.value.replace(/\D/g, "") || "0", 10))}
                  />
                </Field>
                {amount > 0 && amount < data.debt && (
                  <p className="num text-right text-sm text-ink-soft">Sau khi trả còn nợ {fmtMoney(data.debt - amount)}</p>
                )}
                <Button type="submit" disabled={pending}>
                  {pending ? "Đang lưu…" : "Ghi nhận"}
                </Button>
              </form>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-money-ink">{label}</dt>
      <dd className={`num text-sm font-semibold ${className ?? ""}`}>{value}</dd>
    </div>
  );
}

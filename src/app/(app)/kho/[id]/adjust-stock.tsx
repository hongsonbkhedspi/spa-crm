"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, INFO } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput, NumberInput } from "@/app/(app)/danh-muc/_components/money-input";
import { countStock } from "@/actions/stock";

/** Owner: set the counted quantity of one product (its first count is the opening balance). */
export function AdjustStock({ productId, name, stock, opening }: { productId: number; name: string; stock: number; opening: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [actual, setActual] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  const reset = () => (setActual(opening ? null : Math.max(0, stock)), setCost(null), setReason(""));
  const delta = actual === null ? 0 : actual - stock;

  const save = () =>
    start(async () => {
      if (actual === null) return void toast.error("Nhập số lượng đếm được");
      if (!opening && delta !== 0 && !reason.trim()) return void toast.error("Nhập lý do điều chỉnh");
      const r = await countStock({ rows: [{ productId, actual, unitCost: opening ? cost : null }], reason });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Đã lưu");
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <Button variant="secondary" onClick={() => (reset(), setOpen(true))}>
        <SlidersHorizontal className="size-4" /> {opening ? "Nhập tồn đầu kỳ" : "Điều chỉnh"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={opening ? "Tồn đầu kỳ" : "Điều chỉnh tồn"}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => (e.preventDefault(), save())}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && save()}
        >
          <p className="font-medium">{name}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Số lượng thực tế" htmlFor="adj-actual" required info={opening ? INFO.openingCount : undefined}>
              <NumberInput id="adj-actual" autoFocus value={actual} onChange={setActual} />
            </Field>
            {opening ? (
              <Field label="Giá nhập / sp" htmlFor="adj-cost">
                <MoneyInput id="adj-cost" value={cost} onChange={setCost} />
              </Field>
            ) : (
              <div className="flex flex-col justify-end pb-2.5 text-sm text-ink-soft">
                <span>
                  Hệ thống: <span className="num font-medium text-ink">{stock}</span>
                </span>
                {delta !== 0 && (
                  <span className={delta > 0 ? "num font-semibold text-jade-deep" : "num font-semibold text-lotus"}>
                    Chênh lệch {delta > 0 ? `+${delta}` : delta}
                  </span>
                )}
              </div>
            )}
          </div>
          {!opening && (
            <Field label="Lý do" htmlFor="adj-reason" required>
              <Input
                id="adj-reason"
                value={reason}
                maxLength={300}
                placeholder="Vỡ, hỏng, đếm lại…"
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          )}
          <div className="sticky bottom-0 -mx-5 mt-2 flex justify-end gap-2 border-t border-line bg-surface px-5 pt-3">
            <Button variant="quiet" onClick={() => setOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={pending}>
              Lưu
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

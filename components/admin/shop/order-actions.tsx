"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, type FormEvent } from "react";
import { saveOrderNoteAction, setOrderStatusAction } from "@/actions/admin/shop-orders";
import { idleState } from "@/lib/admin/action-state";
import { ORDER_STATUS_ACTION_LABELS, nextOrderStatuses } from "@/lib/shop/orders";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40 disabled:opacity-60";

function submitWith(action: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
}

function StatusForm({ orderId, from, to }: { orderId: string; from: string; to: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(setOrderStatusAction, idleState);
  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  const cancelling = to === "cancelled";
  return (
    <form onSubmit={submitWith(action)} className={`flex flex-col gap-3 rounded-xl border p-3 ${cancelling ? "border-red-200" : "border-border"}`}>
      <input type="hidden" name="id" value={orderId} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      {to === "shipped" && (
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          کد رهگیری پست (اختیاری، برای نمایش به مشتری)
          <input name="tracking" dir="ltr" maxLength={60} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
      )}
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        یادداشت تاریخچه (اختیاری)
        <input name="note" maxLength={500} disabled={pending} className={`${field} h-11`} />
      </label>
      {cancelling && (
        <label className="flex min-h-11 items-start gap-2.5 text-sm font-semibold">
          <input type="checkbox" name="confirm" required disabled={pending} className="mt-1 size-4 accent-red-700" />
          <span>
            سفارش لغو شود و موجودی برگردد.
            <span className="block text-xs font-normal text-muted">اگر پولی دریافت شده، بازگرداندنش خارج از این سیستم و با شماست.</span>
          </span>
        </label>
      )}
      {state.status === "error" && <p role="alert" className="text-sm text-red-800">{state.message}</p>}
      <button
        type="submit"
        disabled={pending}
        className={`inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-bold text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start ${
          cancelling ? "bg-red-700 hover:bg-red-800" : "bg-primary hover:brightness-110"
        }`}
      >
        {pending ? "در حال ثبت…" : ORDER_STATUS_ACTION_LABELS[to] ?? to}
      </button>
    </form>
  );
}

export function OrderStatusActions({ orderId, status }: { orderId: string; status: string }) {
  const next = nextOrderStatuses(status);
  if (next.length === 0) return <p className="text-sm text-muted">این سفارش به وضعیت نهایی رسیده است و تغییر نمی‌کند.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {next.map((to) => (
        <StatusForm key={to} orderId={orderId} from={status} to={to} />
      ))}
    </div>
  );
}

export function OrderNoteForm({ orderId, note }: { orderId: string; note: string }) {
  const [state, action, pending] = useActionState(saveOrderNoteAction, idleState);
  return (
    <form onSubmit={submitWith(action)} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={orderId} />
      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        یادداشت داخلی (مشتری نمی‌بیند)
        <textarea name="note" rows={3} maxLength={1000} defaultValue={note} disabled={pending} className={`${field} py-2.5 leading-7`} />
      </label>
      <div aria-live="polite" className="min-h-5 text-sm">
        {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-xl border border-border px-5 text-sm font-bold hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
      >
        {pending ? "در حال ذخیره…" : "ذخیرهٔ یادداشت"}
      </button>
    </form>
  );
}

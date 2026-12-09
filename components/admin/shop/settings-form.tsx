"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { saveSettingsAction } from "@/actions/admin/shop-orders";
import { idleState } from "@/lib/admin/action-state";
import type { AdminSettings } from "@/lib/shop/admin-orders";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40 disabled:opacity-60";

export function SettingsForm({ settings }: { settings: AdminSettings }) {
  const [state, action, pending] = useActionState(saveSettingsAction, idleState);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <fieldset className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
        <legend className="px-2 text-xs font-bold text-primary">ارسال پستی به سراسر کشور</legend>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          هزینهٔ ارسال (تومان، ۰ = رایگان)
          <input name="shipping" inputMode="numeric" dir="ltr" required defaultValue={String(settings.shipping_cost_toman)} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          ارسال رایگان از مبلغ (تومان، خالی = همیشه با هزینه)
          <input name="freeFrom" inputMode="numeric" dir="ltr" defaultValue={settings.free_shipping_from_toman === null ? "" : String(settings.free_shipping_from_toman)} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
        <p className="text-xs leading-6 text-muted sm:col-span-2">
          مبلغ ارسال رایگان روی جمع کالاها بعد از تخفیف و کد تخفیف حساب می‌شود. هزینهٔ فعلی برای همهٔ سفارش‌ها یکسان است.
        </p>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
        <legend className="px-2 text-xs font-bold text-primary">پرداخت دستی (کارت‌به‌کارت یا تلفنی)</legend>
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold sm:col-span-2">
          <input type="checkbox" name="manualEnabled" defaultChecked={settings.manual_payment_enabled} disabled={pending} className="size-4 accent-teal-700" />
          ثبت سفارش با پرداخت دستی فعال باشد (فقط وقتی راهنمای پرداخت پر باشد)
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          مدت رزرو موجودی (ساعت)
          <input name="manualHours" inputMode="numeric" dir="ltr" required defaultValue={String(settings.manual_reservation_hours)} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
          مدت رزرو پرداخت آنلاین (دقیقه؛ بعداً با پرداخت آنلاین استفاده می‌شود، فعلاً اثری ندارد)
          <input name="onlineMinutes" inputMode="numeric" dir="ltr" required defaultValue={String(settings.online_reservation_minutes)} disabled={pending} className={`${field} h-11 text-start`} />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted sm:col-span-2">
          راهنمای پرداخت (به مشتری بعد از ثبت سفارش نشان داده می‌شود؛ مثلاً شمارهٔ کارت و نام صاحب حساب)
          <textarea name="instructions" rows={4} maxLength={1000} defaultValue={settings.payment_instructions ?? ""} disabled={pending} className={`${field} py-2.5 leading-7`} />
        </label>
        <p className="text-xs leading-6 text-muted sm:col-span-2">
          سفارش بعد از ثبت، موجودی را رزرو می‌کند. تا پایان مدت رزرو اگر پرداخت را در «سفارش‌ها» تأیید نکنید، سفارش خودکار منقضی و موجودی آزاد می‌شود.
        </p>
      </fieldset>

      <div aria-live="polite" className="min-h-5 text-sm">
        {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
      >
        {pending ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات"}
      </button>
    </form>
  );
}

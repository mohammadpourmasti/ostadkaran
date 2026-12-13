"use client";

import Link from "next/link";
import { startTransition, useState, useTransition } from "react";
import { placeOrderAction, previewCheckoutAction } from "@/actions/shop/checkout";
import type { CheckoutPreview } from "@/lib/shop/checkout";
import { formatToman } from "@/lib/shop/format";
import { normalizeCouponCode } from "@/lib/shop/format";
import { COUPON_PROBLEMS } from "@/lib/shop/orders";
import { PhoneCta } from "@/components/ui/phone-cta";
import { formatMobile } from "@/lib/customer/validation";

export type CheckoutAddress = {
  id: string;
  label: string | null;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address_line: string;
  postal_code: string;
  is_default: boolean;
};

const persian = new Intl.NumberFormat("fa-IR");
const field =
  "h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40 disabled:opacity-60";

export function CheckoutForm({ addresses, initialPreview }: { addresses: CheckoutAddress[]; initialPreview: CheckoutPreview }) {
  const [preview, setPreview] = useState(initialPreview);
  const [addressId, setAddressId] = useState(addresses.find((a) => a.is_default)?.id ?? addresses[0]?.id ?? "");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  // The last code the customer sent with «اعمال» (accepted or rejected). A rejected code leaves nothing applied, so the
  // customer can still order without it; only a code that was typed but never sent blocks the order.
  const [triedCoupon, setTriedCoupon] = useState("");
  const [couponMessage, setCouponMessage] = useState("");
  const [couponIsError, setCouponIsError] = useState(false);
  const [message, setMessage] = useState("");
  const [couponPending, startCoupon] = useTransition();
  const [placing, setPlacing] = useState(false);

  const blocked = preview.problem_lines > 0 || preview.subtotal_toman === 0 || !preview.manual_payment_enabled;
  // The typed code differs from the one the totals were calculated with: it must be applied first.
  // An empty field with nothing applied is always clean (e.g. after clearing a rejected code).
  const typedCoupon = normalizeCouponCode(couponInput);
  const couponDirty = typedCoupon !== triedCoupon && !(typedCoupon === "" && appliedCoupon === "");

  function applyCoupon() {
    setCouponMessage("");
    setCouponIsError(false);
    const code = normalizeCouponCode(couponInput);
    startCoupon(async () => {
      const result = await previewCheckoutAction(code);
      if (result.status === "error") {
        setCouponIsError(true);
        setCouponMessage(result.message);
        return;
      }
      // Only a real answer (accepted or rejected) counts as "sent"; a network failure leaves the form as it was.
      setTriedCoupon(code);
      setPreview(result.preview);
      if (!code) {
        setAppliedCoupon("");
        return;
      }
      if (result.preview.coupon_problem) {
        setAppliedCoupon("");
        setCouponIsError(true);
        setCouponMessage(COUPON_PROBLEMS[result.preview.coupon_problem] ?? COUPON_PROBLEMS.coupon_invalid);
      } else {
        setAppliedCoupon(code);
        setCouponMessage(`کد تخفیف ${code} اعمال شد: ${formatToman(result.preview.coupon_discount_toman)} کم شد.`);
      }
    });
  }

  function place() {
    setMessage("");
    setPlacing(true);
    startTransition(async () => {
      // On success the action redirects; it only returns when something went wrong.
      const result = await placeOrderAction(addressId, appliedCoupon, preview.total_toman);
      if (result && result.status === "error") {
        setMessage(result.message ?? "ثبت سفارش انجام نشد.");
        if (result.preview) setPreview(result.preview);
      }
      setPlacing(false);
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="address-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
          <h2 id="address-heading" className="mb-4 text-lg font-extrabold text-primary">
            نشانی ارسال
          </h2>
          {addresses.length === 0 ? (
            <p className="text-sm leading-7 text-muted">
              هنوز نشانی ثبت نکرده‌اید.{" "}
              <Link href="/account/addresses" className="font-bold text-primary underline">
                نشانی اضافه کنید
              </Link>{" "}
              و به این صفحه برگردید.
            </p>
          ) : (
            <fieldset className="flex flex-col gap-3">
              <legend className="sr-only">یکی از نشانی‌ها را انتخاب کنید</legend>
              {addresses.map((address) => (
                <label
                  key={address.id}
                  className="flex cursor-pointer gap-3 rounded-xl border border-border p-3 has-[:checked]:border-accent-strong has-[:checked]:bg-accent/10"
                >
                  <input
                    type="radio"
                    name="address"
                    value={address.id}
                    checked={addressId === address.id}
                    onChange={() => setAddressId(address.id)}
                    className="mt-1.5 size-4 accent-teal-700"
                  />
                  <span className="flex flex-col gap-1 text-sm leading-7">
                    <span className="font-bold text-foreground">
                      {address.label || address.city}
                      {address.is_default && <span className="ms-2 rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-900">پیش‌فرض</span>}
                    </span>
                    <span className="text-foreground/90">
                      {address.province}، {address.city}، {address.address_line}
                    </span>
                    <span className="text-xs text-muted">
                      گیرنده: {address.recipient_name} · <bdi dir="ltr">{formatMobile(address.recipient_phone)}</bdi> · کد پستی{" "}
                      <bdi dir="ltr">{address.postal_code}</bdi>
                    </span>
                  </span>
                </label>
              ))}
              <Link href="/account/addresses" className="inline-flex min-h-11 items-center self-start text-sm font-bold text-primary hover:underline">
                مدیریت نشانی‌ها
              </Link>
            </fieldset>
          )}
        </section>

        <section aria-labelledby="items-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
          <h2 id="items-heading" className="mb-4 text-lg font-extrabold text-primary">
            کالاها
          </h2>
          <ul className="flex flex-col gap-2 text-sm">
            {preview.lines.map((line) => (
              <li key={line.product_id} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                <span className={line.ok ? "text-foreground" : "text-red-800"}>
                  {line.name} × {persian.format(line.quantity)}
                  {!line.ok && " (ناموجود)"}
                </span>
                <span className="font-semibold">{line.ok ? formatToman(line.line_total_toman) : "—"}</span>
              </li>
            ))}
          </ul>
          {preview.problem_lines > 0 && (
            <p role="alert" className="mt-3 text-sm text-red-800">
              بعضی کالاها دیگر موجود نیستند.{" "}
              <Link href="/shop/cart" className="font-bold underline">
                بازگشت به سبد خرید
              </Link>
            </p>
          )}
        </section>
      </div>

      <aside aria-labelledby="pay-heading" className="h-fit rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5 lg:sticky lg:top-24">
        <h2 id="pay-heading" className="text-lg font-extrabold text-foreground">
          جمع پرداخت
        </h2>

        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor="coupon" className="text-xs font-semibold text-muted">
            کد تخفیف (اختیاری)
          </label>
          <div className="flex gap-2">
            <input
              id="coupon"
              dir="ltr"
              value={couponInput}
              onChange={(event) => setCouponInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (!couponPending && !placing) applyCoupon();
                }
              }}
              maxLength={40}
              autoComplete="off"
              aria-describedby="coupon-message"
              className={`${field} min-w-0 flex-1 text-start uppercase`}
            />
            <button
              type="button"
              onClick={applyCoupon}
              disabled={couponPending || placing}
              className="inline-flex h-12 shrink-0 items-center rounded-xl border border-border px-4 text-sm font-bold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
            >
              {couponPending ? "…" : "اعمال"}
            </button>
          </div>
          <p id="coupon-message" aria-live="polite" className={`min-h-5 text-xs leading-6 ${couponIsError ? "text-red-800" : "text-teal-800"}`}>
            {couponMessage}
          </p>
          {couponDirty && (
            <p className="text-xs leading-6 text-amber-900">
              {couponInput.trim() !== ""
                ? "برای اعمال این کد، دکمهٔ «اعمال» را بزنید؛ تا آن موقع در مبلغ حساب نمی‌شود."
                : "کد تخفیف قبلی هنوز اعمال است؛ برای برداشتن آن دکمهٔ «اعمال» را بزنید."}
            </p>
          )}
        </div>

        <dl className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">جمع کالاها</dt>
            <dd className="font-semibold">{formatToman(preview.subtotal_toman)}</dd>
          </div>
          {preview.coupon_discount_toman > 0 && (
            <div className="flex justify-between gap-2 text-teal-800">
              <dt>کد تخفیف {preview.coupon_code}</dt>
              <dd className="font-semibold">−{formatToman(preview.coupon_discount_toman)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <dt className="text-muted">هزینهٔ ارسال (پست)</dt>
            <dd className="font-semibold">{preview.shipping_toman === 0 ? "رایگان" : formatToman(preview.shipping_toman)}</dd>
          </div>
          <div className="flex justify-between gap-2 border-t border-border pt-2 text-base">
            <dt className="font-bold">مبلغ قابل پرداخت</dt>
            <dd className="font-black text-primary">{formatToman(preview.total_toman)}</dd>
          </div>
        </dl>
        {preview.free_shipping_from_toman !== null && preview.shipping_toman > 0 && (
          <p className="mt-2 text-xs leading-6 text-muted">ارسال برای خرید از {formatToman(preview.free_shipping_from_toman)} به بالا رایگان است.</p>
        )}

        {!preview.manual_payment_enabled && (
          <div role="status" className="mt-3 rounded-xl border border-cta/40 bg-cta/10 p-3 text-sm leading-7 text-amber-950">
            ثبت سفارش در حال حاضر ممکن نیست. برای خرید با ما تماس بگیرید:
            <PhoneCta variant="outline" className="mt-2 w-full" />
          </div>
        )}

        <div aria-live="polite" className="mt-3 min-h-5 text-sm text-red-800">
          {message}
        </div>

        <button
          type="button"
          onClick={place}
          disabled={blocked || placing || couponPending || !addressId || couponDirty}
          className="mt-2 inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary text-base font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {placing ? "در حال ثبت سفارش…" : "ثبت سفارش"}
        </button>
        <p className="mt-3 text-xs leading-6 text-muted">
          بعد از ثبت، موجودی برایتان رزرو می‌شود و راهنمای پرداخت را می‌بینید. پرداخت آنلاین به‌زودی فعال می‌شود.
        </p>
        <p className="mt-2 text-xs leading-6 text-muted">
          با ثبت سفارش،{" "}
          <Link href="/terms" target="_blank" className="font-bold text-primary underline">
            قوانین و مقررات
          </Link>{" "}
          و{" "}
          <Link href="/returns" target="_blank" className="font-bold text-primary underline">
            شرایط بازگشت کالا
          </Link>{" "}
          را می‌پذیرید.<span className="sr-only"> (پیوندها در زبانهٔ جدید باز می‌شوند)</span>
        </p>
      </aside>
    </div>
  );
}

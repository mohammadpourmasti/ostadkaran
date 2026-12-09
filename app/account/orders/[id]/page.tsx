import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CancelOrderButton } from "@/components/customer/cancel-order-button";
import { PhoneCta } from "@/components/ui/phone-cta";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { formatDateTime, formatNumber } from "@/lib/admin/format";
import { getCustomerSession } from "@/lib/customer/session";
import { formatMobile } from "@/lib/customer/validation";
import { productImageUrl } from "@/lib/shop/config";
import { formatToman } from "@/lib/shop/format";
import { normaliseOrder, orderStatusLabel, type CustomerOrder } from "@/lib/shop/orders";
import { UUID } from "@/lib/shop/validation";

export const metadata: Metadata = { title: "جزئیات سفارش" };
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const card = "rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6";

export default async function OrderDetailPage({ params, searchParams }: Props) {
  const session = await getCustomerSession();
  if (session.status !== "customer") redirect("/account");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { placed } = await searchParams;

  // Runs as the customer: another customer's order id returns nothing.
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_get_order", { p_id: id });
  if (error) throw new Error("customer_order_query_failed");
  if (!data) notFound();
  const order = normaliseOrder(data as CustomerOrder);

  const unpaid = order.status === "pending_payment";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link href="/account/orders" className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → سفارش‌های من
      </Link>

      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">سفارش {formatNumber(order.order_number)}</h1>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-800">{orderStatusLabel(order.status)}</span>
      </header>

      {placed === "1" && (
        <p role="status" className="rounded-xl border border-teal-700/30 bg-teal-50 px-4 py-3 text-sm leading-7 text-teal-900">
          سفارش شما ثبت شد و موجودی برایتان رزرو شد.
        </p>
      )}

      {unpaid && (
        <section aria-labelledby="pay-heading" className={`${card} border-cta/40 bg-cta/10`}>
          <h2 id="pay-heading" className="text-lg font-extrabold text-amber-950">
            مرحلهٔ پرداخت
          </h2>
          <p className="mt-2 text-sm leading-7 text-amber-950/90">
            مبلغ <strong>{formatToman(order.total_toman)}</strong> را پرداخت کنید تا سفارش تأیید شود. هنگام پرداخت یا تماس، «شمارهٔ سفارش{" "}
            <strong>{formatNumber(order.order_number)}</strong>» را اعلام کنید.
            {order.reserved_until && <> موجودی تا {formatDateTime(order.reserved_until)} برایتان رزرو است.</>}
          </p>
          {order.payment_instructions ? (
            <p className="mt-3 whitespace-pre-line rounded-xl bg-white/70 p-3 text-sm leading-7 text-foreground">{order.payment_instructions}</p>
          ) : (
            <p className="mt-3 text-sm leading-7 text-amber-950/90">برای هماهنگی پرداخت با ما تماس بگیرید.</p>
          )}
          <p className="mt-2 text-xs leading-6 text-amber-950/80">پرداخت آنلاین به‌زودی فعال می‌شود. بعد از پرداخت، با ما تماس بگیرید تا سفارشتان تأیید شود.</p>
          <PhoneCta variant="outline" className="mt-3 w-full sm:w-auto" />
        </section>
      )}

      {order.tracking_code && (
        <section className={card}>
          <p className="text-sm">
            کد رهگیری پست: <bdi dir="ltr" className="font-extrabold text-foreground">{order.tracking_code}</bdi>
          </p>
        </section>
      )}

      <section aria-labelledby="items-heading" className={card}>
        <h2 id="items-heading" className="mb-4 text-lg font-extrabold text-primary">
          کالاها
        </h2>
        <ul className="flex flex-col gap-3">
          {order.items.map((item) => (
            <li key={`${item.product_id}-${item.name}`} className="flex gap-3">
              <span className="relative size-16 shrink-0 overflow-hidden rounded-xl border border-border bg-white">
                {item.cover_path ? <Image src={productImageUrl(item.cover_path)} alt="" fill sizes="64px" className="object-contain p-1" /> : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col justify-center text-sm">
                <span className="font-bold text-foreground">{item.name}</span>
                <span className="text-muted">
                  {formatToman(item.unit_price_toman)} × {formatNumber(item.quantity)}
                </span>
              </span>
              <span className="self-center text-sm font-extrabold text-primary">{formatToman(item.line_total_toman)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">جمع کالاها</dt>
            <dd>{formatToman(order.subtotal_toman)}</dd>
          </div>
          {order.coupon_discount_toman > 0 && (
            <div className="flex justify-between gap-2 text-teal-800">
              <dt>کد تخفیف {order.coupon_code}</dt>
              <dd>−{formatToman(order.coupon_discount_toman)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <dt className="text-muted">هزینهٔ ارسال</dt>
            <dd>{order.shipping_toman === 0 ? "رایگان" : formatToman(order.shipping_toman)}</dd>
          </div>
          <div className="flex justify-between gap-2 text-base">
            <dt className="font-bold">مبلغ کل</dt>
            <dd className="font-black text-primary">{formatToman(order.total_toman)}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="address-heading" className={card}>
        <h2 id="address-heading" className="mb-3 text-lg font-extrabold text-primary">
          نشانی ارسال
        </h2>
        <p className="text-sm leading-7">
          {order.province}، {order.city}، {order.address_line}
        </p>
        <p className="mt-1 text-xs text-muted">
          گیرنده: {order.recipient_name} · <bdi dir="ltr">{formatMobile(order.recipient_phone)}</bdi> · کد پستی <bdi dir="ltr">{order.postal_code}</bdi>
        </p>
        <p className="mt-3 text-xs text-muted">ثبت‌شده در {formatDateTime(order.created_at)}</p>
      </section>

      {unpaid && <CancelOrderButton orderId={order.id} />}
      {(order.status === "paid" || order.status === "processing") && (
        <p className="text-sm leading-7 text-muted">برای لغو یا مرجوعی این سفارش با ما تماس بگیرید.</p>
      )}
    </div>
  );
}

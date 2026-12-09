import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { OrderNoteForm, OrderStatusActions } from "@/components/admin/shop/order-actions";
import { formatDateTime, formatNumber } from "@/lib/admin/format";
import { requireManager } from "@/lib/admin/require-manager";
import { formatMobile } from "@/lib/customer/validation";
import { getAdminOrder } from "@/lib/shop/admin-orders";
import { productImageUrl } from "@/lib/shop/config";
import { formatToman } from "@/lib/shop/format";
import { orderStatusLabel } from "@/lib/shop/orders";
import { UUID } from "@/lib/shop/validation";

export const metadata: Metadata = { title: "جزئیات سفارش" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const card = "rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6";
const actorLabel = { customer: "مشتری", staff: "مدیر", system: "سیستم" } as const;

export default async function AdminOrderPage({ params }: Props) {
  await requireManager();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const result = await getAdminOrder(id);
  if (result.status === "setup_required") return <SetupRequired reason="setup" />;
  if (!result.data) notFound();
  const order = result.data;

  return (
    <>
      <Link href="/admin/shop/orders" className="mb-4 inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → بازگشت به سفارش‌ها
      </Link>
      <PageHeader
        title={`سفارش ${formatNumber(order.order_number)}`}
        description={`${orderStatusLabel(order.status)} · ثبت‌شده در ${formatDateTime(order.created_at)}`}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-5">
          <section aria-labelledby="items-heading" className={card}>
            <h2 id="items-heading" className="mb-4 text-lg font-extrabold text-primary">
              کالاها
            </h2>
            <ul className="flex flex-col gap-3">
              {order.items.map((item) => (
                <li key={`${item.product_id}-${item.name}`} className="flex gap-3">
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-xl border border-border bg-white">
                    {item.cover_path ? <Image src={productImageUrl(item.cover_path)} alt="" fill sizes="56px" unoptimized className="object-contain p-1" /> : null}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col justify-center text-sm">
                    <Link href={`/admin/shop/products/${item.product_id}`} className="font-bold text-foreground hover:text-accent-strong">
                      {item.name}
                    </Link>
                    <span className="text-muted">
                      {item.sku && (
                        <>
                          <bdi dir="ltr">{item.sku}</bdi> ·{" "}
                        </>
                      )}
                      {formatToman(item.unit_price_toman)} × {formatNumber(item.quantity)}
                      {item.list_price_toman > item.unit_price_toman && <> (قیمت اصلی {formatToman(item.list_price_toman)})</>}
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

          <section aria-labelledby="ship-heading" className={card}>
            <h2 id="ship-heading" className="mb-3 text-lg font-extrabold text-primary">
              گیرنده و نشانی
            </h2>
            <p className="text-sm leading-7">
              {order.recipient_name} · <bdi dir="ltr">{formatMobile(order.recipient_phone)}</bdi>
            </p>
            <p className="mt-1 text-sm leading-7">
              {order.province}، {order.city}، {order.address_line}
            </p>
            <p className="mt-1 text-xs text-muted">
              کد پستی <bdi dir="ltr">{order.postal_code}</bdi>
              {order.customer_phone && (
                <>
                  {" "}
                  · موبایل حساب مشتری <bdi dir="ltr">{order.customer_phone}</bdi>
                </>
              )}
            </p>
            {order.tracking_code && (
              <p className="mt-2 text-sm">
                کد رهگیری: <bdi dir="ltr" className="font-bold">{order.tracking_code}</bdi>
              </p>
            )}
          </section>

          <section aria-labelledby="history-heading" className={card}>
            <h2 id="history-heading" className="mb-3 text-lg font-extrabold text-primary">
              تاریخچه
            </h2>
            <ol className="flex flex-col gap-2 text-sm">
              {order.events.map((event, index) => (
                <li key={index} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold">{orderStatusLabel(event.to_status)}</span>
                  <span className="text-muted">
                    · {actorLabel[event.actor]} · {formatDateTime(event.created_at)}
                    {event.note && event.note !== "reservation_expired" && event.note !== "cancelled_by_customer" && event.note !== "cancelled_by_staff" && <> · {event.note}</>}
                    {event.note === "reservation_expired" && <> · مهلت رزرو تمام شد</>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="flex flex-col gap-5">
          <section aria-labelledby="status-heading" className={card}>
            <h2 id="status-heading" className="mb-3 text-lg font-extrabold text-primary">
              تغییر وضعیت
            </h2>
            {order.status === "pending_payment" && order.reserved_until && (
              <p className="mb-3 text-xs leading-6 text-muted">موجودی تا {formatDateTime(order.reserved_until)} رزرو است؛ بعد از آن سفارش خودکار منقضی می‌شود.</p>
            )}
            <OrderStatusActions orderId={order.id} status={order.status} />
          </section>

          <section aria-labelledby="note-heading" className={card}>
            <h2 id="note-heading" className="sr-only">
              یادداشت داخلی
            </h2>
            <OrderNoteForm orderId={order.id} note={order.admin_note ?? ""} />
          </section>
        </div>
      </div>
    </>
  );
}

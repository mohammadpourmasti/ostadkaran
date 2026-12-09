import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { formatDateTime, formatNumber } from "@/lib/admin/format";
import { getCustomerSession } from "@/lib/customer/session";
import { formatToman } from "@/lib/shop/format";
import { orderStatusLabel, type CustomerOrderRow } from "@/lib/shop/orders";

export const metadata: Metadata = { title: "سفارش‌های من" };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const session = await getCustomerSession();
  if (session.status !== "customer") redirect("/account");

  // Runs as the customer; the function only returns their own orders (and releases expired reservations).
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_list_orders");
  if (error) throw new Error("customer_orders_query_failed");
  const orders = ((data ?? []) as CustomerOrderRow[]).map((order) => ({ ...order, total_toman: Number(order.total_toman), order_number: Number(order.order_number) }));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link href="/account" className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → بازگشت به حساب
      </Link>
      <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">سفارش‌های من</h1>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <p className="font-bold text-foreground">هنوز سفارشی ثبت نکرده‌اید</p>
          <Link href="/shop" className="mt-4 inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110">
            دیدن محصولات
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/account/orders/${order.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-surface p-4 shadow-sm transition hover:border-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-foreground">سفارش {formatNumber(order.order_number)}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted">
                    {order.first_item ?? "—"}
                    {order.item_count > 1 && ` و کالاهای دیگر`} · {formatDateTime(order.created_at)}
                  </span>
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{orderStatusLabel(order.status)}</span>
                <span className="text-sm font-extrabold text-primary">{formatToman(order.total_toman)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

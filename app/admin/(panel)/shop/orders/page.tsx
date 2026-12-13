import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { formatDateTime, formatNumber } from "@/lib/admin/format";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminOrders } from "@/lib/shop/admin-orders";
import { formatToman } from "@/lib/shop/format";
import { ORDER_STATUS_LABELS, orderStatusLabel } from "@/lib/shop/orders";

export const metadata: Metadata = { title: "سفارش‌های فروشگاه" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const PAGE_SIZE = 50;
const filters = [{ value: "open", label: "در جریان" }, { value: "all", label: "همه" }, ...Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => ({ value, label }))];
const field =
  "h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40";

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function ShopOrdersPage({ searchParams }: Props) {
  await requireManager();
  const params = await searchParams;
  const status = filters.some((f) => f.value === one(params.status)) ? one(params.status) : "open";
  const q = one(params.q).trim().slice(0, 64);
  const page = Math.min(1000, Math.max(1, Number.parseInt(one(params.page), 10) || 1));

  const result = await listAdminOrders({ status, search: q, page, pageSize: PAGE_SIZE });
  const total = result.status === "ok" ? result.data.total : 0;

  return (
    <>
      <PageHeader title="فروشگاه" description={result.status === "ok" ? `${formatNumber(total)} سفارش` : "سفارش‌های مشتری‌ها را مدیریت کنید."} />
      <ShopTabs current="orders" />

      {result.status === "setup_required" ? (
        <SetupRequired reason="setup" />
      ) : (
        <>
          <form method="get" action="/admin/shop/orders" className="mb-5 grid gap-3 rounded-2xl border border-border bg-surface p-4 shadow-sm sm:grid-cols-[1fr_12rem_auto]">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              شمارهٔ سفارش، نام، موبایل یا کد رهگیری
              <input type="search" name="q" defaultValue={q} maxLength={64} className={field} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              وضعیت
              <select name="status" defaultValue={status} className={field}>
                {filters.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <button type="submit" className="h-11 rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                اعمال
              </button>
            </div>
          </form>

          {result.data.rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
              <p className="font-bold text-foreground">سفارشی پیدا نشد</p>
              <p className="mt-1 text-sm text-muted">فیلتر را تغییر دهید. سفارش‌های تازه بعد از ثبت مشتری اینجا می‌آیند.</p>
            </div>
          ) : (
            <ul className="grid gap-3">
              {result.data.rows.map((order) => (
                <li key={order.id}>
                  <Link
                    href={`/admin/shop/orders/${order.id}`}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-surface p-4 shadow-sm transition hover:border-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-foreground">
                        سفارش {formatNumber(order.order_number)} · {order.recipient_name}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {formatNumber(order.item_count)} کالا · {formatDateTime(order.created_at)}
                      </span>
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">{orderStatusLabel(order.status)}</span>
                    <span className="text-sm font-extrabold text-primary">{formatToman(order.total_toman)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {total > PAGE_SIZE && (
            <nav aria-label="صفحه‌بندی" className="mt-5 flex items-center justify-between gap-3 text-sm">
              {page > 1 ? (
                <Link href={`/admin/shop/orders?${new URLSearchParams({ q, status, page: String(page - 1) })}`} rel="prev" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60">
                  قبلی
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">
                صفحهٔ {formatNumber(page)} از {formatNumber(Math.ceil(total / PAGE_SIZE))}
              </span>
              {page * PAGE_SIZE < total ? (
                <Link href={`/admin/shop/orders?${new URLSearchParams({ q, status, page: String(page + 1) })}`} rel="next" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60">
                  بعدی
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}

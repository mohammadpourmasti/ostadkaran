import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { formatNumber } from "@/lib/admin/format";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminCategories, listAdminProducts, type ProductStatusFilter } from "@/lib/shop/admin-queries";
import { isShopPublic } from "@/lib/shop/catalog";
import { productImageUrl } from "@/lib/shop/config";
import { formatToman } from "@/lib/shop/format";
import { UUID } from "@/lib/shop/validation";

export const metadata: Metadata = { title: "فروشگاه" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const PAGE_SIZE = 50;
const statuses: { value: ProductStatusFilter; label: string }[] = [
  { value: "all", label: "همه" },
  { value: "active", label: "نمایش در سایت" },
  { value: "inactive", label: "پنهان" },
  { value: "out_of_stock", label: "ناموجود" },
  { value: "archived", label: "بایگانی‌شده" },
];

const field =
  "h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40";

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function ShopProductsPage({ searchParams }: Props) {
  await requireManager();
  const params = await searchParams;

  const q = one(params.q).trim().slice(0, 64);
  const category = UUID.test(one(params.category)) ? one(params.category) : "";
  const status = (statuses.some((s) => s.value === one(params.status)) ? one(params.status) : "all") as ProductStatusFilter;
  const page = Math.min(1000, Math.max(1, Number.parseInt(one(params.page), 10) || 1));
  const filtered = Boolean(q || category || status !== "all");

  const [categories, products] = await Promise.all([
    listAdminCategories(),
    listAdminProducts({ search: q, categoryId: category || null, status, page, pageSize: PAGE_SIZE }),
  ]);

  const setup = categories.status === "setup_required" || products.status === "setup_required";
  const total = products.status === "ok" ? products.data.total : 0;

  return (
    <>
      <PageHeader
        title="فروشگاه"
        description={setup ? "محصولات، قیمت، موجودی و عکس‌ها را مدیریت کنید." : `${formatNumber(total)} محصول`}
        actions={
          !setup && (
            <Link
              href="/admin/shop/products/new"
              className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              افزودن محصول
            </Link>
          )
        }
      />
      <ShopTabs current="products" />

      {!isShopPublic() && !setup && (
        <p className="mb-4 rounded-xl border border-cta/40 bg-cta/10 px-4 py-3 text-sm leading-7 text-amber-950">
          فروشگاه هنوز برای مشتریان باز نشده است. محصولات را با خیال راحت وارد کنید؛ محصولاتی که «نمایش در سایت» دارند، بعد از
          راه‌اندازی فروشگاه دیده می‌شوند.
        </p>
      )}

      {one(params.archived) === "1" && (
        <p role="status" className="mb-4 rounded-xl border border-teal-700/30 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          محصول بایگانی شد. برای دیدن یا برگرداندنش، وضعیت «بایگانی‌شده» را انتخاب کنید.
        </p>
      )}

      {setup ? (
        <SetupRequired reason="setup" />
      ) : (
        <>
          <form method="get" action="/admin/shop" className="mb-5 grid gap-3 rounded-2xl border border-border bg-surface p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[1fr_12rem_10rem_auto]">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              جست‌وجوی نام، کد کالا یا نامک
              <input type="search" name="q" defaultValue={q} maxLength={64} className={field} />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              دسته‌بندی
              <select name="category" defaultValue={category} className={field}>
                <option value="">همه</option>
                {categories.status === "ok" &&
                  categories.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
              وضعیت
              <select name="status" defaultValue={status} className={field}>
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className="h-11 rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                اعمال
              </button>
              {filtered && (
                <Link href="/admin/shop" className="inline-flex h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold text-muted hover:bg-background/60">
                  پاک کردن
                </Link>
              )}
            </div>
          </form>

          {products.status === "ok" && products.data.rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
              <p className="font-bold text-foreground">{filtered ? "محصولی با این فیلتر پیدا نشد" : "هنوز محصولی ثبت نشده است"}</p>
              <p className="mt-1 text-sm text-muted">
                {filtered ? "فیلترها را تغییر دهید یا پاک کنید." : "اول در «دسته‌بندی‌ها» یک دسته بسازید، بعد با «افزودن محصول» اولین محصول را ثبت کنید."}
              </p>
            </div>
          ) : (
            products.status === "ok" && (
              <ul className="grid gap-3">
                {products.data.rows.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/admin/shop/products/${p.id}`}
                      className="flex items-center gap-4 rounded-2xl border border-border bg-surface p-3 shadow-sm transition hover:border-accent-strong focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-background">
                        {p.cover_path ? (
                          <Image src={productImageUrl(p.cover_path)} alt="" fill sizes="64px" unoptimized className="object-cover" />
                        ) : (
                          <span className="flex size-full items-center justify-center text-[0.65rem] text-muted">بدون عکس</span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold text-foreground">{p.name}</span>
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          {p.category_name ?? "بدون دسته"}
                          {p.sku && <> · <span dir="ltr">{p.sku}</span></>}
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1.5 text-[0.7rem] font-semibold">
                          <span
                            className={`rounded-full px-2 py-0.5 ${
                              p.archived_at ? "bg-slate-200 text-slate-800" : p.is_active ? "bg-teal-50 text-teal-900" : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {p.archived_at ? "بایگانی‌شده" : p.is_active ? "نمایش در سایت" : "پنهان"}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 ${p.stock === 0 ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-700"}`}>
                            {p.stock === 0 ? "ناموجود" : `موجودی ${formatNumber(p.stock)}`}
                          </span>
                          {p.image_count === 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-900">بدون عکس</span>}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-extrabold text-primary">{formatToman(p.price_toman)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          )}

          {total > PAGE_SIZE && (
            <nav aria-label="صفحه‌بندی" className="mt-5 flex items-center justify-between gap-3 text-sm">
              {page > 1 ? (
                <Link
                  href={`/admin/shop?${new URLSearchParams({ q, category, status, page: String(page - 1) })}`}
                  rel="prev"
                  className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60"
                >
                  قبلی
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">
                صفحهٔ {formatNumber(page)} از {formatNumber(Math.ceil(total / PAGE_SIZE))}
              </span>
              {page * PAGE_SIZE < total ? (
                <Link
                  href={`/admin/shop?${new URLSearchParams({ q, category, status, page: String(page + 1) })}`}
                  rel="next"
                  className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60"
                >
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

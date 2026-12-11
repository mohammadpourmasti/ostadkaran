import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { ArchiveProductForm } from "@/components/admin/shop/archive-product-form";
import { ProductForm } from "@/components/admin/shop/product-form";
import { ProductImages } from "@/components/admin/shop/product-images";
import { requireManager } from "@/lib/admin/require-manager";
import { getAdminProduct, listAdminCategories } from "@/lib/shop/admin-queries";
import { shopProductPath } from "@/lib/shop/config";
import { isShopPublic } from "@/lib/shop/catalog";
import { UUID } from "@/lib/shop/validation";

export const metadata: Metadata = { title: "ویرایش محصول" };
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function EditProductPage({ params, searchParams }: Props) {
  await requireManager();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { created } = await searchParams;

  const [product, categories] = await Promise.all([getAdminProduct(id), listAdminCategories()]);
  if (product.status === "setup_required" || categories.status === "setup_required") {
    return <SetupRequired reason="setup" />;
  }
  if (!product.data) notFound();
  const p = product.data;

  return (
    <>
      <Link href="/admin/shop" className="mb-4 inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → بازگشت به محصولات
      </Link>
      <PageHeader
        title={p.name}
        description={
          p.archived_at
            ? "بایگانی‌شده: در سایت و سبد خرید دیده نمی‌شود."
            : !p.is_active
            ? "پنهان: در سایت دیده نمی‌شود."
            : isShopPublic()
              ? "در سایت نمایش داده می‌شود."
              : "آمادهٔ نمایش؛ بعد از باز شدن فروشگاه برای مشتریان دیده می‌شود."
        }
        actions={
          p.is_active && isShopPublic() ? (
            <Link
              href={shopProductPath(p.slug)}
              target="_blank"
              className="inline-flex h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent"
            >
              مشاهده در سایت ↗<span className="sr-only"> (در زبانهٔ جدید)</span>
            </Link>
          ) : undefined
        }
      />

      {created === "1" && (
        <p role="status" className="mb-4 rounded-xl border border-teal-700/30 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          محصول ثبت شد. حالا عکس‌ها را اضافه کنید و در پایان «نمایش در سایت» را روشن کنید.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="images-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6 xl:order-2">
          <h2 id="images-heading" className="mb-4 text-lg font-extrabold text-primary">
            عکس‌ها
          </h2>
          <ProductImages productId={p.id} productName={p.name} images={p.images} />
        </section>

        <section aria-labelledby="details-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6 xl:order-1">
          <h2 id="details-heading" className="mb-4 text-lg font-extrabold text-primary">
            مشخصات
          </h2>
          <ProductForm
            initial={{
              id: p.id,
              name: p.name,
              slug: p.slug,
              sku: p.sku ?? "",
              shortDescription: p.short_description ?? "",
              description: p.description ?? "",
              categoryId: p.category_id ?? "",
              priceToman: p.price_toman,
              stock: p.stock,
              isActive: p.is_active,
              appliances: p.appliances,
              brands: p.brands,
            }}
            categories={categories.data}
            hasImages={p.images.length > 0}
            archived={Boolean(p.archived_at)}
          />
        </section>
      </div>

      <section
        aria-labelledby="archive-heading"
        className={`mt-5 rounded-2xl border bg-surface p-4 shadow-sm sm:p-6 ${p.archived_at ? "border-border" : "border-red-200"}`}
      >
        <h2 id="archive-heading" className={`mb-3 text-lg font-extrabold ${p.archived_at ? "text-primary" : "text-red-800"}`}>
          {p.archived_at ? "برگرداندن از بایگانی" : "بایگانی محصول"}
        </h2>
        <ArchiveProductForm productId={p.id} productName={p.name} archived={Boolean(p.archived_at)} />
      </section>
    </>
  );
}

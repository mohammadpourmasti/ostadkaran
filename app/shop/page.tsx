import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryNav } from "@/components/shop/category-nav";
import { ProductGrid } from "@/components/shop/product-card";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { getPublicCatalog, isShopPublic } from "@/lib/shop/catalog";
import { defaultOgImages, siteConfig } from "@/lib/site";

// Database-backed and prerendered at build time (like /error-codes), then refreshed at most every 5 minutes and
// right after a manager saves a change (the admin actions revalidate /shop). Product and category pages render on
// their first request and are then cached the same way. After changing SHOP_PUBLIC_ENABLED, rebuild/redeploy so
// the prerendered 404 is replaced at once.
export const revalidate = 300;

const title = "فروشگاه قطعات و لوازم مصرفی لوازم خانگی";
const description = "خرید قطعات یدکی و لوازم مصرفی لوازم خانگی از استادکاران؛ قطعاتی که تعمیرکاران ما خودشان استفاده می‌کنند.";

export async function generateMetadata(): Promise<Metadata> {
  if (!isShopPublic()) return {};
  return {
    title,
    description,
    alternates: { canonical: "/shop" },
    openGraph: {
      type: "website",
      locale: siteConfig.locale,
      siteName: siteConfig.name,
      title: `${title} | ${siteConfig.name}`,
      description,
      url: "/shop",
      images: defaultOgImages,
    },
  };
}

export default async function ShopPage() {
  if (!isShopPublic()) notFound();
  const { categories, products } = await getPublicCatalog();

  return (
    <main dir="rtl" className="page-container flex-1 py-6 sm:py-10">
      <Breadcrumbs items={[{ label: "خانه", href: "/" }, { label: "فروشگاه" }]} />

      <header className="mt-5 mb-6 max-w-3xl">
        <h1 className="text-2xl font-extrabold leading-relaxed text-foreground sm:text-3xl">{title}</h1>
        <p className="mt-2 leading-8 text-muted">{description}</p>
      </header>

      <CategoryNav categories={categories} />

      <section aria-label="محصولات" className="mt-6">
        {products.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-muted">
            به‌زودی محصولات در این بخش قرار می‌گیرند.
          </p>
        ) : (
          <ProductGrid products={products} />
        )}
      </section>
    </main>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryNav } from "@/components/shop/category-nav";
import { ProductGrid } from "@/components/shop/product-card";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { getPublicCatalog, getPublicCategory, isShopPublic } from "@/lib/shop/catalog";
import { joinLines, truncateAtWord } from "@/lib/seo/text";
import { shopCategoryPath } from "@/lib/shop/config";
import { defaultOgImages, siteConfig } from "@/lib/site";

export const revalidate = 300;

// No paths at build time; each category page is rendered on its first request and then cached (ISR).
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!isShopPublic()) return {};
  const { slug } = await params;
  const found = await getPublicCategory(slug);
  if (!found) return {};

  const title = `${found.category.name} | فروشگاه`;
  const own = joinLines(found.category.description);
  const description = truncateAtWord(
    own.length >= 40 ? own : `خرید ${found.category.name} از فروشگاه استادکاران؛ قطعات و لوازم مصرفی لوازم خانگی با قیمت مشخص.`,
    160,
  );
  return {
    title,
    description,
    alternates: { canonical: shopCategoryPath(slug) },
    // An empty category is a thin page: keep it out of search results until it has products.
    robots: found.products.length ? undefined : { index: false, follow: true },
    openGraph: {
      type: "website",
      locale: siteConfig.locale,
      siteName: siteConfig.name,
      title: `${title} | ${siteConfig.name}`,
      description,
      url: shopCategoryPath(slug),
      images: defaultOgImages,
    },
  };
}

export default async function ShopCategoryPage({ params }: Props) {
  if (!isShopPublic()) notFound();
  const { slug } = await params;
  const found = await getPublicCategory(slug);
  if (!found) notFound();
  const { categories } = await getPublicCatalog();

  return (
    <main dir="rtl" className="page-container flex-1 py-6 sm:py-10">
      <Breadcrumbs items={[{ label: "خانه", href: "/" }, { label: "فروشگاه", href: "/shop" }, { label: found.category.name }]} />

      <header className="mt-5 mb-6 max-w-3xl">
        <h1 className="text-2xl font-extrabold leading-relaxed text-foreground sm:text-3xl">{found.category.name}</h1>
        {found.category.description && <p className="mt-2 leading-8 text-muted">{found.category.description}</p>}
      </header>

      <CategoryNav categories={categories} current={slug} />

      <section aria-label={`محصولات ${found.category.name}`} className="mt-6">
        {found.products.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-muted">
            فعلاً محصولی در این دسته نیست.
          </p>
        ) : (
          <ProductGrid products={found.products} />
        )}
      </section>
    </main>
  );
}

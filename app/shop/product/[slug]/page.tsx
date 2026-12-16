import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductGrid } from "@/components/shop/product-card";
import { AddToCart } from "@/components/shop/add-to-cart";
import { PriceTag } from "@/components/shop/price-tag";
import { ReviewsSection } from "@/components/shop/reviews-section";
import { ProductGallery } from "@/components/shop/product-gallery";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PhoneCta } from "@/components/ui/phone-cta";
import { applianceLabel } from "@/lib/admin/labels";
import { productBreadcrumbJsonLd, productJsonLd } from "@/lib/seo/product-schema";
import { joinLines, truncateAtWord } from "@/lib/seo/text";
import { getPublicCatalog, getPublicProduct, isShopPublic } from "@/lib/shop/catalog";
import { productImageUrl, shopCategoryPath, shopProductPath } from "@/lib/shop/config";
import { getPublicReviews } from "@/lib/shop/review-queries";
import { formatToman } from "@/lib/shop/format";
import { siteConfig } from "@/lib/site";

export const revalidate = 300;

// No paths at build time; each product page is rendered on its first request and then cached (ISR) like the
// revalidate above says. Without this function a dynamic segment would render on every request.
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!isShopPublic()) return {};
  const { slug } = await params;
  const product = await getPublicProduct(slug);
  if (!product) return {};

  // A feature list typed one item per line is joined into one sentence; a too-short text is completed with the
  // product name and price so every product has its own useful description.
  const details = joinLines(product.short_description || product.description);
  const named = !details || details.includes(product.name) ? details : `${product.name}؛ ${details}`;
  const description = truncateAtWord(
    named.length >= 70 ? named : `${named || product.name}. قیمت ${formatToman(product.price_toman)}، از فروشگاه استادکاران.`,
    160,
  );
  const cover = product.images[0];

  return {
    title: product.name,
    description,
    alternates: { canonical: shopProductPath(slug) },
    openGraph: {
      type: "website",
      locale: siteConfig.locale,
      siteName: siteConfig.name,
      title: `${product.name} | ${siteConfig.name}`,
      description,
      url: shopProductPath(slug),
      ...(cover ? { images: [{ url: productImageUrl(cover.storage_path), width: cover.width, height: cover.height, alt: cover.alt || product.name }] } : {}),
    },
  };
}

export default async function ShopProductPage({ params }: Props) {
  if (!isShopPublic()) notFound();
  const { slug } = await params;
  const product = await getPublicProduct(slug);
  if (!product) notFound();

  const [{ products }, reviews] = await Promise.all([getPublicCatalog(), getPublicReviews(product.id)]);
  const related = products
    .filter((p) => p.id !== product.id && product.category && p.category?.slug === product.category.slug)
    .slice(0, 4);
  const available = product.stock > 0;
  const paragraphs = (product.description ?? "").split(/\n+/).map((line) => line.trim()).filter(Boolean);

  return (
    <main dir="rtl" className="page-container flex-1 py-6 sm:py-10">
      <JsonLd data={productJsonLd(product, reviews)} />
      <JsonLd data={productBreadcrumbJsonLd(product)} />
      <Breadcrumbs
        items={[
          { label: "خانه", href: "/" },
          { label: "فروشگاه", href: "/shop" },
          ...(product.category ? [{ label: product.category.name, href: shopCategoryPath(product.category.slug) }] : []),
          { label: product.name },
        ]}
      />

      <article className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)] lg:gap-10">
        <ProductGallery images={product.images} name={product.name} />

        <div className="flex flex-col gap-5">
          <header>
            {product.category && (
              <Link href={shopCategoryPath(product.category.slug)} className="text-sm font-semibold text-accent-strong hover:underline">
                {product.category.name}
              </Link>
            )}
            <h1 className="mt-1 text-2xl font-extrabold leading-relaxed text-foreground sm:text-3xl">{product.name}</h1>
            {product.sku && (
              <p className="mt-1 text-xs text-muted">
                کد کالا: <span dir="ltr">{product.sku}</span>
              </p>
            )}
          </header>

          {product.short_description && <p className="leading-8 text-muted">{product.short_description}</p>}

          <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
            <PriceTag price={product.price_toman} listPrice={product.list_price_toman} muted={!available} size="lg" />
            <p className={`mt-1 text-sm font-semibold ${available ? "text-teal-800" : "text-red-800"}`}>{available ? "موجود در انبار" : "ناموجود"}</p>
            {available ? (
              <div className="mt-4">
                <AddToCart productId={product.id} maxQuantity={product.stock} />
                <p className="mt-2 text-xs leading-6 text-muted">
                  پرداخت آنلاین به‌زودی فعال می‌شود؛ تا آن زمان سبد خرید شما ذخیره می‌ماند. برای سفارش فوری یا پرسیدن دربارهٔ
                  سازگاری با دستگاهتان تماس بگیرید.
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm leading-7 text-muted">برای اطلاع از زمان موجود شدن یا قطعهٔ جایگزین تماس بگیرید.</p>
            )}
            <PhoneCta variant={available ? "outline" : "block"} className="mt-3 w-full" />
          </div>

          {(product.appliances.length > 0 || product.brands.length > 0) && (
            <section aria-labelledby="fit-heading" className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
              <h2 id="fit-heading" className="font-extrabold text-foreground">
                سازگاری
              </h2>
              <dl className="mt-3 grid gap-2 text-sm">
                {product.appliances.length > 0 && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-muted">دستگاه:</dt>
                    <dd className="font-semibold">{product.appliances.map(applianceLabel).join("، ")}</dd>
                  </div>
                )}
                {product.brands.length > 0 && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-muted">برند:</dt>
                    <dd className="font-semibold">{product.brands.join("، ")}</dd>
                  </div>
                )}
              </dl>
              <p className="mt-3 text-xs leading-6 text-muted">اگر مطمئن نیستید این قطعه به دستگاه شما می‌خورد، پیش از خرید مدل دستگاه را به ما بگویید.</p>
            </section>
          )}
        </div>
      </article>

      {paragraphs.length > 0 && (
        <section aria-labelledby="description-heading" className="mt-8 max-w-3xl">
          <h2 id="description-heading" className="text-xl font-extrabold text-foreground">
            توضیحات
          </h2>
          <div className="mt-3 flex flex-col gap-3 leading-8 text-foreground/90">
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </section>
      )}

      <ReviewsSection productId={product.id} productPath={shopProductPath(slug)} reviews={reviews} />

      {related.length > 0 && (
        <section aria-labelledby="related-heading" className="mt-10">
          <h2 id="related-heading" className="mb-4 text-xl font-extrabold text-foreground">
            محصولات مشابه
          </h2>
          <ProductGrid products={related} />
        </section>
      )}
    </main>
  );
}

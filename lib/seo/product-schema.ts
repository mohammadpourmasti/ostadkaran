import type { PublicProduct } from "@/lib/shop/catalog";
import type { PublicReviews } from "@/lib/shop/reviews";
import { productImageUrl, shopCategoryPath, shopProductPath } from "@/lib/shop/config";
import { siteConfig } from "@/lib/site";

// schema.org Product + BreadcrumbList for a shop product page. Prices are in toman; schema.org expects an ISO
// currency, so the offer is stated in IRR (1 toman = 10 rial).
export function productJsonLd(product: PublicProduct, reviews?: PublicReviews): Record<string, unknown> {
  const url = `${siteConfig.url}${shopProductPath(product.slug)}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url,
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.short_description || product.description
      ? { description: (product.short_description || product.description || "").slice(0, 500) }
      : {}),
    ...(product.images.length ? { image: product.images.map((image) => productImageUrl(image.storage_path)) } : {}),
    ...(product.brands.length === 1 ? { brand: { "@type": "Brand", name: product.brands[0] } } : {}),
    ...(product.category ? { category: product.category.name } : {}),
    // Only REAL, approved reviews of this product, and only when there is at least one. Never invented or default numbers.
    ...(reviews && reviews.count > 0 && reviews.average !== null
      ? {
          aggregateRating: { "@type": "AggregateRating", ratingValue: String(reviews.average), reviewCount: String(reviews.count), bestRating: "5", worstRating: "1" },
          review: reviews.items.map((item) => ({
            "@type": "Review",
            reviewRating: { "@type": "Rating", ratingValue: String(item.rating), bestRating: "5", worstRating: "1" },
            author: { "@type": "Person", name: item.author },
            ...(item.created_at ? { datePublished: item.created_at.slice(0, 10) } : {}),
            reviewBody: item.body,
          })),
        }
      : {}),
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "IRR",
      price: String(product.price_toman * 10),
      availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: siteConfig.name, url: siteConfig.url },
    },
  };
}

export function productBreadcrumbJsonLd(product: PublicProduct): Record<string, unknown> {
  const items = [
    { name: "خانه", item: siteConfig.url },
    { name: "فروشگاه", item: `${siteConfig.url}/shop` },
    ...(product.category ? [{ name: product.category.name, item: `${siteConfig.url}${shopCategoryPath(product.category.slug)}` }] : []),
    { name: product.name, item: `${siteConfig.url}${shopProductPath(product.slug)}` },
  ];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((entry, index) => ({ "@type": "ListItem", position: index + 1, ...entry })),
  };
}

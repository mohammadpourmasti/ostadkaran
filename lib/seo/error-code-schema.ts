import { siteConfig } from "@/lib/site";

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

// BreadcrumbList for an error-code detail page. The names and links are the same ones the page's visible
// breadcrumb shows (صفحه اصلی / راهنمای کدهای خطا / device / code), and the URLs are the existing page URLs.
// No item may have an empty name: a blank error code falls back to the record's title, then to "کد خطا".
export function errorCodeBreadcrumbJsonLd(input: {
  categoryId: string;
  categoryTitle: string;
  errorCode: string;
  id: string;
  /** Optional record title, used as the last name only when the error code is blank. */
  title?: string | null;
}) {
  const trail = [
    { name: "صفحه اصلی", item: siteConfig.url },
    { name: "راهنمای کدهای خطا", item: `${siteConfig.url}/error-codes` },
    { name: clean(input.categoryTitle) || clean(input.categoryId) || "دستگاه", item: `${siteConfig.url}/error-codes/${input.categoryId}` },
    {
      name: clean(input.errorCode) || clean(input.title) || "کد خطا",
      item: `${siteConfig.url}/error-codes/${input.categoryId}/${input.id}`,
    },
  ];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      item: entry.item,
    })),
  };
}

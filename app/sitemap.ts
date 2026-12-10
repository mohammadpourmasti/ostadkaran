import type { MetadataRoute } from "next";
import { errorCodeCategories } from "@/data/error-codes/categories";
import { legalPages, legalUpdatedOn } from "@/data/legal";
import { getApprovedProblemPages, problemPath } from "@/data/service-problems";
import { servicePath, services } from "@/data/services";
import { countIndexableCodes, getProblemCodes } from "@/lib/error-codes/problem-codes";
import { getPublishedErrorCodes } from "@/lib/error-codes/queries";
import { isCategoryIndexable, isProblemPageIndexable, isPubliclyVisible } from "@/lib/error-codes/visibility";
import { getPublicCatalog, isShopPublic } from "@/lib/shop/catalog";
import { shopCategoryPath, shopProductPath } from "@/lib/shop/config";
import { siteConfig } from "@/lib/site";
import { contentDates } from "@/lib/site-dates";

// Re-evaluated at most every 5 minutes; the error-code entries come from the database.
export const revalidate = 300;

function latest(dates: (string | null)[]): Date | undefined {
  const times = dates.filter((d): d is string => Boolean(d)).map((d) => new Date(d).getTime()).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)) : undefined;
}

// Publication policy: the data layer (getPublishedErrorCodes) returns only rows with status "published", and
// isPubliclyVisible keeps those whose verification_level is "verified" or "partially_verified" (unverified
// rows never qualify). The hub, every category with enough such rows to be indexable, and every such row's detail
// page are listed, each URL once. If the database is unreachable the error-code entries are left out for
// this run rather than failing the whole sitemap.
async function errorCodeEntries(): Promise<MetadataRoute.Sitemap> {
  let rows;
  try {
    rows = await getPublishedErrorCodes();
  } catch {
    return [];
  }

  const eligible = rows.filter((row) => isPubliclyVisible(row.verification_level));

  // The hub is a real page on its own; list it once there is at least one published code behind it.
  if (eligible.length === 0) return [];

  const categoryEntries = errorCodeCategories.flatMap((category) => {
    const inCategory = eligible.filter((row) => row.appliance_category === category.id);
    // Same rule as the category page's robots: listed only when the page is indexable (enough public codes).
    if (!isCategoryIndexable(inCategory)) return [];
    return [
      {
        url: `${siteConfig.url}/error-codes/${category.id}`,
        lastModified: latest(inCategory.map((row) => row.updated_at)),
        changeFrequency: "monthly" as const,
        priority: 0.6,
      },
    ];
  });

  // Detail pages: only for categories that have a page, and each id is listed once.
  const categoryIds = new Set<string>(errorCodeCategories.map((category) => category.id));
  const seen = new Set<string>();
  const detailEntries: MetadataRoute.Sitemap = [];
  for (const row of eligible) {
    if (!categoryIds.has(row.appliance_category) || seen.has(row.id)) continue;
    seen.add(row.id);
    detailEntries.push({
      url: `${siteConfig.url}/error-codes/${row.appliance_category}/${row.id}`,
      lastModified: latest([row.updated_at]),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    });
  }

  return [
    {
      url: `${siteConfig.url}/error-codes`,
      lastModified: latest(eligible.map((row) => row.updated_at)),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    },
    ...categoryEntries,
    ...detailEntries,
  ];
}

// Problem pages: listed only when approved AND backed by enough public codes (same rule as the page's robots).
// Drafts and thin pages stay out; if the database is unreachable the page's code list is empty and it is left out.
async function problemEntries(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];
  for (const problem of getApprovedProblemPages()) {
    const codes = await getProblemCodes(problem);
    if (!isProblemPageIndexable(problem.status, countIndexableCodes(codes))) continue;
    entries.push({
      url: `${siteConfig.url}${problemPath(problem)}`,
      lastModified: new Date(problem.updatedAt),
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }
  return entries;
}

// Shop: only while the public shop is switched on. Products come from the same public read path as the pages
// (active products in active categories); categories are listed only when they have products (empty ones are noindex).
async function shopEntries(): Promise<MetadataRoute.Sitemap> {
  if (!isShopPublic()) return [];
  let catalog;
  try {
    catalog = await getPublicCatalog();
  } catch {
    return [];
  }
  const { categories, products } = catalog;
  if (products.length === 0) return [];

  return [
    {
      url: `${siteConfig.url}/shop`,
      lastModified: latest(products.map((product) => product.updated_at)),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    },
    ...categories.flatMap((category) => {
      const inCategory = products.filter((product) => product.category?.slug === category.slug);
      if (inCategory.length === 0) return [];
      return [
        {
          url: `${siteConfig.url}${shopCategoryPath(category.slug)}`,
          lastModified: latest([category.updated_at, ...inCategory.map((product) => product.updated_at)]),
          changeFrequency: "weekly" as const,
          priority: 0.6,
        },
      ];
    }),
    ...products.map((product) => ({
      url: `${siteConfig.url}${shopProductPath(product.slug)}`,
      lastModified: latest([product.updated_at]),
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}

// /repair-request is a form, not a landing page: it is noindex (see its metadata) and not listed here.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [
    {
      url: siteConfig.url,
      lastModified: contentDates.home,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteConfig.url}/services`,
      lastModified: contentDates.services,
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: `${siteConfig.url}/about/founder`,
      lastModified: contentDates.founder,
      changeFrequency: "yearly",
      priority: 0.5,
    },
    ...legalPages.map((page) => ({
      url: `${siteConfig.url}${page.href}`,
      lastModified: new Date(legalUpdatedOn),
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
    ...services.map((service) => ({
      url: `${siteConfig.url}${servicePath(service)}`,
      lastModified: contentDates.services,
      changeFrequency: "monthly" as const,
      priority: 0.9,
    })),
    ...(await problemEntries()),
    ...(await errorCodeEntries()),
    ...(await shopEntries()),
  ];
}

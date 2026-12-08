import "server-only";

import { cache } from "react";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * The public shop stays switched off until SHOP_PUBLIC_ENABLED=true is set on the server. Managers can build the
 * catalogue in the dashboard first; while it is off, every /shop page answers 404 and nothing is in the sitemap.
 */
export function isShopPublic(): boolean {
  return process.env.SHOP_PUBLIC_ENABLED === "true";
}

export type PublicCategory = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sort_order: number;
  updated_at: string;
};

export type PublicImage = { storage_path: string; alt: string | null; width: number; height: number; sort_order: number };

export type PublicProduct = {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  short_description: string | null;
  description: string | null;
  price_toman: number;
  stock: number;
  appliances: string[];
  brands: string[];
  updated_at: string;
  category: { slug: string; name: string } | null;
  images: PublicImage[];
};

const productColumns =
  "id, slug, sku, name, short_description, description, price_toman, stock, appliances, brands, updated_at, " +
  "category:shop_categories(slug, name, is_active), images:shop_product_images(storage_path, alt, width, height, sort_order)";

type ProductRow = Omit<PublicProduct, "category" | "price_toman"> & {
  price_toman: number | string;
  category: { slug: string; name: string; is_active: boolean } | null;
};

/**
 * The single public read path for the shop: only ACTIVE, non-archived products whose category (if any) is ACTIVE. A failed query
 * throws, so a database problem never looks like an empty shop (and is never cached as one).
 */
async function loadPublicCatalog(): Promise<{ categories: PublicCategory[]; products: PublicProduct[] }> {
  const supabase = createSupabaseAdminClient();

  const [categories, products] = await Promise.all([
    supabase
      .from("shop_categories")
      .select("id, slug, name, description, sort_order, updated_at")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("shop_products")
      .select(productColumns)
      .eq("is_active", true)
      .is("archived_at", null)
      .order("updated_at", { ascending: false }),
  ]);

  if (categories.error || products.error) {
    console.error("[shop] catalog_query_failed", categories.error?.message ?? products.error?.message);
    throw new Error("shop_catalog_query_failed");
  }

  const visible = ((products.data ?? []) as unknown as ProductRow[])
    .filter((row) => !row.category || row.category.is_active)
    .map((row) => ({
      ...row,
      price_toman: Number(row.price_toman),
      category: row.category ? { slug: row.category.slug, name: row.category.name } : null,
      images: [...(row.images ?? [])].sort((a, b) => a.sort_order - b.sort_order),
    }));

  return { categories: (categories.data ?? []) as PublicCategory[], products: visible };
}

// One catalogue read per render (page + generateMetadata + JSON-LD share it). 50 products fit easily in one query.
export const getPublicCatalog = cache(loadPublicCatalog);

export async function getPublicProduct(slug: string): Promise<PublicProduct | null> {
  const { products } = await getPublicCatalog();
  return products.find((product) => product.slug === slug) ?? null;
}

export async function getPublicCategory(slug: string): Promise<{ category: PublicCategory; products: PublicProduct[] } | null> {
  const { categories, products } = await getPublicCatalog();
  const category = categories.find((c) => c.slug === slug);
  if (!category) return null;
  return { category, products: products.filter((product) => product.category?.slug === slug) };
}

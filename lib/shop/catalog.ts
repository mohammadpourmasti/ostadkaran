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
  /** Current selling price (after the best active discount). */
  price_toman: number;
  /** Price before any discount; equal to price_toman when nothing applies. */
  list_price_toman: number;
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

type ProductRow = Omit<PublicProduct, "category" | "price_toman" | "list_price_toman"> & {
  price_toman: number | string;
  category: { slug: string; name: string; is_active: boolean } | null;
};

/**
 * The single public read path for the shop: only ACTIVE, non-archived products whose category (if any) is ACTIVE. A failed query
 * throws, so a database problem never looks like an empty shop (and is never cached as one).
 */
async function loadPublicCatalog(): Promise<{ categories: PublicCategory[]; products: PublicProduct[] }> {
  const supabase = createSupabaseAdminClient();

  // Release unpaid orders whose reservation ran out, so their stock is on sale again. Best effort: the function does
  // not exist until the orders migration is applied, and a failure must never hide the shop.
  try {
    await supabase.rpc("shop_expire_unpaid_orders");
  } catch {
    // ignored on purpose
  }

  const [categories, products, prices] = await Promise.all([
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
    // One SQL function decides every storefront price (discounts included), so the shop, the cart and checkout agree.
    supabase.rpc("shop_public_prices"),
  ]);

  if (categories.error || products.error) {
    console.error("[shop] catalog_query_failed", categories.error?.message ?? products.error?.message);
    throw new Error("shop_catalog_query_failed");
  }

  // Until the orders/discounts migration is applied the function does not exist: show list prices instead of failing.
  const priceMissing = prices.error?.code === "PGRST202" || prices.error?.code === "42883";
  if (prices.error && !priceMissing) {
    console.error("[shop] price_query_failed", prices.error.message);
    throw new Error("shop_catalog_query_failed");
  }
  const effective = new Map(
    ((prices.data ?? []) as { product_id: string; price_toman: number | string }[]).map((row) => [row.product_id, Number(row.price_toman)]),
  );

  const visible = ((products.data ?? []) as unknown as ProductRow[])
    .filter((row) => !row.category || row.category.is_active)
    .map((row) => ({
      ...row,
      list_price_toman: Number(row.price_toman),
      price_toman: effective.get(row.id) ?? Number(row.price_toman),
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

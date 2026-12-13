// Shop constants and URL helpers. Pure; safe on server and client.

/** Supabase Storage bucket for product photos (public read, WebP only, 2 MB max; see the shop migration). */
export const PRODUCT_IMAGE_BUCKET = "product-images";

/** Same limits as the database functions. */
export const MAX_IMAGES_PER_PRODUCT = 8;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Longest side of an uploaded photo after the in-browser resize. */
export const MAX_IMAGE_EDGE = 1600;

/**
 * Public URL of a product photo. Built from the project URL so no request to Supabase is needed; next.config.ts
 * allows exactly this path for next/image.
 */
export function productImageUrl(storagePath: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/${storagePath}`;
}

export function shopProductPath(slug: string): string {
  return `/shop/product/${slug}`;
}

export function shopCategoryPath(slug: string): string {
  return `/shop/category/${slug}`;
}

/** Same rule as the database: lower-case latin letters and digits separated by single hyphens. */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

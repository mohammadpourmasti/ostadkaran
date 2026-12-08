import "server-only";

import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";

// Dashboard reads for the shop. Every call runs as the signed-in staff member; the database functions check the role.

export type AdminCategory = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  product_count: number;
  updated_at: string;
};

export type AdminProductRow = {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  category_name: string | null;
  price_toman: number;
  stock: number;
  is_active: boolean;
  archived_at: string | null;
  cover_path: string | null;
  image_count: number;
  updated_at: string;
};

export type AdminProductImage = {
  id: string;
  storage_path: string;
  alt: string | null;
  width: number;
  height: number;
  sort_order: number;
};

export type AdminProduct = {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  short_description: string | null;
  description: string | null;
  category_id: string | null;
  price_toman: number;
  stock: number;
  is_active: boolean;
  archived_at: string | null;
  appliances: string[];
  brands: string[];
  created_at: string;
  updated_at: string;
  images: AdminProductImage[];
};

export type ProductStatusFilter = "all" | "active" | "inactive" | "out_of_stock" | "archived";

/** True when the shop migration has not been applied yet (function missing). */
export function isMissingShopSchema(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

export type ShopResult<T> = { status: "ok"; data: T } | { status: "setup_required" };

export async function listAdminCategories(): Promise<ShopResult<AdminCategory[]>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_categories");
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_categories_query_failed");
  return { status: "ok", data: ((data ?? []) as AdminCategory[]).map((row) => ({ ...row, product_count: Number(row.product_count) })) };
}

export async function listAdminProducts(filters: {
  search: string;
  categoryId: string | null;
  status: ProductStatusFilter;
  page: number;
  pageSize: number;
}): Promise<ShopResult<{ rows: AdminProductRow[]; total: number }>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_products_v2", {
    p_search: filters.search || null,
    p_category: filters.categoryId,
    p_status: filters.status,
    p_limit: filters.pageSize,
    p_offset: (filters.page - 1) * filters.pageSize,
  });
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_products_query_failed");

  const rows = (data ?? []) as (AdminProductRow & { total_count: number })[];
  return {
    status: "ok",
    data: {
      rows: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        sku: row.sku,
        name: row.name,
        category_name: row.category_name,
        price_toman: Number(row.price_toman),
        stock: row.stock,
        is_active: row.is_active,
        archived_at: row.archived_at,
        cover_path: row.cover_path,
        image_count: row.image_count,
        updated_at: row.updated_at,
      })),
      total: rows.length ? Number(rows[0].total_count) : 0,
    },
  };
}

export async function getAdminProduct(id: string): Promise<ShopResult<AdminProduct | null>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_get_product", { p_id: id });
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_product_query_failed");
  if (!data) return { status: "ok", data: null };
  const product = data as AdminProduct;
  return { status: "ok", data: { ...product, archived_at: product.archived_at ?? null, price_toman: Number(product.price_toman) } };
}

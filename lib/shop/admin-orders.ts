import "server-only";

import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { isMissingShopSchema, type ShopResult } from "./admin-queries";
import { normaliseOrder, type AdminOrder, type AdminOrderRow } from "./orders";

// Dashboard reads for orders, discounts, coupons and settings. Every call runs as the signed-in manager; the database
// functions check the role (manager only).

export type AdminDiscount = {
  id: string;
  name: string;
  product_id: string | null;
  product_name: string | null;
  category_id: string | null;
  category_name: string | null;
  kind: "percent" | "fixed";
  value: number;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
  running: boolean;
};

export type AdminCoupon = {
  id: string;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  max_discount_toman: number | null;
  min_cart_toman: number;
  max_uses: number | null;
  max_uses_per_customer: number | null;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
  used_count: number;
};

export type AdminSettings = {
  shipping_cost_toman: number;
  free_shipping_from_toman: number | null;
  online_reservation_minutes: number;
  manual_payment_enabled: boolean;
  manual_reservation_hours: number;
  payment_instructions: string | null;
};

const num = (value: unknown) => Number(value);
const numOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export async function listAdminOrders(filters: {
  status: string;
  search: string;
  page: number;
  pageSize: number;
}): Promise<ShopResult<{ rows: AdminOrderRow[]; total: number }>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_orders", {
    p_status: filters.status,
    p_search: filters.search || null,
    p_limit: filters.pageSize,
    p_offset: (filters.page - 1) * filters.pageSize,
  });
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_orders_query_failed");
  const rows = (data ?? []) as (AdminOrderRow & { total_count: number })[];
  return {
    status: "ok",
    data: {
      rows: rows.map((row) => ({
        id: row.id,
        order_number: num(row.order_number),
        status: row.status,
        recipient_name: row.recipient_name,
        recipient_phone: row.recipient_phone,
        total_toman: num(row.total_toman),
        created_at: row.created_at,
        item_count: num(row.item_count),
      })),
      total: rows.length ? num(rows[0].total_count) : 0,
    },
  };
}

export async function getAdminOrder(id: string): Promise<ShopResult<AdminOrder | null>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_get_order", { p_id: id });
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_order_query_failed");
  return { status: "ok", data: data ? normaliseOrder(data as AdminOrder) : null };
}

export async function listAdminDiscounts(): Promise<ShopResult<AdminDiscount[]>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_discounts");
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_discounts_query_failed");
  return { status: "ok", data: ((data ?? []) as AdminDiscount[]).map((row) => ({ ...row, value: num(row.value) })) };
}

export async function listAdminCoupons(): Promise<ShopResult<AdminCoupon[]>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_coupons");
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error) throw new Error("shop_coupons_query_failed");
  return {
    status: "ok",
    data: ((data ?? []) as AdminCoupon[]).map((row) => ({
      ...row,
      value: num(row.value),
      max_discount_toman: numOrNull(row.max_discount_toman),
      min_cart_toman: num(row.min_cart_toman),
      used_count: num(row.used_count),
    })),
  };
}

export async function getAdminSettings(): Promise<ShopResult<AdminSettings>> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_get_settings");
  if (isMissingShopSchema(error)) return { status: "setup_required" };
  if (error || !data) throw new Error("shop_settings_query_failed");
  const row = data as AdminSettings;
  return {
    status: "ok",
    data: {
      ...row,
      shipping_cost_toman: num(row.shipping_cost_toman),
      free_shipping_from_toman: numOrNull(row.free_shipping_from_toman),
    },
  };
}

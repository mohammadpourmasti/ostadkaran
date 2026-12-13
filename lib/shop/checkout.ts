import "server-only";

import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";

/** What the database computed for the signed-in customer's cart (customer_checkout_preview). */
export type CheckoutLine = {
  product_id: string;
  slug: string | null;
  name: string;
  cover_path: string | null;
  list_price_toman: number;
  unit_price_toman: number;
  quantity: number;
  available_quantity: number;
  ok: boolean;
  line_total_toman: number;
};

export type CheckoutPreview = {
  lines: CheckoutLine[];
  subtotal_toman: number;
  coupon_code: string | null;
  coupon_discount_toman: number;
  coupon_problem: string | null;
  shipping_toman: number;
  total_toman: number;
  problem_lines: number;
  free_shipping_from_toman: number | null;
  manual_payment_enabled: boolean;
};

function normalise(raw: CheckoutPreview): CheckoutPreview {
  const n = (value: unknown) => Number(value);
  return {
    ...raw,
    subtotal_toman: n(raw.subtotal_toman),
    coupon_discount_toman: n(raw.coupon_discount_toman),
    shipping_toman: n(raw.shipping_toman),
    total_toman: n(raw.total_toman),
    problem_lines: n(raw.problem_lines),
    free_shipping_from_toman: raw.free_shipping_from_toman === null ? null : n(raw.free_shipping_from_toman),
    lines: (raw.lines ?? []).map((line) => ({
      ...line,
      list_price_toman: n(line.list_price_toman),
      unit_price_toman: n(line.unit_price_toman),
      quantity: n(line.quantity),
      available_quantity: n(line.available_quantity),
      line_total_toman: n(line.line_total_toman),
    })),
  };
}

/** Prices the cart as the customer (the database decides every number). Throws on a database error. */
export async function loadCheckoutPreview(coupon: string): Promise<CheckoutPreview> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_checkout_preview", { p_coupon: coupon.trim() || null });
  if (error || !data) throw new Error("checkout_preview_failed");
  return normalise(data as CheckoutPreview);
}

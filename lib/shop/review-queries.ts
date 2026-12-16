import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { NO_REVIEWS, normaliseReviews, type PublicReviews } from "./reviews";

/**
 * Approved reviews of one product, read with the server key through one SQL function that never returns a phone number,
 * a full name or a user id. Reviews are an extra: before the migration is applied, or if the read fails, the product page
 * still renders (without reviews) and nothing is cached as a failure beyond the page's normal revalidation.
 */
export async function getPublicReviews(productId: string): Promise<PublicReviews> {
  try {
    const { data, error } = await createSupabaseAdminClient().rpc("shop_public_reviews", { p_product_id: productId, p_limit: 20 });
    if (error) {
      if (error.code !== "PGRST202" && error.code !== "42883") console.error("[shop] reviews_query_failed", error.code);
      return NO_REVIEWS;
    }
    return normaliseReviews(data);
  } catch {
    return NO_REVIEWS;
  }
}

export type AdminReviewRow = {
  id: string;
  product_id: string;
  product_name: string;
  product_slug: string;
  rating: number;
  body: string;
  status: "pending" | "approved" | "rejected";
  author: string;
  created_at: string;
  total_count: number;
};

export type ReviewStatusFilter = "pending" | "approved" | "rejected" | "all";

export async function listAdminReviews(
  status: ReviewStatusFilter,
  page: number,
  pageSize: number,
): Promise<{ status: "ok"; rows: AdminReviewRow[]; total: number } | { status: "setup_required" }> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_list_reviews", {
    p_status: status,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01") return { status: "setup_required" };
    throw new Error("admin_reviews_query_failed");
  }
  const rows = ((data ?? []) as (AdminReviewRow & { total_count: number | string })[]).map((row) => ({
    ...row,
    rating: Number(row.rating),
    total_count: Number(row.total_count),
  }));
  return { status: "ok", rows, total: rows[0]?.total_count ?? 0 };
}

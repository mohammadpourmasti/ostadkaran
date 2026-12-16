"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { isShopPublic } from "@/lib/shop/catalog";
import { parseReviewInput, type ReviewState } from "@/lib/shop/reviews";
import { UUID } from "@/lib/shop/validation";

/*
 * Customer reviews. The browser sends only the product id, a rating and the text. Whether this customer really received
 * the product is decided inside the database (customer_submit_review), never by the browser. A new review waits for a
 * manager's approval before the public can see it.
 */

export type ReviewStateResult =
  | { status: "ok"; review: ReviewState }
  | { status: "anonymous" }
  | { status: "unavailable" };

function describeError(error: { code?: string; message?: string }): string {
  const text = error.message ?? "";
  if (text.includes("not_purchased")) return "فقط کسی که این محصول را تحویل گرفته است می‌تواند نظر بدهد.";
  if (text.includes("already_reviewed") || error.code === "23505") return "برای این محصول قبلاً نظر ثبت کرده‌اید.";
  if (text.includes("invalid_rating")) return "امتیاز را از ۱ تا ۵ انتخاب کنید.";
  if (text.includes("invalid_body")) return "متن نظر معتبر نیست.";
  if (text.includes("staff_cannot_be_customer")) return "با حساب مدیریت نمی‌توان نظر داد.";
  return "ثبت نظر انجام نشد. دوباره تلاش کنید.";
}

async function limited(key: string, limit: number): Promise<boolean> {
  const ip = getTrustedClientIp(await headers());
  return ip ? !takeRateLimit(`${key}:${ip}`, limit, 60_000) : false;
}

/** Called by the product page after it loads: it is cached for everyone, so what THIS visitor may do is asked separately. */
export async function loadReviewStateAction(productId: string): Promise<ReviewStateResult> {
  if (!isShopPublic() || !UUID.test(productId)) return { status: "unavailable" };
  if (await limited("review-state", 60)) return { status: "unavailable" };
  const session = await getCustomerSession();
  if (session.status === "anonymous") return { status: "anonymous" };
  if (session.status !== "customer") return { status: "unavailable" };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_review_state", { p_product_id: productId });
  if (error || !data) return { status: "unavailable" };
  return { status: "ok", review: data as ReviewState };
}

export async function submitReviewAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  if (!isShopPublic()) return { status: "error", message: "فروشگاه هنوز باز نشده است." };
  const productId = String(formData.get("productId") ?? "");
  if (!UUID.test(productId)) return { status: "error", message: "محصول نامعتبر است." };

  const session = await getCustomerSession();
  if (session.status !== "customer") return { status: "error", message: "برای ثبت نظر وارد حساب مشتری شوید." };
  if (await limited("review-submit", 10)) return { status: "error", message: "درخواست‌ها زیاد است؛ چند لحظه بعد دوباره تلاش کنید." };

  const parsed = parseReviewInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("customer_submit_review", {
    p_product_id: productId,
    p_rating: parsed.value.rating,
    p_body: parsed.value.body,
  });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath("/admin/shop/reviews");
  return { status: "success", message: "نظر شما ثبت شد و بعد از تأیید مدیر در سایت نمایش داده می‌شود.", nonce: Date.now() };
}

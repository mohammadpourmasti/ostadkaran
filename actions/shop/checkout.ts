"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { isShopPublic } from "@/lib/shop/catalog";
import { loadCheckoutPreview, type CheckoutPreview } from "@/lib/shop/checkout";
import { normalizeCouponCode } from "@/lib/shop/format";
import { COUPON_PROBLEMS } from "@/lib/shop/orders";
import { UUID } from "@/lib/shop/validation";

/*
 * Checkout. The browser sends only the chosen address id, the coupon text and the total it saw. Every number is computed
 * again inside the database (customer_place_order): prices, discounts, shipping, stock, coupon limits. If anything
 * changed, nothing is written and the customer is asked to confirm the new total.
 */

export type PreviewState = { status: "ok"; preview: CheckoutPreview } | { status: "error"; message: string };
export type PlaceOrderState = ActionState & { preview?: CheckoutPreview };

const NOT_READY = "فروشگاه هنوز باز نشده است.";
const NOT_SIGNED_IN = "برای تکمیل خرید وارد حساب مشتری شوید.";

async function requireCustomer(): Promise<string | null> {
  const session = await getCustomerSession();
  return session.status === "customer" ? null : NOT_SIGNED_IN;
}

async function limited(key: string, limit: number): Promise<boolean> {
  const ip = getTrustedClientIp(await headers());
  return ip ? !takeRateLimit(`${key}:${ip}`, limit, 60_000) : false;
}

export async function previewCheckoutAction(coupon: string): Promise<PreviewState> {
  if (!isShopPublic()) return { status: "error", message: NOT_READY };
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };
  coupon = normalizeCouponCode(coupon);
  if (coupon.length > 40) return { status: "error", message: "کد تخفیف بیش از حد طولانی است." };
  if (await limited("checkout-preview", 60)) return { status: "error", message: "درخواست‌ها زیاد است؛ چند لحظه بعد دوباره تلاش کنید." };

  try {
    return { status: "ok", preview: await loadCheckoutPreview(coupon) };
  } catch {
    return { status: "error", message: "محاسبهٔ سبد انجام نشد. دوباره تلاش کنید." };
  }
}

function describePlaceError(error: { message?: string; details?: string | null }): string {
  const text = error.message ?? "";
  if (text.includes("cart_empty")) return "سبد خرید خالی است.";
  if (text.includes("cart_has_problems")) return "موجودی یا وضعیت بعضی کالاها تغییر کرده است؛ به سبد خرید برگردید و آن را هماهنگ کنید.";
  if (text.includes("address_not_found")) return "نشانی انتخاب‌شده پیدا نشد.";
  if (text.includes("payment_method_unavailable")) return "ثبت سفارش فعلاً ممکن نیست. با ما تماس بگیرید.";
  if (text.includes("coupon_invalid")) return COUPON_PROBLEMS[error.details ?? ""] ?? COUPON_PROBLEMS.coupon_invalid;
  if (text.includes("total_changed")) return "قیمت یا هزینهٔ ارسال تغییر کرده است. مبلغ جدید را بررسی و دوباره ثبت کنید.";
  return "ثبت سفارش انجام نشد. دوباره تلاش کنید.";
}

export async function placeOrderAction(addressId: string, coupon: string, expectedTotal: number): Promise<PlaceOrderState> {
  if (!isShopPublic()) return { status: "error", message: NOT_READY };
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };
  coupon = normalizeCouponCode(coupon);
  if (!UUID.test(addressId)) return { status: "error", message: "نشانی ارسال را انتخاب کنید." };
  if (!Number.isSafeInteger(expectedTotal) || expectedTotal < 1 || coupon.length > 40) return { status: "error", message: "درخواست نامعتبر است." };
  if (await limited("place-order", 10)) return { status: "error", message: "درخواست‌ها زیاد است؛ چند لحظه بعد دوباره تلاش کنید." };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_place_order", {
    p_address_id: addressId,
    p_coupon: coupon.trim() || null,
    p_expected_total: expectedTotal,
  });

  if (error || typeof data !== "string") {
    const failure: { message?: string; details?: string | null } = error ?? {};
    let preview: CheckoutPreview | undefined;
    // After a changed total, hand back the fresh numbers so the customer can confirm them.
    if ((failure.message ?? "").includes("total_changed") || (failure.message ?? "").includes("cart_has_problems")) {
      try {
        preview = await loadCheckoutPreview(coupon);
      } catch {
        preview = undefined;
      }
    }
    return { status: "error", message: describePlaceError(failure), preview };
  }

  revalidatePath("/shop/cart");
  revalidatePath("/account/orders");
  // Placing an order reserves stock: the cached shop pages must not keep showing the old stock.
  revalidatePath("/shop", "layout");
  redirect(`/account/orders/${data}?placed=1`);
}

export async function cancelOrderAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ سفارش نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("customer_cancel_order", { p_id: id });
  if (error) {
    const text = error.message ?? "";
    if (text.includes("order_not_cancellable")) return { status: "error", message: "این سفارش دیگر قابل لغو نیست. با ما تماس بگیرید." };
    if (text.includes("order_not_found")) return { status: "error", message: "سفارش پیدا نشد." };
    return { status: "error", message: "لغو سفارش انجام نشد. دوباره تلاش کنید." };
  }

  revalidatePath("/account/orders");
  revalidatePath(`/account/orders/${id}`);
  // Cancelling puts the stock back on sale.
  revalidatePath("/shop", "layout");
  return { status: "success", message: "سفارش لغو شد.", nonce: Date.now() };
}

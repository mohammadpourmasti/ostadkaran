"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { maskPhone, normalizeIranMobile } from "@/lib/admin/phone";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { parseOtp, safeNextPath, toE164Iran } from "@/lib/customer/validation";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { claimOnce, releaseClaim, takeRateLimit } from "@/lib/security/rate-limit";
import { readGuestCart } from "@/lib/shop/cart";
import { isShopPublic } from "@/lib/shop/catalog";
import { GUEST_CART_COOKIE } from "@/lib/shop/guest-cart";

/*
 * Customer sign-in with phone + SMS code. Supabase Auth creates, expires and verifies the code and keeps its own rate
 * limits (per number, per IP, per project); the code is delivered by our Send SMS hook (app/api/auth/sms-hook).
 * These actions add a first line of defence (per IP and per number, in this process) and never reveal whether a
 * number already has an account. Staff sign-in (/admin/login, email) is a separate flow and is not affected.
 */

export type OtpState =
  | { step: "phone"; error?: string }
  | { step: "code"; phone: string; resendAt: number; error?: string; notice?: string };

/** Must match Supabase's own minimum interval between codes for one number (default 60 s). */
const RESEND_SECONDS = 60;

async function clientIp(): Promise<string | null> {
  return getTrustedClientIp(await headers());
}

function describeSendError(error: { code?: string; status?: number; message?: string }): string {
  const code = error.code ?? "";
  if (code === "over_sms_send_rate_limit" || code === "over_request_rate_limit" || error.status === 429) {
    return "تعداد درخواست کد زیاد بوده است؛ کمی بعد دوباره تلاش کنید.";
  }
  if (code === "phone_provider_disabled" || code === "sms_send_failed" || code === "hook_timeout" || code === "unexpected_failure") {
    return "ارسال پیامک الان ممکن نشد. چند دقیقه بعد دوباره تلاش کنید یا با ما تماس بگیرید.";
  }
  if (code === "signup_disabled") return "ثبت‌نام با شماره موبایل فعلاً بسته است.";
  return "ارسال کد انجام نشد. دوباره تلاش کنید.";
}

export async function requestOtpAction(_previous: OtpState, formData: FormData): Promise<OtpState> {
  if (!isShopPublic()) return { step: "phone", error: "فروشگاه هنوز باز نشده است." };
  const phone = normalizeIranMobile(String(formData.get("phone") ?? ""));
  if (!phone) return { step: "phone", error: "شمارهٔ موبایل معتبر نیست (مثلاً ۰۹۱۲۳۴۵۶۷۸۹)." };

  // One request per number per resend window, checked first so double-clicks do not use up the hourly budget.
  if (!claimOnce(`otp-cooldown:${phone}`, RESEND_SECONDS * 1000)) {
    return { step: "code", phone, resendAt: Date.now() + RESEND_SECONDS * 1000, notice: "کد قبلاً فرستاده شده است؛ پیامک‌ها را بررسی کنید." };
  }
  const ip = await clientIp();
  if (ip && !takeRateLimit(`otp-send-ip:${ip}`, 5, 10 * 60_000)) {
    releaseClaim(`otp-cooldown:${phone}`);
    return { step: "phone", error: "تعداد درخواست کد از این اتصال زیاد بوده است؛ ۱۰ دقیقه بعد تلاش کنید." };
  }
  if (!takeRateLimit(`otp-send-phone:${phone}`, 3, 15 * 60_000)) {
    releaseClaim(`otp-cooldown:${phone}`);
    return { step: "phone", error: "برای این شماره چند بار کد خواسته شده است؛ ۱۵ دقیقه بعد دوباره تلاش کنید." };
  }

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.auth.signInWithOtp({ phone: toE164Iran(phone), options: { channel: "sms", shouldCreateUser: true } });
  if (error) {
    releaseClaim(`otp-cooldown:${phone}`);
    console.info("[customer-auth] otp_send_failed", { to: maskPhone(phone), code: error.code ?? error.status });
    return { step: "phone", error: describeSendError(error) };
  }

  return { step: "code", phone, resendAt: Date.now() + RESEND_SECONDS * 1000 };
}

export async function verifyOtpAction(_previous: OtpState, formData: FormData): Promise<OtpState> {
  const phone = normalizeIranMobile(String(formData.get("phone") ?? ""));
  const resendAt = Number(formData.get("resendAt")) || Date.now();
  if (!isShopPublic()) return { step: "phone", error: "فروشگاه هنوز باز نشده است." };
  if (!phone) return { step: "phone", error: "شماره را دوباره وارد کنید." };

  const code = parseOtp(String(formData.get("code") ?? ""));
  if (!code) return { step: "code", phone, resendAt, error: "کد ۶ رقمی پیامک‌شده را وارد کنید." };

  const ip = await clientIp();
  if (ip && !takeRateLimit(`otp-verify-ip:${ip}`, 20, 10 * 60_000)) {
    return { step: "code", phone, resendAt, error: "تلاش‌ها زیاد بوده است؛ ۱۰ دقیقه بعد دوباره تلاش کنید." };
  }
  // 5 wrong codes per number per 15 minutes, then a new code is needed (Supabase also limits verification per IP).
  if (!takeRateLimit(`otp-verify-phone:${phone}`, 5, 15 * 60_000)) {
    return { step: "phone", error: "کد چند بار اشتباه وارد شد. ۱۵ دقیقه بعد کد تازه بخواهید." };
  }

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.auth.verifyOtp({ phone: toE164Iran(phone), token: code, type: "sms" });
  if (error) {
    const limited = error.status === 429 || error.code === "over_request_rate_limit";
    const expired = error.code === "otp_expired";
    return {
      step: "code",
      phone,
      resendAt,
      error: limited
        ? "تلاش‌ها زیاد بوده است؛ چند دقیقه بعد دوباره تلاش کنید."
        : expired
          ? "کد اشتباه یا منقضی است؛ دوباره بررسی کنید یا کد تازه بخواهید."
          : "کد درست نیست. دوباره بررسی کنید.",
    };
  }

  // Signed in. Create the customer profile (the database refuses staff accounts and accounts without a phone).
  const { error: profileError } = await supabase.rpc("customer_ensure_profile", { p_full_name: null });
  if (profileError) {
    await supabase.auth.signOut();
    const staff = (profileError.message ?? "").includes("staff_cannot_be_customer");
    return {
      step: "phone",
      error: staff
        ? "این شماره به حساب کارکنان وصل است؛ برای خرید از شمارهٔ دیگری استفاده کنید."
        : "ساخت حساب انجام نشد. دوباره تلاش کنید.",
    };
  }

  // Move the guest cart into the account (the database re-checks every product), then forget the cookie.
  const guest = await readGuestCart();
  if (guest.length > 0) {
    const { error: mergeError } = await supabase.rpc("customer_cart_merge", {
      p_items: guest.map((line) => ({ product_id: line.productId, quantity: line.quantity })),
    });
    // Keep the guest cart when the merge failed, so nothing the customer picked is lost (it merges at the next sign-in).
    if (mergeError) console.error("[customer-auth] cart_merge_failed", { code: mergeError.code });
    else (await cookies()).delete(GUEST_CART_COOKIE);
  }

  redirect(safeNextPath(formData.get("next")));
}

export async function signOutCustomerAction() {
  const supabase = await createSupabaseSessionClient();
  await supabase.auth.signOut();
  redirect("/shop");
}

// Customer-side validation (phone sign-in, profile, shipping addresses). Pure; safe on server and client.
// The database repeats every rule (CHECK constraints in 20261207140000_shop_customers_cart.sql).

import { normalizeIranMobile } from "@/lib/admin/phone";
import { normalizePersianText, toLatinNumber } from "@/lib/shop/format";

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

/** 09123456789 -> +989123456789 (the format Supabase Auth expects for phone sign-in). */
export function toE164Iran(local: string): string {
  return `+98${local.slice(1)}`;
}

/** "989123456789" / "+989123456789" (as Supabase stores it) -> "09123456789", or null. */
export function fromAuthPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  return normalizeIranMobile(phone.startsWith("+") ? phone : `+${phone}`);
}

/** 09123456789 -> "۰۹۱۲ ۳۴۵ ۶۷۸۹" for display. */
export function formatMobile(local: string): string {
  const digits = local.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
}

/** A 6-digit SMS code, accepting Persian/Arabic digits and stray spaces. */
export function parseOtp(input: string): string | null {
  const digits = toLatinNumber(input);
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * Iranian postal code (کد پستی ده‌رقمی): 10 digits; the first five use no 0 or 2 and the 5th is not 5; the last five
 * use no 2; not four equal leading digits. Same rule as public.shop_is_postal_code().
 */
export function isIranPostalCode(value: string): boolean {
  return /^[13-9]{4}[1346-9][013-9]{5}$/.test(value) && !/^(\d)\1{3}/.test(value);
}

export type AddressInput = {
  id: string | null;
  label: string;
  recipientName: string;
  recipientPhone: string;
  province: string;
  city: string;
  addressLine: string;
  postalCode: string;
  isDefault: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? normalizePersianText(value).replace(/\s+/g, " ").trim() : "";
}

export function parseAddressInput(formData: FormData): Parsed<AddressInput> {
  const rawId = text(formData, "id");
  if (rawId && !UUID.test(rawId)) return { ok: false, message: "شناسهٔ نشانی نامعتبر است." };

  const label = text(formData, "label");
  const recipientName = text(formData, "recipientName");
  const recipientPhone = normalizeIranMobile(text(formData, "recipientPhone"));
  const province = text(formData, "province");
  const city = text(formData, "city");
  const addressLine = text(formData, "addressLine");
  const postalCode = toLatinNumber(text(formData, "postalCode")).replace(/[\s-]/g, "");

  if (label.length > 40) return { ok: false, message: "عنوان نشانی حداکثر ۴۰ نویسه است." };
  if (recipientName.length < 2 || recipientName.length > 80) return { ok: false, message: "نام گیرنده باید بین ۲ تا ۸۰ نویسه باشد." };
  if (!recipientPhone) return { ok: false, message: "شمارهٔ موبایل گیرنده معتبر نیست (مثلاً ۰۹۱۲۳۴۵۶۷۸۹)." };
  if (province.length < 2 || province.length > 40) return { ok: false, message: "استان را وارد کنید." };
  if (city.length < 2 || city.length > 60) return { ok: false, message: "شهر را وارد کنید." };
  if (addressLine.length < 10 || addressLine.length > 300) {
    return { ok: false, message: "نشانی کامل (خیابان، کوچه، پلاک، واحد) بین ۱۰ تا ۳۰۰ نویسه باشد." };
  }
  if (!/^\d{10}$/.test(postalCode)) return { ok: false, message: "کد پستی باید ۱۰ رقم باشد." };
  if (!isIranPostalCode(postalCode)) return { ok: false, message: "این کد پستی معتبر نیست؛ آن را از روی قبض یا سامانهٔ پست بررسی کنید." };

  return {
    ok: true,
    value: {
      id: rawId || null,
      label,
      recipientName,
      recipientPhone,
      province,
      city,
      addressLine,
      postalCode,
      isDefault: formData.get("isDefault") === "on",
    },
  };
}

/** Only same-site paths under the shop or the account area may be a post-login destination. */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/account";
  if (!/^\/(shop|account)(\/[A-Za-z0-9\-_/]*)?(\?[A-Za-z0-9=&\-_%]*)?$/.test(value) || value.includes("//")) return "/account";
  if (value.startsWith("/account/login")) return "/account";
  return value;
}

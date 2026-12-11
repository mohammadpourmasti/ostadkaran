// Form parsing for the shop admin. Pure; the database functions repeat every rule.

import { isSpecialty } from "@/lib/admin/specialties";
import { confirmedBrands } from "@/data/brands";
import { SLUG_PATTERN } from "./config";
import { normalizeCouponCode, normalizePersianText, toLatinNumber } from "./format";

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

export type CategoryInput = {
  id: string | null;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
};

export type ProductInput = {
  id: string | null;
  slug: string;
  sku: string;
  name: string;
  shortDescription: string;
  description: string;
  categoryId: string | null;
  priceToman: number;
  stock: number;
  isActive: boolean;
  appliances: string[];
  brands: string[];
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKU = /^[A-Za-z0-9._-]{1,40}$/;
const brandNames = new Set(confirmedBrands.map((brand) => brand.name));

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? normalizePersianText(value) : "";
}

function optionalId(formData: FormData, name: string): string | null | undefined {
  const value = field(formData, name).trim();
  if (!value) return null;
  return UUID.test(value) ? value : undefined;
}

function wholeNumber(raw: string): number | null {
  const latin = toLatinNumber(raw);
  if (!/^\d{1,11}$/.test(latin)) return null;
  return Number.parseInt(latin, 10);
}

function slugProblem(slug: string): string | null {
  if (slug.length < 2 || slug.length > 80 || !SLUG_PATTERN.test(slug)) {
    return "نامک فقط حروف کوچک انگلیسی، عدد و خط تیره (مثلاً door-gasket) و بین ۲ تا ۸۰ نویسه باشد.";
  }
  return null;
}

export function parseCategoryInput(formData: FormData): Parsed<CategoryInput> {
  const id = optionalId(formData, "id");
  if (id === undefined) return { ok: false, message: "شناسهٔ دسته نامعتبر است." };

  const slug = field(formData, "slug").trim().toLowerCase();
  const name = field(formData, "name").replace(/\s+/g, " ").trim();
  const description = field(formData, "description").trim();
  const sortOrder = wholeNumber(field(formData, "sortOrder") || "0");

  const slugError = slugProblem(slug);
  if (slugError) return { ok: false, message: slugError };
  if (name.length < 2 || name.length > 80) return { ok: false, message: "نام دسته باید بین ۲ تا ۸۰ نویسه باشد." };
  if (description.length > 1000) return { ok: false, message: "توضیح دسته حداکثر ۱۰۰۰ نویسه است." };
  if (sortOrder === null || sortOrder > 9999) return { ok: false, message: "ترتیب نمایش عددی بین ۰ تا ۹۹۹۹ باشد." };

  return { ok: true, value: { id, slug, name, description, sortOrder, isActive: formData.get("isActive") === "on" } };
}

export function parseProductInput(formData: FormData): Parsed<ProductInput> {
  const id = optionalId(formData, "id");
  if (id === undefined) return { ok: false, message: "شناسهٔ محصول نامعتبر است." };
  const categoryId = optionalId(formData, "categoryId");
  if (categoryId === undefined) return { ok: false, message: "دسته‌بندی انتخاب‌شده معتبر نیست." };

  const name = field(formData, "name").replace(/\s+/g, " ").trim();
  const slug = field(formData, "slug").trim().toLowerCase();
  const sku = field(formData, "sku").trim();
  const shortDescription = field(formData, "shortDescription").trim();
  const description = field(formData, "description").trim();
  const priceToman = wholeNumber(field(formData, "price"));
  const stock = wholeNumber(field(formData, "stock") || "0");
  const appliances = [...new Set(formData.getAll("appliances").filter((v): v is string => typeof v === "string"))];
  const brands = [...new Set(formData.getAll("brands").filter((v): v is string => typeof v === "string"))];

  if (name.length < 2 || name.length > 120) return { ok: false, message: "نام محصول باید بین ۲ تا ۱۲۰ نویسه باشد." };
  const slugError = slugProblem(slug);
  if (slugError) return { ok: false, message: slugError };
  if (sku && !SKU.test(sku)) return { ok: false, message: "کد کالا فقط حرف انگلیسی، عدد، نقطه، خط تیره و زیرخط (حداکثر ۴۰ نویسه) باشد." };
  if (shortDescription.length > 300) return { ok: false, message: "توضیح کوتاه حداکثر ۳۰۰ نویسه است." };
  if (description.length > 5000) return { ok: false, message: "توضیحات کامل حداکثر ۵۰۰۰ نویسه است." };
  if (priceToman === null || priceToman < 1 || priceToman > 10_000_000_000) {
    return { ok: false, message: "قیمت را به تومان و به‌صورت عدد صحیح وارد کنید (حداقل ۱ تومان)." };
  }
  if (stock === null || stock > 100_000) return { ok: false, message: "موجودی عددی بین ۰ تا ۱۰۰٬۰۰۰ باشد." };
  if (appliances.length > 8 || !appliances.every(isSpecialty)) return { ok: false, message: "لوازم سازگار انتخاب‌شده معتبر نیست." };
  if (brands.length > 12 || !brands.every((brand) => brandNames.has(brand))) return { ok: false, message: "برند انتخاب‌شده معتبر نیست." };

  return {
    ok: true,
    value: {
      id,
      slug,
      sku,
      name,
      shortDescription,
      description,
      categoryId,
      priceToman,
      stock,
      isActive: formData.get("isActive") === "on",
      appliances,
      brands,
    },
  };
}

// ---------- Discounts, coupons, settings (phase 3) ----------

export type DiscountInput = {
  id: string | null;
  name: string;
  productId: string | null;
  categoryId: string | null;
  kind: "percent" | "fixed";
  value: number;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
};

export type CouponInput = {
  id: string | null;
  code: string;
  kind: "percent" | "fixed";
  value: number;
  maxDiscount: number | null;
  minCart: number;
  maxUses: number | null;
  maxPerCustomer: number | null;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
};

export type SettingsInput = {
  shipping: number;
  freeFrom: number | null;
  onlineMinutes: number;
  manualEnabled: boolean;
  manualHours: number;
  instructions: string;
};

/** yyyy-mm-dd from an <input type="date">; empty means "no limit". undefined = malformed. */
function optionalDate(formData: FormData, name: string): string | null | undefined {
  const raw = field(formData, name).trim();
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
  const date = new Date(`${raw}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw ? undefined : raw;
}

function optionalNumber(formData: FormData, name: string): number | null | undefined {
  const raw = field(formData, name).trim();
  if (!raw) return null;
  return wholeNumber(raw) ?? undefined;
}

function discountKind(formData: FormData): "percent" | "fixed" | null {
  const kind = field(formData, "kind");
  return kind === "percent" || kind === "fixed" ? kind : null;
}

export function parseDiscountInput(formData: FormData): Parsed<DiscountInput> {
  const id = optionalId(formData, "id");
  if (id === undefined) return { ok: false, message: "شناسهٔ تخفیف نامعتبر است." };
  const name = field(formData, "name").replace(/\s+/g, " ").trim();
  const target = field(formData, "target");
  const productId = optionalId(formData, "productId");
  const categoryId = optionalId(formData, "categoryId");
  const kind = discountKind(formData);
  const value = wholeNumber(field(formData, "value"));
  const startsOn = optionalDate(formData, "startsOn");
  const endsOn = optionalDate(formData, "endsOn");

  if (name.length < 2 || name.length > 80) return { ok: false, message: "نام تخفیف باید بین ۲ تا ۸۰ نویسه باشد." };
  if (target !== "product" && target !== "category") return { ok: false, message: "مشخص کنید تخفیف برای محصول است یا دسته‌بندی." };
  if (productId === undefined || categoryId === undefined) return { ok: false, message: "محصول یا دستهٔ انتخاب‌شده معتبر نیست." };
  if (target === "product" && !productId) return { ok: false, message: "یک محصول انتخاب کنید." };
  if (target === "category" && !categoryId) return { ok: false, message: "یک دسته‌بندی انتخاب کنید." };
  if (!kind) return { ok: false, message: "نوع تخفیف را انتخاب کنید." };
  if (value === null || value < 1) return { ok: false, message: "مقدار تخفیف را به‌صورت عدد صحیح وارد کنید." };
  if (kind === "percent" && value > 90) return { ok: false, message: "تخفیف درصدی حداکثر ۹۰ درصد است." };
  if (startsOn === undefined || endsOn === undefined) return { ok: false, message: "تاریخ معتبر نیست." };
  if (startsOn && endsOn && startsOn > endsOn) return { ok: false, message: "تاریخ پایان باید بعد از تاریخ شروع باشد." };

  return {
    ok: true,
    value: {
      id,
      name,
      productId: target === "product" ? productId : null,
      categoryId: target === "category" ? categoryId : null,
      kind,
      value,
      startsOn,
      endsOn,
      isActive: formData.get("isActive") === "on",
    },
  };
}

export function parseCouponInput(formData: FormData): Parsed<CouponInput> {
  const id = optionalId(formData, "id");
  if (id === undefined) return { ok: false, message: "شناسهٔ کد نامعتبر است." };
  const code = normalizeCouponCode(field(formData, "code"));
  const kind = discountKind(formData);
  const value = wholeNumber(field(formData, "value"));
  const maxDiscount = optionalNumber(formData, "maxDiscount");
  const minCart = optionalNumber(formData, "minCart");
  const maxUses = optionalNumber(formData, "maxUses");
  const maxPerCustomer = optionalNumber(formData, "maxPerCustomer");
  const startsOn = optionalDate(formData, "startsOn");
  const endsOn = optionalDate(formData, "endsOn");

  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { ok: false, message: "کد فقط حروف انگلیسی، عدد، خط تیره و زیرخط (۳ تا ۳۰ نویسه) باشد." };
  if (!kind) return { ok: false, message: "نوع تخفیف را انتخاب کنید." };
  if (value === null || value < 1) return { ok: false, message: "مقدار تخفیف را به‌صورت عدد صحیح وارد کنید." };
  if (kind === "percent" && value > 90) return { ok: false, message: "تخفیف درصدی حداکثر ۹۰ درصد است." };
  if (maxDiscount === undefined || (maxDiscount !== null && maxDiscount < 1)) return { ok: false, message: "سقف تخفیف معتبر نیست." };
  if (minCart === undefined) return { ok: false, message: "حداقل مبلغ سبد معتبر نیست." };
  if (maxUses === undefined || (maxUses !== null && maxUses < 1)) return { ok: false, message: "سقف کل دفعات استفاده معتبر نیست." };
  if (maxPerCustomer === undefined || (maxPerCustomer !== null && maxPerCustomer < 1)) return { ok: false, message: "سقف استفاده برای هر مشتری معتبر نیست." };
  if (startsOn === undefined || endsOn === undefined) return { ok: false, message: "تاریخ معتبر نیست." };
  if (startsOn && endsOn && startsOn > endsOn) return { ok: false, message: "تاریخ پایان باید بعد از تاریخ شروع باشد." };

  return {
    ok: true,
    value: {
      id,
      code,
      kind,
      value,
      maxDiscount: kind === "percent" ? maxDiscount : null,
      minCart: minCart ?? 0,
      maxUses,
      maxPerCustomer,
      startsOn,
      endsOn,
      isActive: formData.get("isActive") === "on",
    },
  };
}

export function parseSettingsInput(formData: FormData): Parsed<SettingsInput> {
  const shipping = wholeNumber(field(formData, "shipping") || "0");
  const freeFrom = optionalNumber(formData, "freeFrom");
  const onlineMinutes = wholeNumber(field(formData, "onlineMinutes") || "30");
  const manualHours = wholeNumber(field(formData, "manualHours") || "24");
  const instructions = field(formData, "instructions").trim();

  if (shipping === null || shipping > 100_000_000) return { ok: false, message: "هزینهٔ ارسال را به تومان و به‌صورت عدد صحیح وارد کنید (۰ برای رایگان)." };
  if (freeFrom === undefined || (freeFrom !== null && freeFrom < 1)) return { ok: false, message: "حداقل مبلغ ارسال رایگان معتبر نیست (خالی = همیشه با هزینه)." };
  if (onlineMinutes === null || onlineMinutes < 10 || onlineMinutes > 1440) return { ok: false, message: "مدت رزرو پرداخت آنلاین بین ۱۰ تا ۱۴۴۰ دقیقه باشد." };
  if (manualHours === null || manualHours < 1 || manualHours > 168) return { ok: false, message: "مدت رزرو پرداخت دستی بین ۱ تا ۱۶۸ ساعت باشد." };
  if (instructions.length > 1000) return { ok: false, message: "راهنمای پرداخت حداکثر ۱۰۰۰ نویسه است." };

  return {
    ok: true,
    value: { shipping, freeFrom, onlineMinutes, manualEnabled: formData.get("manualEnabled") === "on", manualHours, instructions },
  };
}

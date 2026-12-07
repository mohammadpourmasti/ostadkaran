// Form parsing for the shop admin. Pure; the database functions repeat every rule.

import { isSpecialty } from "@/lib/admin/specialties";
import { confirmedBrands } from "@/data/brands";
import { SLUG_PATTERN } from "./config";
import { normalizePersianText, toLatinNumber } from "./format";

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

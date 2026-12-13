"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/admin/auth";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { MAX_IMAGE_EDGE, PRODUCT_IMAGE_BUCKET } from "@/lib/shop/config";
import { UUID, parseCategoryInput, parseProductInput } from "@/lib/shop/validation";

const NOT_MANAGER = "فقط مدیر می‌تواند فروشگاه را ویرایش کند.";

function describeShopError(error: { code?: string; message?: string; details?: string }): string {
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  if (text.includes("not_allowed") || text.includes("not_authorized")) return NOT_MANAGER;
  if (error.code === "23505") {
    if (text.includes("sku")) return "این کد کالا قبلاً برای محصول دیگری ثبت شده است.";
    return "این نامک قبلاً استفاده شده است؛ نامک دیگری انتخاب کنید.";
  }
  if (text.includes("invalid_slug")) return "نامک معتبر نیست.";
  if (text.includes("invalid_sku")) return "کد کالا معتبر نیست.";
  if (text.includes("invalid_name")) return "نام معتبر نیست.";
  if (text.includes("invalid_description")) return "توضیحات بیش از حد مجاز است.";
  if (text.includes("invalid_price")) return "قیمت معتبر نیست.";
  if (text.includes("invalid_stock")) return "موجودی معتبر نیست.";
  if (text.includes("invalid_appliances") || text.includes("invalid_brands")) return "لوازم یا برندهای سازگار معتبر نیستند.";
  // 23503 only for the category foreign key (a product saved into a category deleted at the same moment, or the
  // category delete racing a new product); any other foreign-key error keeps the generic message.
  if (text.includes("category_not_empty") || (error.code === "23503" && text.includes("shop_products_category_id_fkey"))) return "این دسته هنوز محصول دارد؛ اول محصولاتش را به دستهٔ دیگری ببرید.";
  if (text.includes("category_not_found")) return "دسته‌بندی پیدا نشد.";
  if (text.includes("product_limit")) return "فروشگاه حداکثر ۵۰ محصول فعال دارد؛ برای محصول تازه، یک محصول را بایگانی کنید.";
  if (text.includes("product_archived")) return "این محصول بایگانی شده است؛ اول آن را از بایگانی برگردانید.";
  if (text.includes("product_not_found")) return "محصول پیدا نشد.";
  if (text.includes("image_not_found")) return "عکس پیدا نشد.";
  if (text.includes("too_many_images")) return "هر محصول حداکثر ۸ عکس دارد.";
  if (text.includes("invalid_order")) return "ترتیب عکس‌ها معتبر نیست؛ صفحه را تازه کنید.";
  if (text.includes("invalid_alt")) return "متن جایگزین عکس حداکثر ۱۶۰ نویسه است.";
  if (error.code === "PGRST202" || error.code === "42883") return "جدول‌ها و توابع فروشگاه روی Supabase ساخته نشده‌اند (migration اجرا نشده).";
  return "عملیات انجام نشد. دوباره تلاش کنید.";
}

async function requireShopManager(): Promise<string | null> {
  const staff = await requireStaff();
  return staff.role === "manager" ? null : NOT_MANAGER;
}

function revalidateShop(productId?: string) {
  revalidatePath("/admin/shop", "layout");
  if (productId) revalidatePath(`/admin/shop/products/${productId}`);
  revalidatePath("/shop", "layout");
  revalidatePath("/sitemap.xml");
}

/** Deletes files after their rows are gone. A failure only leaves an unused file behind, so it is logged, not shown. */
async function removeFiles(paths: string[]) {
  if (paths.length === 0) return;
  try {
    const { error } = await createSupabaseAdminClient().storage.from(PRODUCT_IMAGE_BUCKET).remove(paths);
    if (error) console.error("[shop] image_file_delete_failed", { count: paths.length });
  } catch {
    console.error("[shop] image_file_delete_failed", { count: paths.length });
  }
}

// ---------- Categories ----------

export async function saveCategoryAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const parsed = parseCategoryInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const input = parsed.value;

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_save_category", {
    p_id: input.id,
    p_slug: input.slug,
    p_name: input.name,
    p_description: input.description || null,
    p_sort_order: input.sortOrder,
    p_is_active: input.isActive,
  });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop();
  return { status: "success", message: input.id ? "دسته‌بندی ذخیره شد." : "دسته‌بندی اضافه شد.", nonce: Date.now() };
}

export async function deleteCategoryAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ دسته نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_delete_category", { p_id: id });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop();
  return { status: "success", message: "دسته‌بندی حذف شد.", nonce: Date.now() };
}

// ---------- Products ----------

export async function saveProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const parsed = parseProductInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const input = parsed.value;

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_save_product", {
    p_id: input.id,
    p_slug: input.slug,
    p_sku: input.sku || null,
    p_name: input.name,
    p_short_description: input.shortDescription || null,
    p_description: input.description || null,
    p_category_id: input.categoryId,
    p_price_toman: input.priceToman,
    p_stock: input.stock,
    p_is_active: input.isActive,
    p_appliances: input.appliances,
    p_brands: input.brands,
  });
  if (error || typeof data !== "string") return { status: "error", message: describeShopError(error ?? {}) };

  revalidateShop(data);
  if (!input.id) redirect(`/admin/shop/products/${data}?created=1`);
  return { status: "success", message: "تغییرات محصول ذخیره شد.", nonce: Date.now() };
}

/**
 * Products are archived, never permanently deleted, so later orders can keep pointing at them. An archived product is
 * hidden from the site and from carts, keeps its photos, and can be restored (it comes back hidden).
 */
export async function archiveProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ محصول نامعتبر است." };
  if (formData.get("confirm") !== "on") return { status: "error", message: "برای بایگانی، تأیید را علامت بزنید." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_archive_product", { p_id: id });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop(id);
  redirect("/admin/shop?archived=1");
}

export async function restoreProductAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ محصول نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_restore_product", { p_id: id });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop(id);
  return { status: "success", message: "محصول از بایگانی برگشت؛ هنوز پنهان است. بعد از بررسی، «نمایش در سایت» را روشن کنید.", nonce: Date.now() };
}

// ---------- Photos ----------
// Upload flow: the browser resizes the photo and converts it to WebP (JPEG where WebP encoding is missing), asks for a signed upload URL (this action
// checks the manager and the photo limit), uploads straight to Supabase Storage (the file never passes through this
// server), then calls attachProductImageAction, which checks the file really exists before recording it.

export type UploadTicket = { ok: true; path: string; token: string } | { ok: false; message: string };

export async function requestProductImageUploadAction(productId: string, format: "webp" | "jpg"): Promise<UploadTicket> {
  const denied = await requireShopManager();
  if (denied) return { ok: false, message: denied };
  if (!UUID.test(productId)) return { ok: false, message: "شناسهٔ محصول نامعتبر است." };
  if (format !== "webp" && format !== "jpg") return { ok: false, message: "قالب عکس پشتیبانی نمی‌شود." };

  const supabase = await createSupabaseSessionClient();
  const { data: product, error } = await supabase.rpc("admin_shop_get_product", { p_id: productId });
  if (error) return { ok: false, message: describeShopError(error) };
  if (!product) return { ok: false, message: "محصول پیدا نشد." };
  if (((product as { images?: unknown[] }).images ?? []).length >= 8) return { ok: false, message: "هر محصول حداکثر ۸ عکس دارد." };

  const path = `products/${productId.toLowerCase()}/${crypto.randomUUID()}.${format}`;
  try {
    const { data, error: signError } = await createSupabaseAdminClient()
      .storage.from(PRODUCT_IMAGE_BUCKET)
      .createSignedUploadUrl(path);
    if (signError || !data) return { ok: false, message: "آماده‌سازی آپلود انجام نشد. دوباره تلاش کنید." };
    return { ok: true, path: data.path, token: data.token };
  } catch {
    return { ok: false, message: "تنظیمات سرور (کلید Supabase) کامل نیست." };
  }
}

export async function attachProductImageAction(input: {
  productId: string;
  path: string;
  alt: string;
  width: number;
  height: number;
}): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const { productId, path } = input;
  const alt = input.alt.replace(/\s+/g, " ").trim().slice(0, 160);
  const width = Math.round(input.width);
  const height = Math.round(input.height);
  if (!UUID.test(productId)) return { status: "error", message: "شناسهٔ محصول نامعتبر است." };
  if (!new RegExp(`^products/${productId.toLowerCase()}/[0-9a-f-]{36}\\.(webp|jpg)$`).test(path)) {
    return { status: "error", message: "مسیر فایل معتبر نیست." };
  }
  if (!(width >= 1 && height >= 1 && width <= MAX_IMAGE_EDGE && height <= MAX_IMAGE_EDGE)) {
    return { status: "error", message: "ابعاد عکس معتبر نیست." };
  }

  let exists = false;
  try {
    const result = await createSupabaseAdminClient().storage.from(PRODUCT_IMAGE_BUCKET).exists(path);
    exists = result.data === true;
  } catch {
    await removeFiles([path]);
    return { status: "error", message: "بررسی فایل روی فضای ذخیره‌سازی انجام نشد. چند لحظه بعد دوباره آپلود کنید." };
  }
  if (!exists) {
    await removeFiles([path]);
    return { status: "error", message: "فایل عکس روی فضای ذخیره‌سازی پیدا نشد؛ دوباره آپلود کنید." };
  }

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_add_image", {
    p_product_id: productId,
    p_storage_path: path,
    p_alt: alt || null,
    p_width: width,
    p_height: height,
  });
  if (error) {
    // Remove the uploaded file only when the database definitely refused it. Without a Postgres/PostgREST code the
    // call may have committed and only the response was lost; a duplicate path means the row already uses the file.
    const definiteRejection = Boolean(error.code) && error.code !== "23505";
    if (definiteRejection) await removeFiles([path]);
    return { status: "error", message: describeShopError(error) };
  }

  revalidateShop(productId);
  return { status: "success", message: "عکس اضافه شد.", nonce: Date.now() };
}

export async function updateProductImageAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const imageId = String(formData.get("imageId") ?? "");
  const productId = String(formData.get("productId") ?? "");
  const alt = String(formData.get("alt") ?? "").replace(/\s+/g, " ").trim();
  if (!UUID.test(imageId) || !UUID.test(productId)) return { status: "error", message: "شناسهٔ عکس نامعتبر است." };
  if (alt.length > 160) return { status: "error", message: "متن جایگزین عکس حداکثر ۱۶۰ نویسه است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_update_image", { p_image_id: imageId, p_alt: alt || null });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop(productId);
  return { status: "success", message: "توضیح عکس ذخیره شد.", nonce: Date.now() };
}

export async function reorderProductImagesAction(productId: string, imageIds: string[]): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };
  if (!UUID.test(productId) || imageIds.length > 8 || !imageIds.every((id) => UUID.test(id))) {
    return { status: "error", message: "ترتیب عکس‌ها معتبر نیست." };
  }

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_reorder_images", { p_product_id: productId, p_image_ids: imageIds });
  if (error) return { status: "error", message: describeShopError(error) };

  revalidateShop(productId);
  return { status: "success", message: "ترتیب عکس‌ها ذخیره شد.", nonce: Date.now() };
}

export async function deleteProductImageAction(productId: string, imageId: string): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };
  if (!UUID.test(productId) || !UUID.test(imageId)) return { status: "error", message: "شناسهٔ عکس نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_delete_image", { p_image_id: imageId });
  if (error) return { status: "error", message: describeShopError(error) };

  if (typeof data === "string") await removeFiles([data]);
  revalidateShop(productId);
  return { status: "success", message: "عکس حذف شد.", nonce: Date.now() };
}

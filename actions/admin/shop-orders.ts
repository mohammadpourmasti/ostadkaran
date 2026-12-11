"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/admin/auth";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { nextOrderStatuses } from "@/lib/shop/orders";
import { UUID, parseCouponInput, parseDiscountInput, parseSettingsInput } from "@/lib/shop/validation";

// Orders, discounts, coupons and shipping settings. Managers only: checked here and again inside every database
// function. All numbers are validated in lib/shop/validation.ts and again in the database.

const NOT_MANAGER = "فقط مدیر می‌تواند این بخش را تغییر دهد.";

async function requireShopManager(): Promise<string | null> {
  const staff = await requireStaff();
  return staff.role === "manager" ? null : NOT_MANAGER;
}

function describeError(error: { code?: string; message?: string }): string {
  const text = error.message ?? "";
  if (text.includes("not_allowed") || text.includes("not_authorized")) return NOT_MANAGER;
  if (text.includes("invalid_transition")) return "این تغییر وضعیت برای سفارش مجاز نیست؛ صفحه را تازه کنید.";
  if (text.includes("order_not_found")) return "سفارش پیدا نشد.";
  if (text.includes("invalid_tracking")) return "کد رهگیری حداکثر ۶۰ نویسه است.";
  if (text.includes("invalid_note")) return "یادداشت بیش از حد مجاز است.";
  if (text.includes("invalid_code")) return "کد تخفیف معتبر نیست.";
  if (text.includes("invalid_value")) return "مقدار تخفیف معتبر نیست.";
  if (text.includes("invalid_target")) return "هدف تخفیف را درست انتخاب کنید.";
  if (text.includes("invalid_dates")) return "تاریخ پایان باید بعد از تاریخ شروع باشد.";
  if (text.includes("invalid_limits")) return "محدودیت‌ها معتبر نیستند.";
  if (text.includes("invalid_name")) return "نام معتبر نیست.";
  if (text.includes("product_not_found") || text.includes("category_not_found")) return "محصول یا دستهٔ انتخاب‌شده پیدا نشد.";
  if (text.includes("discount_not_found") || text.includes("coupon_not_found")) return "مورد پیدا نشد؛ صفحه را تازه کنید.";
  if (text.includes("coupon_used")) return "این کد در سفارش‌ها استفاده شده و حذف نمی‌شود؛ آن را غیرفعال کنید.";
  if (error.code === "23505") return "این کد قبلاً ثبت شده است.";
  if (text.includes("invalid_shipping") || text.includes("invalid_free_shipping") || text.includes("invalid_reservation") || text.includes("invalid_instructions")) {
    return "تنظیمات معتبر نیستند.";
  }
  if (error.code === "PGRST202" || error.code === "42883") return "جدول‌ها و توابع سفارش روی Supabase ساخته نشده‌اند (migration اجرا نشده).";
  return "عملیات انجام نشد. دوباره تلاش کنید.";
}

// Discounts change the prices shown on every shop page.
function revalidateShopPrices() {
  revalidatePath("/shop", "layout");
  revalidatePath("/admin/shop/discounts");
}

// ---------- Orders ----------

export async function setOrderStatusAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "");
  const from = String(formData.get("from") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const tracking = String(formData.get("tracking") ?? "").trim();
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ سفارش نامعتبر است." };
  if (!(nextOrderStatuses(from) as string[]).includes(to)) return { status: "error", message: "این تغییر وضعیت مجاز نیست." };
  if (to === "cancelled" && formData.get("confirm") !== "on") return { status: "error", message: "برای لغو، تأیید را علامت بزنید." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_set_order_status", { p_id: id, p_to: to, p_note: note || null, p_tracking: tracking || null });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath("/admin/shop/orders", "layout");
  revalidatePath("/account/orders", "layout");
  // A cancelled order puts its stock back on sale.
  if (to === "cancelled") revalidatePath("/shop", "layout");
  return { status: "success", message: "وضعیت سفارش تغییر کرد.", nonce: Date.now() };
}

export async function saveOrderNoteAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ سفارش نامعتبر است." };
  if (note.length > 1000) return { status: "error", message: "یادداشت حداکثر ۱۰۰۰ نویسه است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_save_order_note", { p_id: id, p_note: note || null });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath(`/admin/shop/orders/${id}`);
  return { status: "success", message: "یادداشت ذخیره شد.", nonce: Date.now() };
}

// ---------- Discounts and coupons ----------

export async function saveDiscountAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const parsed = parseDiscountInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const d = parsed.value;

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_save_discount", {
    p_id: d.id,
    p_name: d.name,
    p_product_id: d.productId,
    p_category_id: d.categoryId,
    p_kind: d.kind,
    p_value: d.value,
    p_starts_on: d.startsOn,
    p_ends_on: d.endsOn,
    p_is_active: d.isActive,
  });
  if (error) return { status: "error", message: describeError(error) };

  revalidateShopPrices();
  return { status: "success", message: d.id ? "تخفیف ذخیره شد." : "تخفیف اضافه شد.", nonce: Date.now() };
}

export async function deleteDiscountAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ تخفیف نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_delete_discount", { p_id: id });
  if (error) return { status: "error", message: describeError(error) };

  revalidateShopPrices();
  return { status: "success", message: "تخفیف حذف شد.", nonce: Date.now() };
}

export async function saveCouponAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const parsed = parseCouponInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const c = parsed.value;

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_save_coupon", {
    p_id: c.id,
    p_code: c.code,
    p_kind: c.kind,
    p_value: c.value,
    p_max_discount: c.maxDiscount,
    p_min_cart: c.minCart,
    p_max_uses: c.maxUses,
    p_max_per_customer: c.maxPerCustomer,
    p_starts_on: c.startsOn,
    p_ends_on: c.endsOn,
    p_is_active: c.isActive,
  });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath("/admin/shop/discounts");
  return { status: "success", message: c.id ? "کد تخفیف ذخیره شد." : "کد تخفیف اضافه شد.", nonce: Date.now() };
}

export async function deleteCouponAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ کد نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_delete_coupon", { p_id: id });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath("/admin/shop/discounts");
  return { status: "success", message: "کد تخفیف حذف شد.", nonce: Date.now() };
}

// ---------- Settings ----------

export async function saveSettingsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireShopManager();
  if (denied) return { status: "error", message: denied };

  const parsed = parseSettingsInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const s = parsed.value;

  const supabase = await createSupabaseSessionClient();
  const { error } = await supabase.rpc("admin_shop_save_settings", {
    p_shipping: s.shipping,
    p_free_from: s.freeFrom,
    p_online_minutes: s.onlineMinutes,
    p_manual_enabled: s.manualEnabled,
    p_manual_hours: s.manualHours,
    p_instructions: s.instructions || null,
  });
  if (error) return { status: "error", message: describeError(error) };

  revalidatePath("/admin/shop/settings");
  return { status: "success", message: "تنظیمات ذخیره شد.", nonce: Date.now() };
}

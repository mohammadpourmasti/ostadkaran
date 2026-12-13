"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";
import { parseAddressInput } from "@/lib/customer/validation";
import { normalizePersianText } from "@/lib/shop/format";
import { UUID } from "@/lib/shop/validation";

/*
 * Customer profile and addresses. Every query runs with the customer's own session (publishable key + cookies), so
 * RLS limits it to rows where user_id = auth.uid(). No user id from the browser is ever used: inserts take user_id
 * from the column default auth.uid(), updates/deletes match by row id AND are filtered by RLS.
 */

const NOT_SIGNED_IN = "برای این کار وارد حساب مشتری شوید.";

async function requireCustomer(): Promise<string | null> {
  const session = await getCustomerSession();
  return session.status === "customer" ? null : NOT_SIGNED_IN;
}

function describeAddressError(error: { code?: string; message?: string }): string {
  const text = error.message ?? "";
  if (text.includes("too_many_addresses")) return "حداکثر ۱۰ نشانی می‌توانید ذخیره کنید.";
  if (error.code === "23505") return "نشانی پیش‌فرض همزمان تغییر کرد؛ صفحه را تازه کنید.";
  if (error.code === "23514") return "اطلاعات نشانی معتبر نیست؛ کد پستی و شماره را بررسی کنید.";
  if (error.code === "42501") return NOT_SIGNED_IN;
  return "ذخیرهٔ نشانی انجام نشد. دوباره تلاش کنید.";
}

export async function updateProfileAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };

  const raw = formData.get("fullName");
  const fullName = typeof raw === "string" ? normalizePersianText(raw).replace(/\s+/g, " ").trim() : "";
  if (fullName && (fullName.length < 2 || fullName.length > 80)) return { status: "error", message: "نام باید بین ۲ تا ۸۰ نویسه باشد." };

  const supabase = await createSupabaseSessionClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return { status: "error", message: NOT_SIGNED_IN };
  // RLS: only the caller's own row can match; user.id comes from the verified session, not from the form.
  const { error } = await supabase.from("customer_profiles").update({ full_name: fullName || null }).eq("user_id", user.user.id);
  if (error) return { status: "error", message: "ذخیره انجام نشد. دوباره تلاش کنید." };

  revalidatePath("/account");
  return { status: "success", message: "نام شما ذخیره شد.", nonce: Date.now() };
}

export async function saveAddressAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };

  const parsed = parseAddressInput(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };
  const a = parsed.value;

  const row = {
    label: a.label || null,
    recipient_name: a.recipientName,
    recipient_phone: a.recipientPhone,
    province: a.province,
    city: a.city,
    address_line: a.addressLine,
    postal_code: a.postalCode,
    is_default: a.isDefault,
  };

  const supabase = await createSupabaseSessionClient();
  if (a.id) {
    const { data, error } = await supabase.from("customer_addresses").update(row).eq("id", a.id).select("id");
    if (error) return { status: "error", message: describeAddressError(error) };
    if (!data || data.length === 0) return { status: "error", message: "این نشانی پیدا نشد." };
  } else {
    const { error } = await supabase.from("customer_addresses").insert(row);
    if (error) return { status: "error", message: describeAddressError(error) };
  }

  revalidatePath("/account/addresses");
  return { status: "success", message: a.id ? "نشانی ذخیره شد." : "نشانی اضافه شد.", nonce: Date.now() };
}

export async function deleteAddressAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ نشانی نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.from("customer_addresses").delete().eq("id", id).select("id");
  if (error) return { status: "error", message: describeAddressError(error) };
  if (!data || data.length === 0) return { status: "error", message: "این نشانی پیدا نشد." };

  revalidatePath("/account/addresses");
  return { status: "success", message: "نشانی حذف شد.", nonce: Date.now() };
}

export async function setDefaultAddressAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const denied = await requireCustomer();
  if (denied) return { status: "error", message: denied };

  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ نشانی نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.from("customer_addresses").update({ is_default: true }).eq("id", id).select("id");
  if (error) return { status: "error", message: describeAddressError(error) };
  if (!data || data.length === 0) return { status: "error", message: "این نشانی پیدا نشد." };

  revalidatePath("/account/addresses");
  return { status: "success", message: "نشانی پیش‌فرض تغییر کرد.", nonce: Date.now() };
}

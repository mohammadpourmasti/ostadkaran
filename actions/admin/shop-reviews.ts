"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/admin/auth";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { UUID } from "@/lib/shop/validation";

// Review moderation. Managers only: checked here and again inside the database function.

const NOT_MANAGER = "فقط مدیر می‌تواند نظرها را بررسی کند.";

export async function moderateReviewAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff();
  if (staff.role !== "manager") return { status: "error", message: NOT_MANAGER };

  const id = String(formData.get("id") ?? "");
  const to = String(formData.get("to") ?? "");
  if (!UUID.test(id)) return { status: "error", message: "شناسهٔ نظر نامعتبر است." };
  if (to !== "approved" && to !== "rejected" && to !== "pending") return { status: "error", message: "وضعیت نامعتبر است." };

  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("admin_shop_moderate_review", { p_id: id, p_status: to });
  if (error) {
    const text = error.message ?? "";
    if (text.includes("not_allowed")) return { status: "error", message: NOT_MANAGER };
    if (text.includes("review_not_found")) return { status: "error", message: "نظر پیدا نشد؛ صفحه را تازه کنید." };
    return { status: "error", message: "عملیات انجام نشد. دوباره تلاش کنید." };
  }

  revalidatePath("/admin/shop/reviews");
  // The product page is cached for a few minutes; show the change at once.
  if (typeof data === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(data)) revalidatePath(`/shop/product/${data}`);
  return { status: "success", message: to === "approved" ? "نظر تأیید شد." : to === "rejected" ? "نظر رد شد." : "نظر به انتظار برگشت.", nonce: Date.now() };
}

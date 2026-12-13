"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionState } from "@/lib/admin/action-state";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { getCartCount, readGuestCart, resolveCartOwner, writeGuestCart } from "@/lib/shop/cart";
import { getPublicCatalog, isShopPublic } from "@/lib/shop/catalog";
import { MAX_LINE_QUANTITY, setGuestLine } from "@/lib/shop/guest-cart";
import { UUID } from "@/lib/shop/validation";

export type CartActionState = ActionState & { quantity?: number; count?: number };

const UNAVAILABLE = "این کالا الان قابل خرید نیست (ناموجود یا برداشته شده).";

function describeCartError(error: { message?: string; code?: string }): string {
  const text = error.message ?? "";
  if (text.includes("product_unavailable") || text.includes("product_not_found")) return UNAVAILABLE;
  if (text.includes("cart_full")) return "سبد خرید حداکثر ۲۰ کالای متفاوت دارد.";
  if (text.includes("invalid_quantity")) return "تعداد معتبر نیست.";
  return "سبد خرید به‌روز نشد. دوباره تلاش کنید.";
}

async function rateLimited(): Promise<boolean> {
  const ip = getTrustedClientIp(await headers());
  return ip ? !takeRateLimit(`cart:${ip}`, 120, 60_000) : false;
}

/**
 * Sets one product's quantity (0 removes it). The server decides what is allowed: the product must be live, active,
 * in an active category and in stock; the quantity is capped at stock and 20. The browser never sends a price.
 */
async function setQuantity(productId: string, requested: number): Promise<CartActionState> {
  if (!isShopPublic()) return { status: "error", message: "فروشگاه هنوز باز نشده است." };
  if (!UUID.test(productId) || !Number.isInteger(requested) || requested < 0 || requested > 1000) {
    return { status: "error", message: "درخواست نامعتبر است." };
  }
  if (await rateLimited()) return { status: "error", message: "درخواست‌ها زیاد است؛ چند لحظه بعد دوباره تلاش کنید." };

  const owner = await resolveCartOwner();
  if (owner.kind === "unavailable") return { status: "error", message: "سبد خرید هنوز راه‌اندازی نشده است." };

  let stored = 0;
  let stock: number | null = null;
  if (owner.kind === "customer") {
    const supabase = await createSupabaseSessionClient();
    const { data, error } = await supabase.rpc("customer_cart_set_item", { p_product_id: productId, p_quantity: requested });
    if (error) return { status: "error", message: describeCartError(error) };
    stored = Number(data ?? 0);
  } else {
    const lines = await readGuestCart();
    if (requested > 0) {
      // Same availability rule as the database function, from the public catalogue (public data only).
      const { products } = await getPublicCatalog();
      const product = products.find((p) => p.id === productId);
      if (!product || product.stock <= 0) return { status: "error", message: UNAVAILABLE };
      stock = product.stock;
      stored = Math.min(requested, product.stock, MAX_LINE_QUANTITY);
    }
    const next = setGuestLine(lines, productId, stored);
    if (next === "cart_full") return { status: "error", message: "سبد خرید حداکثر ۲۰ کالای متفاوت دارد." };
    await writeGuestCart(next);
  }

  revalidatePath("/shop/cart");
  const capped = requested > 0 && stored < requested;
  const atLineLimit = stored === MAX_LINE_QUANTITY && (stock === null || stock > MAX_LINE_QUANTITY);
  const cappedMessage = atLineLimit
    ? `از هر کالا حداکثر ${MAX_LINE_QUANTITY.toLocaleString("fa-IR")} عدد در یک سفارش؛ برای تعداد بیشتر تماس بگیرید.`
    : `فقط ${stored.toLocaleString("fa-IR")} عدد موجود است؛ همین تعداد در سبد گذاشته شد.`;
  return {
    status: "success",
    message: requested === 0 ? "از سبد خرید حذف شد." : capped ? cappedMessage : "سبد خرید به‌روز شد.",
    quantity: stored,
    count: await getCartCount(),
    nonce: Date.now(),
  };
}

/** Adds `quantity` to what is already in the cart. */
export async function addToCartAction(productId: string, quantity: number): Promise<CartActionState> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
    return { status: "error", message: "تعداد معتبر نیست." };
  }
  const owner = await resolveCartOwner();
  let current = 0;
  if (owner.kind === "customer") {
    const supabase = await createSupabaseSessionClient();
    const { data } = await supabase.from("shop_cart_items").select("quantity").eq("product_id", productId).maybeSingle();
    current = Number(data?.quantity ?? 0);
  } else if (owner.kind === "guest") {
    current = (await readGuestCart()).find((line) => line.productId === productId)?.quantity ?? 0;
  }
  const result = await setQuantity(productId, current + quantity);
  if (result.status === "success" && result.quantity !== undefined && result.quantity < current + quantity) return result;
  return result.status === "success" ? { ...result, message: "به سبد خرید اضافه شد." } : result;
}

export async function setCartQuantityAction(productId: string, quantity: number): Promise<CartActionState> {
  return setQuantity(productId, quantity);
}

export async function removeFromCartAction(productId: string): Promise<CartActionState> {
  return setQuantity(productId, 0);
}

/** Removes lines that can no longer be bought and caps quantities at stock. */
export async function cleanCartAction(): Promise<CartActionState> {
  if (!isShopPublic()) return { status: "error", message: "فروشگاه هنوز باز نشده است." };
  const owner = await resolveCartOwner();
  if (owner.kind === "customer") {
    const supabase = await createSupabaseSessionClient();
    const { error } = await supabase.rpc("customer_cart_clear_unavailable");
    if (error) return { status: "error", message: describeCartError(error) };
  } else if (owner.kind === "guest") {
    const { products } = await getPublicCatalog();
    const byId = new Map(products.map((p) => [p.id, p]));
    const lines = (await readGuestCart())
      .map((line) => ({ ...line, quantity: Math.min(line.quantity, byId.get(line.productId)?.stock ?? 0, MAX_LINE_QUANTITY) }))
      .filter((line) => line.quantity > 0);
    await writeGuestCart(lines);
  }
  revalidatePath("/shop/cart");
  return { status: "success", message: "سبد خرید با موجودی فعلی هماهنگ شد.", count: await getCartCount(), nonce: Date.now() };
}

/** For the cart badge in the shop bar (pages stay statically cached; the badge asks after load). */
export async function getCartCountAction(): Promise<number> {
  if (!isShopPublic()) return 0;
  return getCartCount();
}

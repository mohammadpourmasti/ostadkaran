import "server-only";

import { cookies } from "next/headers";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";
import { getPublicCatalog } from "./catalog";
import { GUEST_CART_COOKIE, MAX_LINE_QUANTITY, decodeGuestCart, encodeGuestCart, type GuestCartLine } from "./guest-cart";

/*
 * One cart shape for guests and customers. Prices, names, stock and availability always come from the database:
 *   - customers: customer_cart_get() (runs as the signed-in user, scoped to auth.uid());
 *   - guests: the public catalogue (active, non-archived products in active categories only).
 * The browser only ever supplies product ids and quantities.
 * Later phases (discounts, shipping, checkout) read the same CartView and add their own totals on top of subtotal.
 */

export type CartLine = {
  productId: string;
  slug: string | null;
  name: string;
  coverPath: string | null;
  quantity: number;
  /** Current price from the database (toman), after discounts. */
  priceToman: number;
  /** Price before discounts (equals priceToman when none applies). */
  listPriceToman: number;
  /** Price when the customer added it; only used to show "price changed". Null for guest lines. */
  priceSeenToman: number | null;
  /** How many can be bought right now (0 = unavailable: hidden, archived, out of stock or removed). */
  availableQuantity: number;
  /** priceToman * quantity, counted only when the line is fully available. */
  lineTotalToman: number;
};

export type CartView = {
  owner: "guest" | "customer";
  lines: CartLine[];
  /** Sum of available lines only. Discounts and shipping are added in later phases. */
  subtotalToman: number;
  itemCount: number;
  hasProblems: boolean;
};

export type CartOwner = { kind: "customer" } | { kind: "guest" } | { kind: "unavailable" };

/** Customers use their database cart; everyone else (anonymous, staff, profile not created) the cookie cart. */
export async function resolveCartOwner(): Promise<CartOwner> {
  const session = await getCustomerSession();
  if (session.status === "customer") return { kind: "customer" };
  if (session.status === "setup_required") return { kind: "unavailable" };
  return { kind: "guest" };
}

export async function readGuestCart(): Promise<GuestCartLine[]> {
  const store = await cookies();
  return decodeGuestCart(store.get(GUEST_CART_COOKIE)?.value);
}

export async function writeGuestCart(lines: GuestCartLine[]) {
  const store = await cookies();
  if (lines.length === 0) {
    store.delete(GUEST_CART_COOKIE);
    return;
  }
  store.set(GUEST_CART_COOKIE, encodeGuestCart(lines), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

function summarise(owner: CartView["owner"], lines: CartLine[]): CartView {
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalToman, 0);
  return {
    owner,
    lines,
    subtotalToman: subtotal,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    hasProblems: lines.some((line) => line.quantity > line.availableQuantity),
  };
}

type CustomerCartRow = {
  product_id: string;
  slug: string;
  name: string;
  cover_path: string | null;
  quantity: number;
  price_toman: number | string;
  list_price_toman: number | string;
  price_seen_toman: number | string;
  available_quantity: number;
  line_total_toman: number | string;
};

async function customerCart(): Promise<CartView> {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.rpc("customer_cart_get");
  if (error) throw new Error("customer_cart_query_failed");
  const lines = ((data ?? []) as CustomerCartRow[]).map((row) => {
    const available = Number(row.available_quantity);
    const price = Number(row.price_toman);
    return {
      productId: row.product_id,
      slug: row.slug,
      name: row.name,
      coverPath: row.cover_path,
      quantity: row.quantity,
      priceToman: price,
      listPriceToman: Number(row.list_price_toman),
      priceSeenToman: Number(row.price_seen_toman),
      availableQuantity: available,
      lineTotalToman: row.quantity <= available ? price * row.quantity : 0,
    };
  });
  return summarise("customer", lines);
}

async function guestCart(): Promise<CartView> {
  const stored = await readGuestCart();
  if (stored.length === 0) return summarise("guest", []);
  const { products } = await getPublicCatalog();
  const byId = new Map(products.map((product) => [product.id, product]));

  const lines = stored.map((line): CartLine => {
    const product = byId.get(line.productId);
    if (!product) {
      return {
        productId: line.productId,
        slug: null,
        name: "محصولی که دیگر در فروشگاه نیست",
        coverPath: null,
        quantity: line.quantity,
        priceToman: 0,
        listPriceToman: 0,
        priceSeenToman: null,
        availableQuantity: 0,
        lineTotalToman: 0,
      };
    }
    const available = Math.min(product.stock, MAX_LINE_QUANTITY);
    return {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      coverPath: product.images[0]?.storage_path ?? null,
      quantity: line.quantity,
      priceToman: product.price_toman,
      listPriceToman: product.list_price_toman,
      priceSeenToman: null,
      availableQuantity: available,
      lineTotalToman: line.quantity <= available ? product.price_toman * line.quantity : 0,
    };
  });
  return summarise("guest", lines);
}

export async function getCart(): Promise<CartView | null> {
  const owner = await resolveCartOwner();
  if (owner.kind === "unavailable") return null;
  return owner.kind === "customer" ? customerCart() : guestCart();
}

/** Number of items for the cart badge; never throws (a badge must not break a page). */
export async function getCartCount(): Promise<number> {
  try {
    const owner = await resolveCartOwner();
    if (owner.kind === "customer") {
      const supabase = await createSupabaseSessionClient();
      const { data, error } = await supabase.from("shop_cart_items").select("quantity");
      if (error) return 0;
      return (data ?? []).reduce((sum, row) => sum + Number(row.quantity), 0);
    }
    if (owner.kind === "guest") return (await readGuestCart()).reduce((sum, line) => sum + line.quantity, 0);
    return 0;
  } catch {
    return 0;
  }
}

// Guest cart stored in an httpOnly cookie: only product ids and quantities. Prices, names and availability are
// ALWAYS looked up on the server, so editing the cookie can at most change which public products are listed.
// Pure (uses Buffer, so server side only), no Next imports, unit-tested in tests/unit.

export const GUEST_CART_COOKIE = "ostk_cart";
export const MAX_CART_LINES = 20;
export const MAX_LINE_QUANTITY = 20;

export type GuestCartLine = { productId: string; quantity: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Parses the cookie value; anything malformed is dropped rather than trusted. */
export function decodeGuestCart(value: string | undefined): GuestCartLine[] {
  if (!value || value.length > 4000) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const lines: GuestCartLine[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const [id, quantity] = item;
    if (typeof id !== "string" || !UUID.test(id) || seen.has(id)) continue;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
    seen.add(id);
    lines.push({ productId: id, quantity: Math.min(quantity, MAX_LINE_QUANTITY) });
    if (lines.length >= MAX_CART_LINES) break;
  }
  return lines;
}

export function encodeGuestCart(lines: GuestCartLine[]): string {
  const compact = lines.slice(0, MAX_CART_LINES).map((line) => [line.productId, line.quantity]);
  return Buffer.from(JSON.stringify(compact), "utf8").toString("base64url");
}

/** Returns a new list with the product set to `quantity` (0 removes it). New lines go to the end. */
export function setGuestLine(lines: GuestCartLine[], productId: string, quantity: number): GuestCartLine[] | "cart_full" {
  const others = lines.filter((line) => line.productId !== productId);
  if (quantity <= 0) return others;
  const exists = others.length !== lines.length;
  if (!exists && others.length >= MAX_CART_LINES) return "cart_full";
  const next = { productId, quantity: Math.min(quantity, MAX_LINE_QUANTITY) };
  return exists ? lines.map((line) => (line.productId === productId ? next : line)) : [...others, next];
}

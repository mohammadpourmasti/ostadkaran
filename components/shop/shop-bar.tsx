import Link from "next/link";
import { CartBadge } from "./cart-badge";

/** Shop navigation shared by the shop, cart and account pages: shop home, customer account, cart with count. */
export function ShopBar() {
  return (
    <div className="border-b border-border bg-surface/80">
      <nav aria-label="فروشگاه" className="page-container flex min-h-14 flex-wrap items-center gap-2 py-2">
        <Link
          href="/shop"
          className="me-auto inline-flex min-h-11 items-center text-sm font-extrabold text-primary hover:text-accent-strong focus-visible:outline-2 focus-visible:outline-accent"
        >
          فروشگاه استادکاران
        </Link>
        <Link
          href="/account"
          className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-foreground hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-accent"
        >
          حساب کاربری
        </Link>
        <CartBadge />
      </nav>
    </div>
  );
}

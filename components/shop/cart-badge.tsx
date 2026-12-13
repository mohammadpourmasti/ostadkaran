"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getCartCountAction } from "@/actions/shop/cart";

/** Broadcast after any cart change so every badge on the page updates without a reload. */
export const CART_EVENT = "ostk:cart-count";

export function announceCartCount(count: number) {
  window.dispatchEvent(new CustomEvent<number>(CART_EVENT, { detail: count }));
}

const persian = new Intl.NumberFormat("fa-IR");

/** Shop pages are statically cached, so the count is asked for after load instead of being rendered into the page. */
export function CartBadge() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    getCartCountAction()
      .then((value) => {
        if (alive) setCount(value);
      })
      .catch(() => {
        if (alive) setCount(0);
      });
    const onChange = (event: Event) => setCount((event as CustomEvent<number>).detail);
    window.addEventListener(CART_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(CART_EVENT, onChange);
    };
  }, []);

  const label = count ? `سبد خرید، ${persian.format(count)} کالا` : "سبد خرید";

  return (
    <Link
      href="/shop/cart"
      aria-label={label}
      className="relative inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-foreground transition hover:border-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 4.5h2l2.2 10.1a1.8 1.8 0 0 0 1.8 1.4h7.7a1.8 1.8 0 0 0 1.7-1.3l1.6-6.2H6.6" />
        <circle cx="10" cy="19.5" r="1.2" />
        <circle cx="17" cy="19.5" r="1.2" />
      </svg>
      <span>سبد خرید</span>
      {count ? (
        <span aria-hidden="true" className="min-w-6 rounded-full bg-cta px-1.5 text-center text-xs font-black leading-6 text-foreground">
          {persian.format(count)}
        </span>
      ) : null}
    </Link>
  );
}

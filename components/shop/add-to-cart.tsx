"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { addToCartAction, type CartActionState } from "@/actions/shop/cart";
import { announceCartCount } from "./cart-badge";

const persian = new Intl.NumberFormat("fa-IR");

/** Quantity + add button. Only the product id and the quantity go to the server; it decides price and availability. */
export function AddToCart({ productId, maxQuantity }: { productId: string; maxQuantity: number }) {
  const limit = Math.max(1, Math.min(maxQuantity, 20));
  const [quantity, setQuantity] = useState(1);
  const [state, setState] = useState<CartActionState | null>(null);
  const [pending, startTransition] = useTransition();

  function add() {
    startTransition(async () => {
      const result = await addToCartAction(productId, quantity);
      setState(result);
      if (result.status === "success" && typeof result.count === "number") announceCartCount(result.count);
    });
  }

  const stepper =
    "inline-flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-lg font-bold transition hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2" role="group" aria-label="تعداد">
          <button type="button" className={stepper} onClick={() => setQuantity((q) => Math.min(limit, q + 1))} disabled={pending || quantity >= limit} aria-label="یکی بیشتر">
            +
          </button>
          <output aria-live="polite" className="min-w-8 text-center text-base font-extrabold">
            {persian.format(quantity)}
          </output>
          <button type="button" className={stepper} onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={pending || quantity <= 1} aria-label="یکی کمتر">
            −
          </button>
        </div>
        <button
          type="button"
          onClick={add}
          disabled={pending}
          className="inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-primary px-6 text-base font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:flex-none"
        >
          {pending ? "در حال افزودن…" : "افزودن به سبد خرید"}
        </button>
      </div>
      <div aria-live="polite" className="min-h-5 text-sm">
        {state?.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state?.status === "success" && (
          <span className="text-teal-800">
            {state.message}{" "}
            <Link href="/shop/cart" className="font-bold underline">
              دیدن سبد خرید
            </Link>
          </span>
        )}
      </div>
    </div>
  );
}

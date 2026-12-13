"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cleanCartAction, removeFromCartAction, setCartQuantityAction, type CartActionState } from "@/actions/shop/cart";
import { announceCartCount } from "./cart-badge";

const persian = new Intl.NumberFormat("fa-IR");
const stepper =
  "inline-flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-lg font-bold transition hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

function useCartAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<CartActionState | null>(null);
  function run(action: () => Promise<CartActionState>) {
    startTransition(async () => {
      const result = await action();
      setState(result);
      if (typeof result.count === "number") announceCartCount(result.count);
      router.refresh();
    });
  }
  return { pending, state, run };
}

export function CartLineControls({
  productId,
  name,
  quantity,
  maxQuantity,
}: {
  productId: string;
  name: string;
  quantity: number;
  maxQuantity: number;
}) {
  const { pending, state, run } = useCartAction();
  const limit = Math.max(0, Math.min(maxQuantity, 20));

  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {limit > 0 && (
          <div className="flex items-center gap-2" role="group" aria-label={`تعداد ${name}`}>
            <button type="button" className={stepper} disabled={pending || quantity >= limit} onClick={() => run(() => setCartQuantityAction(productId, quantity + 1))} aria-label="یکی بیشتر">
              +
            </button>
            <output aria-live="polite" className="min-w-8 text-center font-extrabold">
              {persian.format(quantity)}
            </output>
            <button
              type="button"
              className={stepper}
              disabled={pending || quantity <= 1}
              onClick={() => run(() => setCartQuantityAction(productId, quantity - 1))}
              aria-label="یکی کمتر"
            >
              −
            </button>
          </div>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => removeFromCartAction(productId))}
          className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
        >
          حذف<span className="sr-only"> {name} از سبد</span>
        </button>
      </div>
      {state?.status === "error" && (
        <p role="alert" className="text-xs text-red-800">
          {state.message}
        </p>
      )}
      {/* A capped quantity is a success that still needs telling ("only N in stock"). */}
      {state?.status === "success" && (state.message?.startsWith("فقط") || state.message?.startsWith("از هر کالا")) && <p className="text-xs text-amber-900" role="status">{state.message}</p>}
    </div>
  );
}

export function CleanCartButton() {
  const { pending, state, run } = useCartAction();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => cleanCartAction())}
        className="inline-flex min-h-11 items-center justify-center rounded-xl bg-amber-900 px-4 text-sm font-bold text-white hover:bg-amber-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
      >
        {pending ? "در حال به‌روزرسانی…" : "هماهنگ کردن سبد با موجودی فعلی"}
      </button>
      {state?.status === "error" && <p role="alert" className="text-xs text-red-800">{state.message}</p>}
    </div>
  );
}

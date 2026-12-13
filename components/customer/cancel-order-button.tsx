"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { cancelOrderAction } from "@/actions/shop/checkout";
import { idleState } from "@/lib/admin/action-state";

/** Cancel an unpaid order (stock is released). Two steps so it is never done by accident. */
export function CancelOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(cancelOrderAction, idleState);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={orderId} />
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">این سفارش لغو شود؟</span>
          <button
            type="submit"
            autoFocus
            disabled={pending}
            className="inline-flex min-h-11 items-center rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
          >
            {pending ? "…" : "بله، لغو شود"}
          </button>
          <button
            type="button"
            onClick={() => setAsking(false)}
            disabled={pending}
            className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            نه
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="inline-flex min-h-11 items-center self-start rounded-xl border border-border px-4 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-accent"
        >
          لغو سفارش
        </button>
      )}
      {state.status === "error" && <p role="alert" className="text-sm text-red-800">{state.message}</p>}
    </form>
  );
}

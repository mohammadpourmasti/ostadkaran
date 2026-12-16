"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { moderateReviewAction } from "@/actions/admin/shop-reviews";
import { idleState } from "@/lib/admin/action-state";

const base =
  "inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60";

/** Approve / reject / send back to waiting. The database re-checks that the signed-in user is a manager. */
export function ReviewModeration({ id, status }: { id: string; status: "pending" | "approved" | "rejected" }) {
  const [state, action, pending] = useActionState(moderateReviewAction, idleState);

  function submit(to: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      data.set("to", to);
      startTransition(() => action(data));
    };
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {status !== "approved" && (
          <form onSubmit={submit("approved")}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" disabled={pending} className={`${base} bg-primary text-white hover:brightness-110`}>
              تأیید و نمایش
            </button>
          </form>
        )}
        {status !== "rejected" && (
          <form onSubmit={submit("rejected")}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" disabled={pending} className={`${base} border border-border text-red-800 hover:bg-red-50`}>
              رد
            </button>
          </form>
        )}
        {status !== "pending" && (
          <form onSubmit={submit("pending")}>
            <input type="hidden" name="id" value={id} />
            <button type="submit" disabled={pending} className={`${base} border border-border text-muted hover:bg-background/60`}>
              برگرداندن به انتظار
            </button>
          </form>
        )}
      </div>
      {state.status === "error" && <p role="alert" className="text-sm text-red-800">{state.message}</p>}
      {state.status === "success" && <p role="status" className="text-sm text-teal-800">{state.message}</p>}
    </div>
  );
}

"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { updateProfileAction } from "@/actions/customer/account";
import { idleState } from "@/lib/admin/action-state";

export function ProfileForm({ fullName }: { fullName: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, idleState);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        نام و نام خانوادگی
        <input
          name="fullName"
          defaultValue={fullName}
          maxLength={80}
          autoComplete="name"
          disabled={pending}
          className="h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-foreground focus:border-accent-strong focus:outline-2 focus:outline-accent/40"
        />
      </label>
      <div aria-live="polite" className="min-h-5 text-sm">
        {state.status === "error" && <span role="alert" className="text-red-800">{state.message}</span>}
        {state.status === "success" && <span className="text-teal-800">{state.message}</span>}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
      >
        {pending ? "در حال ذخیره…" : "ذخیرهٔ نام"}
      </button>
    </form>
  );
}

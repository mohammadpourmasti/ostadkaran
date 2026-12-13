"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { archiveProductAction, restoreProductAction } from "@/actions/admin/shop";
import { idleState } from "@/lib/admin/action-state";

function submitWith(formAction: (data: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
}

/** Archive (live product) or restore (archived product). Products are never permanently deleted. */
export function ArchiveProductForm({ productId, productName, archived }: { productId: string; productName: string; archived: boolean }) {
  const [archiveState, archiveAction, archivePending] = useActionState(archiveProductAction, idleState);
  const [restoreState, restoreAction, restorePending] = useActionState(restoreProductAction, idleState);

  if (archived) {
    return (
      <form onSubmit={submitWith(restoreAction)} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={productId} />
        <p className="text-sm leading-7 text-muted">
          «{productName}» بایگانی شده است: در سایت دیده نمی‌شود، در سبدهای خرید «ناموجود» نشان داده می‌شود و در سقف ۵۰ محصول حساب نمی‌شود. با برگرداندن، محصول
          پنهان برمی‌گردد تا قبل از نمایش، قیمت و موجودی را بررسی کنید.
        </p>
        <div aria-live="polite" className="min-h-5 text-sm">
          {restoreState.status === "error" && <span role="alert" className="text-red-800">{restoreState.message}</span>}
          {restoreState.status === "success" && <span className="text-teal-800">{restoreState.message}</span>}
        </div>
        <button
          type="submit"
          disabled={restorePending}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
        >
          {restorePending ? "در حال برگرداندن…" : "برگرداندن از بایگانی"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submitWith(archiveAction)} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={productId} />
      <p className="text-sm leading-7 text-muted">
        «{productName}» از سایت برداشته می‌شود و در سبدهای خرید «ناموجود» نشان داده می‌شود، ولی اطلاعات و عکس‌هایش می‌ماند و بعداً برمی‌گردد. اگر فقط موقتاً
        نمی‌خواهید دیده شود، کافی است «نمایش در سایت» را خاموش کنید.
      </p>
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" name="confirm" required disabled={archivePending} className="size-4 accent-red-700" />
        این محصول بایگانی شود.
      </label>
      {archiveState.status === "error" && (
        <p role="alert" className="text-sm text-red-800">
          {archiveState.message}
        </p>
      )}
      <button
        type="submit"
        disabled={archivePending}
        className="inline-flex h-11 items-center justify-center rounded-xl bg-red-700 px-5 text-sm font-bold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
      >
        {archivePending ? "در حال بایگانی…" : "بایگانی محصول"}
      </button>
    </form>
  );
}

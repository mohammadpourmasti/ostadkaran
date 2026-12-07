"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { deleteProductAction } from "@/actions/admin/shop";
import { idleState } from "@/lib/admin/action-state";

export function DeleteProductForm({ productId, productName }: { productId: string; productName: string }) {
  const [state, formAction, pending] = useActionState(deleteProductAction, idleState);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={productId} />
      <p className="text-sm leading-7 text-muted">
        محصول «{productName}» و همهٔ عکس‌هایش برای همیشه حذف می‌شوند و برنمی‌گردند. اگر فقط نمی‌خواهید در سایت دیده شود، به‌جای حذف، «نمایش در سایت» را خاموش کنید.
      </p>
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" name="confirm" required disabled={pending} className="size-4 accent-red-700" />
        مطمئنم؛ این محصول حذف شود.
      </label>
      {state.status === "error" && (
        <p role="alert" className="text-sm text-red-800">
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-xl bg-red-700 px-5 text-sm font-bold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:self-start"
      >
        {pending ? "در حال حذف…" : "حذف محصول"}
      </button>
    </form>
  );
}

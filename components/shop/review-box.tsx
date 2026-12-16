"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { loadReviewStateAction, submitReviewAction, type ReviewStateResult } from "@/actions/shop/reviews";
import { idleState } from "@/lib/admin/action-state";
import { REVIEW_MAX_LENGTH, REVIEW_MIN_LENGTH, REVIEW_STATUS_LABELS } from "@/lib/shop/reviews";
import { Stars } from "./stars";

const field =
  "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground transition-colors focus:border-accent-strong focus:outline-2 focus:outline-offset-0 focus:outline-accent/40";

/**
 * The product page is cached for everyone, so what THIS visitor may do (sign in, review, or nothing) is asked after the
 * page loads. Until the answer arrives nothing is shown, so the layout does not jump for visitors who cannot review.
 */
export function ReviewBox({ productId, productPath }: { productId: string; productPath: string }) {
  const [result, setResult] = useState<ReviewStateResult | null>(null);
  const [state, action, pending] = useActionState(submitReviewAction, idleState);
  const [rating, setRating] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadReviewStateAction(productId)
      .then((value) => {
        if (!cancelled) setResult(value);
      })
      .catch(() => {
        if (!cancelled) setResult({ status: "unavailable" });
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  if (!result || result.status === "unavailable") return null;

  if (result.status === "anonymous") {
    return (
      <p className="text-sm leading-7 text-muted">
        اگر این محصول را خریده‌اید،{" "}
        <Link href={`/account/login?next=${encodeURIComponent(productPath)}`} className="font-bold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-accent">
          وارد شوید
        </Link>{" "}
        و نظرتان را بنویسید.
      </p>
    );
  }

  const review = result.review;
  if (review.state === "not_purchased") {
    return <p className="text-sm leading-7 text-muted">نظر دادن برای کسانی است که این محصول را خریده و تحویل گرفته‌اند.</p>;
  }

  if (review.state === "already_reviewed" || state.status === "success") {
    return (
      <div role="status" className="rounded-xl border border-teal-700/30 bg-teal-50 p-4 text-sm leading-7 text-teal-900">
        {state.status === "success" ? (
          <p>{state.message}</p>
        ) : (
          <>
            <p className="font-bold">نظر شما ثبت شده است ({REVIEW_STATUS_LABELS[review.state === "already_reviewed" ? review.status : "pending"]}).</p>
            {review.state === "already_reviewed" && (
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <Stars rating={review.rating} />
                <span className="whitespace-pre-line">{review.body}</span>
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <input type="hidden" name="productId" value={productId} />
      <h3 className="font-extrabold text-foreground">نظر شما دربارهٔ این محصول</h3>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-xs font-semibold text-muted">امتیاز</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-sm font-bold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                rating === n ? "border-accent-strong bg-accent/15 text-primary" : "border-border bg-surface text-foreground hover:bg-background/60"
              }`}
            >
              <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} required className="sr-only" />
              {new Intl.NumberFormat("fa-IR").format(n)} ★
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5 text-xs font-semibold text-muted">
        متن نظر ({new Intl.NumberFormat("fa-IR").format(REVIEW_MIN_LENGTH)} تا {new Intl.NumberFormat("fa-IR").format(REVIEW_MAX_LENGTH)} نویسه)
        <textarea name="body" required minLength={REVIEW_MIN_LENGTH} maxLength={REVIEW_MAX_LENGTH} rows={4} className={field} />
      </label>

      <p className="text-xs leading-6 text-muted">نظر شما بعد از بررسی مدیر نمایش داده می‌شود. فقط نام کوچک شما کنار نظر دیده می‌شود.</p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        >
          {pending ? "در حال ثبت…" : "ثبت نظر"}
        </button>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-red-800">
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}

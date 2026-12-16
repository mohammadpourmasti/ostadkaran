import { formatDay, formatNumber } from "@/lib/admin/format";
import type { PublicReviews } from "@/lib/shop/reviews";
import { ReviewBox } from "./review-box";
import { Stars } from "./stars";

/** Approved reviews (rendered into the cached page) plus the per-visitor review box (loaded in the browser). */
export function ReviewsSection({ productId, productPath, reviews }: { productId: string; productPath: string; reviews: PublicReviews }) {
  return (
    <section aria-labelledby="reviews-heading" className="mt-10 max-w-3xl">
      <h2 id="reviews-heading" className="text-xl font-extrabold text-foreground">
        نظر خریداران
      </h2>

      {reviews.count > 0 && reviews.average !== null ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <Stars rating={reviews.average} />
          <span className="font-bold text-foreground">{formatNumber(reviews.average)} از ۵</span>
          <span>({formatNumber(reviews.count)} نظر)</span>
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">هنوز نظری برای این محصول ثبت نشده است.</p>
      )}

      {reviews.items.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {reviews.items.map((review, index) => (
            <li key={`${review.created_at}-${index}`} className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars rating={review.rating} />
                <span className="text-sm font-bold text-foreground">{review.author}</span>
                <span className="text-xs text-muted">خریدار محصول</span>
                {review.created_at && <time dateTime={review.created_at} className="text-xs text-muted">{formatDay(review.created_at.slice(0, 10))}</time>}
              </div>
              <p className="mt-2 whitespace-pre-line leading-8 text-foreground/90">{review.body}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5">
        <ReviewBox productId={productId} productPath={productPath} />
      </div>
    </section>
  );
}

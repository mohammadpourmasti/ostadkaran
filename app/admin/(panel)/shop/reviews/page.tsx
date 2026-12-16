import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { ReviewModeration } from "@/components/admin/shop/review-moderation";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { Stars } from "@/components/shop/stars";
import { formatDateTime, formatNumber } from "@/lib/admin/format";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminReviews, type ReviewStatusFilter } from "@/lib/shop/review-queries";
import { REVIEW_STATUS_LABELS } from "@/lib/shop/reviews";

export const metadata: Metadata = { title: "نظرهای فروشگاه" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const PAGE_SIZE = 30;
const filters: { value: ReviewStatusFilter; label: string }[] = [
  { value: "pending", label: "در انتظار تأیید" },
  { value: "approved", label: "تأییدشده" },
  { value: "rejected", label: "ردشده" },
  { value: "all", label: "همه" },
];

function one(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function ShopReviewsPage({ searchParams }: Props) {
  await requireManager();
  const params = await searchParams;
  const status = (filters.some((f) => f.value === one(params.status)) ? one(params.status) : "pending") as ReviewStatusFilter;
  const page = Math.min(1000, Math.max(1, Number.parseInt(one(params.page), 10) || 1));

  const result = await listAdminReviews(status, page, PAGE_SIZE);

  return (
    <>
      <PageHeader title="فروشگاه" description={result.status === "ok" ? `${formatNumber(result.total)} نظر` : "نظر خریداران را بررسی کنید."} />
      <ShopTabs current="reviews" />

      {result.status === "setup_required" ? (
        <SetupRequired reason="setup" />
      ) : (
        <>
          <nav aria-label="فیلتر وضعیت نظرها" className="mb-5 flex flex-wrap gap-2">
            {filters.map((f) => (
              <Link
                key={f.value}
                href={`/admin/shop/reviews?status=${f.value}`}
                aria-current={f.value === status ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent ${
                  f.value === status ? "border-accent-strong bg-accent/15 text-primary" : "border-border bg-surface text-muted hover:bg-background/60"
                }`}
              >
                {f.label}
              </Link>
            ))}
          </nav>

          {result.rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
              <p className="font-bold text-foreground">{status === "pending" ? "نظر تازه‌ای در انتظار تأیید نیست" : "نظری با این وضعیت نیست"}</p>
              <p className="mt-1 text-sm text-muted">فقط مشتری‌هایی که سفارششان تحویل شده نظر می‌دهند.</p>
            </div>
          ) : (
            <ul className="grid gap-3">
              {result.rows.map((review) => (
                <li key={review.id} className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars rating={review.rating} />
                    <span className="text-sm font-bold text-foreground">{review.author}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.7rem] font-semibold text-slate-800">{REVIEW_STATUS_LABELS[review.status]}</span>
                    <span className="text-xs text-muted">{formatDateTime(review.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    محصول:{" "}
                    <span className="font-semibold text-foreground">{review.product_name}</span>
                  </p>
                  <p className="mt-3 whitespace-pre-line leading-8 text-foreground/90">{review.body}</p>
                  <div className="mt-4">
                    <ReviewModeration id={review.id} status={review.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {result.total > PAGE_SIZE && (
            <nav aria-label="صفحه‌بندی" className="mt-5 flex items-center justify-between gap-3 text-sm">
              {page > 1 ? (
                <Link href={`/admin/shop/reviews?status=${status}&page=${page - 1}`} rel="prev" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60">
                  قبلی
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">
                صفحهٔ {formatNumber(page)} از {formatNumber(Math.ceil(result.total / PAGE_SIZE))}
              </span>
              {page * PAGE_SIZE < result.total ? (
                <Link href={`/admin/shop/reviews?status=${status}&page=${page + 1}`} rel="next" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 font-semibold hover:bg-background/60">
                  بعدی
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}

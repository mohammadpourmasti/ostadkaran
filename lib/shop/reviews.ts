// Customer reviews: shared rules (pure, safe on server and client). The database enforces the same limits.

export const REVIEW_MIN_LENGTH = 10;
export const REVIEW_MAX_LENGTH = 1000;

export type ReviewInput = { rating: number; body: string };

export function parseReviewInput(formData: FormData): { ok: true; value: ReviewInput } | { ok: false; message: string } {
  const rating = Number(formData.get("rating"));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, message: "امتیاز را از ۱ تا ۵ انتخاب کنید." };
  // Collapse runs of blank lines; the text is shown as plain text (never HTML).
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length < REVIEW_MIN_LENGTH) return { ok: false, message: `نظر باید دست‌کم ${REVIEW_MIN_LENGTH} نویسه باشد.` };
  if (body.length > REVIEW_MAX_LENGTH) return { ok: false, message: `نظر حداکثر ${REVIEW_MAX_LENGTH} نویسه است.` };
  return { ok: true, value: { rating, body } };
}

export type PublicReview = { rating: number; body: string; created_at: string; author: string };
export type PublicReviews = { count: number; average: number | null; items: PublicReview[] };

export const NO_REVIEWS: PublicReviews = { count: 0, average: null, items: [] };

/** Reads the database answer defensively: anything unexpected becomes "no reviews". */
export function normaliseReviews(raw: unknown): PublicReviews {
  if (!raw || typeof raw !== "object") return NO_REVIEWS;
  const data = raw as { count?: unknown; average?: unknown; items?: unknown };
  const count = Number(data.count);
  const average = data.average === null || data.average === undefined ? null : Number(data.average);
  if (!Number.isFinite(count) || count < 1 || average === null || !Number.isFinite(average)) return NO_REVIEWS;
  const items = Array.isArray(data.items)
    ? data.items
        .filter((item): item is PublicReview => Boolean(item) && typeof item === "object")
        .map((item) => ({
          rating: Math.min(5, Math.max(1, Math.round(Number(item.rating)) || 1)),
          body: String(item.body ?? ""),
          created_at: String(item.created_at ?? ""),
          author: String(item.author ?? "خریدار"),
        }))
    : [];
  return { count: Math.floor(count), average, items };
}

export type ReviewState =
  | { state: "ok" }
  | { state: "not_purchased" }
  | { state: "already_reviewed"; status: "pending" | "approved" | "rejected"; rating: number; body: string };

export const REVIEW_STATUS_LABELS = { pending: "در انتظار تأیید", approved: "تأییدشده", rejected: "ردشده" } as const;

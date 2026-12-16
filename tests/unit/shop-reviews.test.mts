import assert from "node:assert/strict";
import { test } from "node:test";
import { productJsonLd } from "@/lib/seo/product-schema";
import type { PublicProduct } from "@/lib/shop/catalog";
import { NO_REVIEWS, normaliseReviews, parseReviewInput } from "@/lib/shop/reviews";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

test("a review needs a 1-5 rating and 10-1000 characters", () => {
  assert.deepEqual(parseReviewInput(form({ rating: "5", body: "کیفیت بسیار خوب بود" })), { ok: true, value: { rating: 5, body: "کیفیت بسیار خوب بود" } });
  for (const rating of ["0", "6", "3.5", "", "abc"]) {
    assert.equal(parseReviewInput(form({ rating, body: "کیفیت بسیار خوب بود" })).ok, false, `rating ${rating}`);
  }
  assert.equal(parseReviewInput(form({ rating: "4", body: "کوتاه" })).ok, false);
  assert.equal(parseReviewInput(form({ rating: "4", body: "   ".repeat(10) })).ok, false);
  assert.equal(parseReviewInput(form({ rating: "4", body: "ب".repeat(1001) })).ok, false);
  assert.equal(parseReviewInput(form({ rating: "4", body: "ب".repeat(1000) })).ok, true);
});

test("the review text keeps its words but loses extra blank lines", () => {
  const parsed = parseReviewInput(form({ rating: "5", body: "  خط اول خوب بود\r\n\r\n\r\n\r\nخط دوم هم خوب  " }));
  assert.ok(parsed.ok);
  assert.equal(parsed.value.body, "خط اول خوب بود\n\nخط دوم هم خوب");
});

test("unexpected database answers become 'no reviews'", () => {
  for (const raw of [null, undefined, 5, "x", {}, { count: 0, average: null, items: [] }, { count: "x", average: 4 }, { count: 2, average: null }]) {
    assert.deepEqual(normaliseReviews(raw), NO_REVIEWS);
  }
  const ok = normaliseReviews({ count: 2, average: "4.5", items: [{ rating: 9, body: "متن", created_at: "2026-12-16T10:00:00Z", author: "علی" }, null] });
  assert.equal(ok.count, 2);
  assert.equal(ok.average, 4.5);
  assert.equal(ok.items.length, 1);
  assert.equal(ok.items[0].rating, 5);
});

const product = {
  id: "1", slug: "p1", sku: null, name: "محصول", short_description: null, description: null, price_toman: 1000, list_price_toman: 1000,
  stock: 1, appliances: [], brands: [], updated_at: "2026-12-16", category: null, images: [],
} as PublicProduct;

test("rating data is added to the product schema only when real approved reviews exist", () => {
  assert.equal("aggregateRating" in productJsonLd(product), false);
  assert.equal("aggregateRating" in productJsonLd(product, NO_REVIEWS), false);
  const withReviews = productJsonLd(product, { count: 2, average: 4.5, items: [{ rating: 5, body: "عالی بود", created_at: "2026-12-16T10:00:00Z", author: "علی" }] });
  assert.deepEqual(withReviews.aggregateRating, { "@type": "AggregateRating", ratingValue: "4.5", reviewCount: "2", bestRating: "5", worstRating: "1" });
  assert.equal((withReviews.review as unknown[]).length, 1);
});

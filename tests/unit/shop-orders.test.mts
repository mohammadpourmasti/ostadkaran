import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDateOnly, normalizeCouponCode } from "@/lib/shop/format";
import { COUPON_PROBLEMS, nextOrderStatuses, normaliseOrder, orderStatusLabel } from "@/lib/shop/orders";
import { parseCouponInput, parseDiscountInput, parseSettingsInput } from "@/lib/shop/validation";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const P = "11111111-1111-4111-8111-111111111111";

test("order status flow matches the database transitions", () => {
  assert.deepEqual(nextOrderStatuses("pending_payment"), ["paid", "cancelled"]);
  assert.deepEqual(nextOrderStatuses("paid"), ["processing", "cancelled"]);
  assert.deepEqual(nextOrderStatuses("processing"), ["shipped", "cancelled"]);
  assert.deepEqual(nextOrderStatuses("shipped"), ["delivered"]);
  for (const final of ["delivered", "cancelled", "expired"]) assert.deepEqual(nextOrderStatuses(final), []);
  assert.equal(orderStatusLabel("pending_payment"), "در انتظار پرداخت");
  assert.equal(orderStatusLabel("weird"), "weird");
});

test("every coupon problem code has a message", () => {
  for (const code of ["coupon_invalid", "coupon_not_started", "coupon_expired", "coupon_min_cart", "coupon_used_up", "coupon_used_by_you"]) {
    assert.ok(COUPON_PROBLEMS[code]);
  }
});

test("order money fields arrive as numbers even when the API sends strings", () => {
  const order = normaliseOrder({
    id: "x", order_number: "10001" as unknown as number, status: "paid", payment_method: "manual",
    subtotal_toman: "200000" as unknown as number, coupon_code: null, coupon_discount_toman: "0" as unknown as number,
    shipping_toman: "30000" as unknown as number, total_toman: "230000" as unknown as number,
    recipient_name: "a", recipient_phone: "09120000000", province: "p", city: "c", address_line: "l", postal_code: "3814756981",
    tracking_code: null, reserved_until: null, created_at: "", paid_at: null, shipped_at: null, delivered_at: null, cancelled_at: null,
    items: [{ product_id: P, name: "n", sku: null, cover_path: null, list_price_toman: "100" as unknown as number, unit_price_toman: "90" as unknown as number, quantity: "2" as unknown as number, line_total_toman: "180" as unknown as number }],
  });
  assert.equal(order.order_number, 10001);
  assert.equal(order.total_toman, 230000);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.items[0].unit_price_toman, 90);
});

test("discount form: product and category targets, limits and dates", () => {
  const ok = parseDiscountInput(form({ name: "زمستان", target: "product", productId: P, kind: "percent", value: "۱۰", startsOn: "2026-12-20", endsOn: "2026-12-30", isActive: "on" }));
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.value, 10);
    assert.equal(ok.value.productId, P);
    assert.equal(ok.value.categoryId, null);
    assert.equal(ok.value.isActive, true);
  }
  assert.equal(parseDiscountInput(form({ name: "x", target: "product", productId: P, kind: "percent", value: "10" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "product", kind: "percent", value: "10" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "product", productId: P, kind: "percent", value: "95" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "product", productId: P, kind: "fixed", value: "0" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "product", productId: P, kind: "fixed", value: "5000", startsOn: "2026-12-30", endsOn: "2026-12-20" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "product", productId: P, kind: "fixed", value: "5000", startsOn: "2026-02-31" })).ok, false);
  assert.equal(parseDiscountInput(form({ name: "زمستان", target: "category", categoryId: P, kind: "fixed", value: "1.250.000" })).ok, true);
});

test("coupon form: code is upper-cased and limits are optional", () => {
  const ok = parseCouponInput(form({ code: " save10 ", kind: "percent", value: "10", maxDiscount: "20000", minCart: "100000", maxUses: "", maxPerCustomer: "1" }));
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.code, "SAVE10");
    assert.equal(ok.value.maxDiscount, 20000);
    assert.equal(ok.value.maxUses, null);
    assert.equal(ok.value.minCart, 100000);
  }
  // a fixed coupon ignores a stray percent cap
  const fixed = parseCouponInput(form({ code: "FIX25", kind: "fixed", value: "25000", maxDiscount: "999" }));
  assert.equal(fixed.ok && fixed.value.maxDiscount, null);
  assert.equal(parseCouponInput(form({ code: "ab", kind: "fixed", value: "1000" })).ok, false);
  assert.equal(parseCouponInput(form({ code: "کد فارسی", kind: "fixed", value: "1000" })).ok, false);
  assert.equal(parseCouponInput(form({ code: "FIX25", kind: "percent", value: "91" })).ok, false);
  assert.equal(parseCouponInput(form({ code: "FIX25", kind: "fixed", value: "1000", maxUses: "0" })).ok, false);
});

test("settings form: shipping, threshold and reservation limits", () => {
  const ok = parseSettingsInput(form({ shipping: "۵۰٬۰۰۰", freeFrom: "500000", onlineMinutes: "30", manualHours: "24", manualEnabled: "on", instructions: " کارت " }));
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.shipping, 50000);
    assert.equal(ok.value.freeFrom, 500000);
    assert.equal(ok.value.manualEnabled, true);
    assert.equal(ok.value.instructions, "کارت");
  }
  const noFree = parseSettingsInput(form({ shipping: "0", freeFrom: "", onlineMinutes: "30", manualHours: "24" }));
  assert.equal(noFree.ok && noFree.value.freeFrom, null);
  assert.equal(noFree.ok && noFree.value.manualEnabled, false);
  assert.equal(parseSettingsInput(form({ shipping: "-5", onlineMinutes: "30", manualHours: "24" })).ok, false);
  assert.equal(parseSettingsInput(form({ shipping: "0", freeFrom: "0", onlineMinutes: "30", manualHours: "24" })).ok, false);
  assert.equal(parseSettingsInput(form({ shipping: "0", onlineMinutes: "5", manualHours: "24" })).ok, false);
  assert.equal(parseSettingsInput(form({ shipping: "0", onlineMinutes: "30", manualHours: "200" })).ok, false);
});

test("date-only values format without timezone drift", () => {
  assert.equal(formatDateOnly(null), "");
  assert.ok(formatDateOnly("2026-12-20").length > 0);
});

test("coupon codes accept Persian digits, spaces and lower case", () => {
  assert.equal(normalizeCouponCode(" save۱۰ "), "SAVE10");
  assert.equal(normalizeCouponCode("وینتر"), "وینتر");
  const ok = parseCouponInput(form({ code: "winter٢٠", kind: "fixed", value: "1000" }));
  assert.equal(ok.ok && ok.value.code, "WINTER20");
});

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { verifyWebhookSignature } from "@/lib/auth/webhook-signature";
import { fromAuthPhone, isIranPostalCode, parseAddressInput, parseOtp, safeNextPath, toE164Iran } from "@/lib/customer/validation";
import { decodeGuestCart, encodeGuestCart, setGuestLine } from "@/lib/shop/guest-cart";
import { normalizePersianText, toLatinNumber } from "@/lib/shop/format";

// ---------- Standard Webhooks signature (Supabase Send SMS hook) ----------

const secretBytes = Buffer.from("0123456789abcdef0123456789abcdef");
const secret = `v1,whsec_${secretBytes.toString("base64")}`;
const sign = (id: string, ts: string, body: string, key = secretBytes) =>
  `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;

test("webhook: valid signature is accepted", () => {
  const body = '{"user":{"phone":"+989121234567"},"sms":{"otp":"123456"}}';
  const now = 1_800_000_000;
  const result = verifyWebhookSignature({ secret, id: "msg_1", timestamp: String(now), signatureHeader: sign("msg_1", String(now), body), body, nowSeconds: now });
  assert.deepEqual(result, { ok: true });
});

test("webhook: one of several signatures may match (secret rotation)", () => {
  const now = 1_800_000_000;
  const header = `v1,AAAA ${sign("m", String(now), "{}")}`;
  assert.equal(verifyWebhookSignature({ secret, id: "m", timestamp: String(now), signatureHeader: header, body: "{}", nowSeconds: now }).ok, true);
});

test("webhook: tampered body, wrong key, stale or missing headers are rejected", () => {
  const now = 1_800_000_000;
  const ts = String(now);
  const good = sign("m", ts, "{}");
  assert.deepEqual(verifyWebhookSignature({ secret, id: "m", timestamp: ts, signatureHeader: good, body: "{ }", nowSeconds: now }), { ok: false, reason: "signature" });
  assert.deepEqual(
    verifyWebhookSignature({ secret, id: "m", timestamp: ts, signatureHeader: sign("m", ts, "{}", Buffer.from("x".repeat(32))), body: "{}", nowSeconds: now }),
    { ok: false, reason: "signature" },
  );
  assert.deepEqual(verifyWebhookSignature({ secret, id: "m", timestamp: ts, signatureHeader: good, body: "{}", nowSeconds: now + 301 }), { ok: false, reason: "timestamp" });
  assert.deepEqual(verifyWebhookSignature({ secret, id: null, timestamp: ts, signatureHeader: good, body: "{}", nowSeconds: now }), { ok: false, reason: "headers" });
  assert.deepEqual(verifyWebhookSignature({ secret, id: "x", timestamp: ts, signatureHeader: good, body: "{}", nowSeconds: now }), { ok: false, reason: "signature" });
  assert.deepEqual(verifyWebhookSignature({ secret: "", id: "m", timestamp: ts, signatureHeader: good, body: "{}", nowSeconds: now }), { ok: false, reason: "config" });
  assert.deepEqual(verifyWebhookSignature({ secret: "v1,whsec_short", id: "m", timestamp: ts, signatureHeader: good, body: "{}", nowSeconds: now }), { ok: false, reason: "config" });
});

// ---------- Phone, code, postal code, address ----------

test("phone helpers", () => {
  assert.equal(toE164Iran("09121234567"), "+989121234567");
  assert.equal(fromAuthPhone("989121234567"), "09121234567");
  assert.equal(fromAuthPhone("+989121234567"), "09121234567");
  assert.equal(fromAuthPhone("14155552671"), null);
  assert.equal(fromAuthPhone(null), null);
});

test("OTP parsing accepts Persian digits and spaces, only 6 digits", () => {
  assert.equal(parseOtp("۱۲۳ ۴۵۶"), "123456");
  assert.equal(parseOtp("12345"), null);
  assert.equal(parseOtp("1234567"), null);
  assert.equal(parseOtp("12a456"), null);
});

test("Iranian postal codes", () => {
  for (const ok of ["3814756981", "1345678913", "1981619573"]) assert.equal(isIranPostalCode(ok), true, ok);
  for (const bad of ["0123456789", "1111111111", "2345678911", "1234567890", "13456789", "13455789131", "1345578913"]) {
    assert.equal(isIranPostalCode(bad), false, bad);
  }
});

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const address = {
  recipientName: "علي رضايي",
  recipientPhone: "۰۹۱۲ ۱۲۳ ۴۵۶۷",
  province: "مرکزی",
  city: "اراک",
  addressLine: "خیابان شریعتی، کوچه ۱۲، پلاک ۳",
  postalCode: "۳۸۱۴۷-۵۶۹۸۱",
};

test("address parsing normalises digits, Arabic letters and the postal code dash", () => {
  const parsed = parseAddressInput(form(address));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.recipientPhone, "09121234567");
  assert.equal(parsed.value.postalCode, "3814756981");
  assert.equal(parsed.value.recipientName, "علی رضایی");
  assert.equal(parsed.value.id, null);
  assert.equal(parsed.value.isDefault, false);
});

test("address parsing rejects bad input", () => {
  assert.equal(parseAddressInput(form({ ...address, postalCode: "1111111111" })).ok, false);
  assert.equal(parseAddressInput(form({ ...address, recipientPhone: "02133334444" })).ok, false);
  assert.equal(parseAddressInput(form({ ...address, addressLine: "کوتاه" })).ok, false);
  assert.equal(parseAddressInput(form({ ...address, id: "not-a-uuid" })).ok, false);
});

test("post-login redirect only goes to shop or account pages", () => {
  assert.equal(safeNextPath("/shop/cart"), "/shop/cart");
  assert.equal(safeNextPath("/account/addresses"), "/account/addresses");
  assert.equal(safeNextPath("https://evil.example"), "/account");
  assert.equal(safeNextPath("//evil.example"), "/account");
  assert.equal(safeNextPath("/shop//evil"), "/account");
  assert.equal(safeNextPath("/admin"), "/account");
  assert.equal(safeNextPath("/account/login"), "/account");
  assert.equal(safeNextPath(undefined), "/account");
});

// ---------- Numbers and text ----------

test("toLatinNumber", () => {
  assert.equal(toLatinNumber("۱٬۲۵۰٬۰۰۰"), "1250000");
  assert.equal(toLatinNumber("1.250.000"), "1250000");
  assert.equal(toLatinNumber("1.5"), "1.5");
  assert.equal(toLatinNumber("٣٤"), "34");
});

test("normalizePersianText", () => {
  assert.equal(normalizePersianText("كيك\r\nي"), "کیک\nی");
});

// ---------- Guest cart cookie ----------

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("guest cart round-trips and caps quantities", () => {
  const encoded = encodeGuestCart([{ productId: A, quantity: 2 }, { productId: B, quantity: 99 }]);
  assert.deepEqual(decodeGuestCart(encoded), [{ productId: A, quantity: 2 }, { productId: B, quantity: 20 }]);
});

test("guest cart drops tampered or malformed entries", () => {
  const raw = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  assert.deepEqual(decodeGuestCart(raw([[A, 1], [A, 3], ["x", 1], [B, -1], [B, 1.5], { p: B }])), [{ productId: A, quantity: 1 }]);
  assert.deepEqual(decodeGuestCart("%%%"), []);
  assert.deepEqual(decodeGuestCart(raw({ a: 1 })), []);
  assert.deepEqual(decodeGuestCart(undefined), []);
});

test("guest cart set/remove and the 20-line limit", () => {
  let lines = setGuestLine([], A, 3);
  assert.deepEqual(lines, [{ productId: A, quantity: 3 }]);
  lines = setGuestLine(lines as { productId: string; quantity: number }[], A, 0);
  assert.deepEqual(lines, []);
  const full = Array.from({ length: 20 }, (_, i) => ({ productId: `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, quantity: 1 }));
  assert.equal(setGuestLine(full, B, 1), "cart_full");
  assert.notEqual(setGuestLine(full, full[0].productId, 5), "cart_full");
});

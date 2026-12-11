import assert from "node:assert/strict";
import test from "node:test";
import { createKavenegarProvider } from "@/lib/sms/providers/kavenegar";

const env = { SMS_API_KEY: "ABC123=", SMS_OTP_TEMPLATE: "ostadkaranotp" };
const message = { to: "09120000000", text: "unused", idempotencyKey: "auth_otp:abc", template: "auth_otp" as const, params: { code: "123456" } };

function fake(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const ok = { return: { status: 200 }, entries: [{ messageid: 8792343, status: 5 }] };

test("sends the sign-in code through verify/lookup", async () => {
  const { calls, fetchImpl } = fake(200, ok);
  const outcome = await createKavenegarProvider({ env, fetchImpl }).send(message);
  assert.deepEqual(outcome, { status: "sent", providerMessageId: "8792343" });
  assert.equal(calls[0].url, "https://api.kavenegar.com/v1/ABC123=/verify/lookup.json");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(String(calls[0].init.body), "receptor=09120000000&token=123456&template=ostadkaranotp");
});

test("reports provider rejections with a short code", async () => {
  const provider = createKavenegarProvider({ env, fetchImpl: fake(418, { return: { status: 418 }, entries: null }).fetchImpl });
  assert.deepEqual(await provider.send(message), { status: "failed", errorCode: "kavenegar_418" });
});

test("a blocked or failed message is not reported as sent", async () => {
  const body = { return: { status: 200 }, entries: [{ messageid: 1, status: 14 }] };
  const provider = createKavenegarProvider({ env, fetchImpl: fake(200, body).fetchImpl });
  assert.deepEqual(await provider.send(message), { status: "failed", errorCode: "kavenegar_delivery_14" });
});

test("network errors and non-JSON replies never leak the key", async () => {
  const throwing = (async () => {
    throw new Error("failed to fetch https://api.kavenegar.com/v1/ABC123=/verify/lookup.json");
  }) as unknown as typeof fetch;
  for (const fetchImpl of [throwing, fake(502, "<html>bad gateway</html>").fetchImpl]) {
    const outcome = await createKavenegarProvider({ env, fetchImpl }).send(message);
    assert.deepEqual(outcome, { status: "failed", errorCode: "kavenegar_unreachable" });
  }
});

test("missing settings and other message kinds never reach the network", async () => {
  const { calls, fetchImpl } = fake(200, ok);
  for (const bad of [{}, { ...env, SMS_API_KEY: "a/b" }, { ...env, SMS_OTP_TEMPLATE: "bad_name" }]) {
    const outcome = await createKavenegarProvider({ env: bad, fetchImpl }).send(message);
    assert.deepEqual(outcome, { status: "failed", errorCode: "kavenegar_not_configured" });
  }
  const other = await createKavenegarProvider({ env, fetchImpl }).send({ ...message, template: "assignment_new" });
  assert.deepEqual(other, { status: "failed", errorCode: "kavenegar_template_unsupported" });
  assert.equal(calls.length, 0);
});

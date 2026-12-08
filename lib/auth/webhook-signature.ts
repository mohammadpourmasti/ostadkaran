// Standard Webhooks signature check (https://www.standardwebhooks.com), used by Supabase Auth HTTP hooks.
// Signed content: "<webhook-id>.<webhook-timestamp>.<raw body>", HMAC-SHA256 with the base64-decoded secret,
// base64 signature; the header holds one or more space-separated "v1,<signature>" entries.
// Pure (node:crypto only) so it can be unit-tested without Next.

import { createHmac, timingSafeEqual } from "node:crypto";

/** Allowed clock difference between Supabase and this server. */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export type WebhookCheck = { ok: true } | { ok: false; reason: "config" | "headers" | "timestamp" | "signature" };

/** Accepts the secret as shown in the dashboard ("v1,whsec_<base64>") or just "whsec_<base64>" / "<base64>". */
function secretBytes(secret: string): Buffer | null {
  const raw = secret.trim().replace(/^v1,/, "").replace(/^whsec_/, "");
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  const bytes = Buffer.from(raw, "base64");
  return bytes.length >= 16 ? bytes : null;
}

export function verifyWebhookSignature(input: {
  secret: string | undefined;
  id: string | null;
  timestamp: string | null;
  signatureHeader: string | null;
  body: string;
  nowSeconds?: number;
}): WebhookCheck {
  const key = input.secret ? secretBytes(input.secret) : null;
  if (!key) return { ok: false, reason: "config" };
  if (!input.id || !input.timestamp || !input.signatureHeader) return { ok: false, reason: "headers" };
  if (!/^\d{1,12}$/.test(input.timestamp)) return { ok: false, reason: "timestamp" };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(input.timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "timestamp" };

  const expected = createHmac("sha256", key).update(`${input.id}.${input.timestamp}.${input.body}`).digest();
  for (const entry of input.signatureHeader.split(" ")) {
    const [version, signature] = entry.split(",", 2);
    if (version !== "v1" || !signature) continue;
    const given = Buffer.from(signature, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return { ok: true };
  }
  return { ok: false, reason: "signature" };
}

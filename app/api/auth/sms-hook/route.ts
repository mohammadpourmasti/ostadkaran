import { NextResponse } from "next/server";
import { normalizeIranMobile, maskPhone } from "@/lib/admin/phone";
import { verifyWebhookSignature } from "@/lib/auth/webhook-signature";
import { sendSms } from "@/lib/sms/service";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/*
 * Supabase Auth "Send SMS" hook (Authentication > Hooks > Send SMS, type HTTPS).
 *
 * Supabase generates the 6-digit code, stores and verifies it, enforces expiry and its own rate limits; it only asks
 * this endpoint to DELIVER the code. We deliver through lib/sms (provider-independent adapter), so changing the Iranian
 * SMS provider never touches authentication or account code.
 *
 * Security:
 *   - Every request must carry a valid Standard Webhooks signature made with SUPABASE_AUTH_SMS_HOOK_SECRET (the
 *     "v1,whsec_..." value shown when the hook is created). Unsigned, stale or forged requests get 401.
 *   - The code is never logged or stored. The outbox keeps template + masked number only.
 *   - Staff accounts (any staff_profiles row) never get a code, so phone sign-in can never open a staff account.
 *   - If no SMS provider is configured, the hook FAILS (Supabase then reports the sign-in as failed). It never claims a
 *     delivery that did not happen.
 *   - Development only (NODE_ENV !== "production" AND AUTH_SMS_DEV_MODE=log): the code is printed to the server
 *     console instead of being sent. This switch is ignored in production builds.
 */

export const dynamic = "force-dynamic";

function reply(status: number, message?: string) {
  // Supabase requires a JSON content type on every response, including errors.
  return NextResponse.json(message ? { error: { http_code: status, message } } : {}, { status });
}

type HookPayload = { user?: { id?: unknown; phone?: unknown }; sms?: { otp?: unknown } };

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > 20_000) return reply(413, "payload_too_large");
  const body = await request.text();
  if (body.length > 20_000) return reply(413, "payload_too_large");

  const check = verifyWebhookSignature({
    secret: process.env.SUPABASE_AUTH_SMS_HOOK_SECRET,
    id: request.headers.get("webhook-id"),
    timestamp: request.headers.get("webhook-timestamp"),
    signatureHeader: request.headers.get("webhook-signature"),
    body,
  });
  if (!check.ok) {
    if (check.reason === "config") console.error("[auth-sms-hook] SUPABASE_AUTH_SMS_HOOK_SECRET missing or malformed");
    return reply(check.reason === "config" ? 500 : 401, check.reason === "config" ? "hook_not_configured" : "invalid_signature");
  }

  let payload: HookPayload;
  try {
    payload = JSON.parse(body) as HookPayload;
  } catch {
    return reply(400, "invalid_payload");
  }

  const rawPhone = typeof payload.user?.phone === "string" ? payload.user.phone : "";
  const phone = normalizeIranMobile(rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`);
  const code = typeof payload.sms?.otp === "string" ? payload.sms.otp : "";
  if (!phone) return reply(400, "unsupported_phone"); // this shop only serves Iranian mobile numbers
  if (!/^\d{4,10}$/.test(code)) return reply(400, "invalid_code");

  // Phone sign-in is for customers only. A staff account must never receive a sign-in code, even if its Auth user
  // has a phone number: that would let someone sign in to a staff account without its password. The user id comes
  // from Supabase's signed payload, not from a browser.
  const userId = typeof payload.user?.id === "string" ? payload.user.id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return reply(400, "invalid_user");
  try {
    const { data: staff, error } = await createSupabaseAdminClient().from("staff_profiles").select("user_id").eq("user_id", userId).maybeSingle();
    if (error) return reply(500, "staff_check_failed");
    if (staff) {
      console.warn("[auth-sms-hook] refused sign-in code for a staff account", { to: maskPhone(phone) });
      return reply(400, "staff_account");
    }
  } catch {
    return reply(500, "staff_check_failed");
  }

  if (process.env.NODE_ENV !== "production" && process.env.AUTH_SMS_DEV_MODE === "log") {
    console.info(`[auth-sms-hook][DEV ONLY] sign-in code for ${maskPhone(phone)}: ${code}`);
    return reply(200);
  }

  const outcome = await sendSms({
    template: "auth_otp",
    to: phone,
    params: { code },
    // Supabase may retry with the same webhook-id: the outbox key makes sure one code is never sent twice.
    idempotencyKey: `auth_otp:${request.headers.get("webhook-id")}`,
  });

  if (outcome.status === "sent") return reply(200);
  // A duplicate webhook-id means an earlier attempt for the same code was already made; whether it reached the phone
  // is unknown here, so it is reported as not confirmed rather than claimed as delivered (the customer can resend).
  // disabled / not_configured / failed are reported as failures so the customer sees "SMS could not be sent".
  const reason =
    outcome.status === "skipped"
      ? outcome.reason === "duplicate"
        ? "sms_retry_not_confirmed"
        : "sms_not_configured"
      : "sms_send_failed";
  return reply(500, reason);
}

import type { SmsOutcome, SmsProvider } from "../types";

/*
 * Kavenegar adapter (https://kavenegar.com/rest.html, "verify/lookup"). Only the customer sign-in code (auth_otp) is
 * supported: it goes through an approved template in the Kavenegar panel, so no sender line is needed. Other message
 * kinds report "failed" instead of pretending to be sent.
 *
 * The API key is part of the request URL (Kavenegar's design), so the URL, the response text and fetch errors are
 * never logged or returned: only a short error code leaves this file.
 */

// Supabase gives the Send SMS hook about 5 seconds in total; leave room for the database calls around this request.
const TIMEOUT_MS = 3500;

// entries[].status values that mean the message will not arrive (failed, undelivered, cancelled, blocked).
const DEAD_STATUSES = [6, 11, 13, 14];

type LookupResponse = { return?: { status?: unknown }; entries?: Array<{ messageid?: unknown; status?: unknown }> | null };

const failed = (errorCode: string): SmsOutcome => ({ status: "failed", errorCode });

export function createKavenegarProvider(options: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {}): SmsProvider {
  return {
    id: "kavenegar",
    async send(message) {
      const env = options.env ?? process.env;
      const apiKey = (env.SMS_API_KEY ?? "").trim();
      const template = (env.SMS_OTP_TEMPLATE ?? "").trim();

      if (message.template !== "auth_otp") return failed("kavenegar_template_unsupported");
      // The key goes into the URL path, so anything but plain characters is refused.
      if (!/^[A-Za-z0-9+=]+$/.test(apiKey) || !/^[A-Za-z0-9-]+$/.test(template)) return failed("kavenegar_not_configured");

      let response: Response;
      let data: LookupResponse;
      try {
        response = await (options.fetchImpl ?? fetch)(`https://api.kavenegar.com/v1/${apiKey}/verify/lookup.json`, {
          method: "POST",
          body: new URLSearchParams({ receptor: message.to, token: message.params.code ?? "", template }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "error",
          cache: "no-store",
        });
        data = (await response.json()) as LookupResponse;
      } catch {
        return failed("kavenegar_unreachable");
      }

      const status = data?.return?.status;
      if (!response.ok || status !== 200) return failed(`kavenegar_${typeof status === "number" ? status : response.status}`);

      const entry = data.entries?.[0];
      if (typeof entry?.status === "number" && DEAD_STATUSES.includes(entry.status)) return failed(`kavenegar_delivery_${entry.status}`);
      const messageId = entry?.messageid;
      return { status: "sent", providerMessageId: typeof messageId === "number" || typeof messageId === "string" ? String(messageId) : null };
    },
  };
}

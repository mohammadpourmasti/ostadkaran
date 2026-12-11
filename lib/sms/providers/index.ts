import "server-only";

import type { SmsProvider } from "../types";
import { disabledProvider } from "./disabled";
import { createKavenegarProvider } from "./kavenegar";

/**
 * Registry of provider adapters, keyed by the value of SMS_PROVIDER. Nothing is sent unless SMS_ENABLED=true and the
 * provider is named here. To add another provider, see docs/sms-integration.md.
 */
const registry: Record<string, () => SmsProvider> = {
  kavenegar: () => createKavenegarProvider(),
};

export function resolveProvider(id: string): SmsProvider | null {
  const factory = registry[id];
  return factory ? factory() : null;
}

export { disabledProvider };

// Visitor statistics are OFF until an ID is set at build time. IDs are validated because they are written into an
// inline script.
const gaRaw = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";
const clarityRaw = process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID ?? "";

export function validGaId(value: string): string | null {
  return /^G-[A-Z0-9]{4,20}$/.test(value) ? value : null;
}

export function validClarityId(value: string): string | null {
  return /^[a-z0-9]{6,20}$/.test(value) ? value : null;
}

export const gaId = validGaId(gaRaw);
export const clarityId = validClarityId(clarityRaw);

export const analyticsProviderNames = [gaId ? "Google Analytics" : null, clarityId ? "Microsoft Clarity" : null].filter(
  (name): name is string => name !== null,
);

// Staff and customer areas: no statistics are collected there.
export function isPrivatePath(pathname: string): boolean {
  return ["/admin", "/account", "/shop/cart", "/shop/checkout"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

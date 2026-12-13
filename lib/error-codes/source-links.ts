// Source links are stored in the database. Where a stored link no longer works it is corrected here, at read
// time, so visitors never follow a dead link (the stored rows can be cleaned up later).

// Bosch US answers 404 for these per-appliance pages when the address ends in a slash. Without the slash the same
// address redirects to the official error-code page of that appliance.
const boschAppliancePage =
  /^https?:\/\/(?:www\.)?bosch-home\.com\/us\/owner-support\/error-codes\/(washers|dishwashers|refrigeration|slide-in-ranges)\/?(?=$|[?#])/i;

export function currentSourceUrl(url: string | null): string | null {
  if (!url) return url;
  return url.replace(
    boschAppliancePage,
    (_match, appliance: string) => `https://www.bosch-home.com/us/owner-support/error-codes/${appliance.toLowerCase()}`,
  );
}

// Source links are stored in the database. Some manufacturer pages have since been removed; they are corrected
// here, at read time, so visitors never follow a dead link (the stored rows can be cleaned up later).

// Bosch removed the per-appliance sub-pages (…/error-codes/dishwashers/ and similar); the index page still exists.
const removedBoschSubPage = /^https?:\/\/(?:www\.)?bosch-home\.com\/us\/owner-support\/error-codes\/[^?#]+/i;
const boschIndex = "https://www.bosch-home.com/us/owner-support/error-codes/";

export function currentSourceUrl(url: string | null): string | null {
  if (!url) return url;
  return removedBoschSubPage.test(url) ? boschIndex : url;
}

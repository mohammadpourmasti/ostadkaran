// The legal and contact pages (needed for the shop and for the eNamad application). One list drives the footer links
// and the sitemap. The wording is a draft for the owner to review: it states the business's own policies.

export const legalPages = [
  { href: "/contact", label: "تماس با ما" },
  { href: "/terms", label: "قوانین و مقررات" },
  { href: "/returns", label: "شرایط بازگشت کالا" },
  { href: "/privacy", label: "حریم خصوصی" },
] as const;

/** Date of the last meaningful change to these pages (yyyy-mm-dd): shown on the page and used by the sitemap. */
export const legalUpdatedOn = "2026-12-10";

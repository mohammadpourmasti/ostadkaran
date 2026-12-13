// Site-wide identity used by metadata, robots.txt and sitemap.xml.

function resolveSiteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  }
  // Vercel system variable (hostname only) for production deployments.
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  // A real production deployment must never publish localhost canonical/sitemap/robots/JSON-LD URLs.
  if (process.env.VERCEL_ENV === "production") {
    throw new Error("NEXT_PUBLIC_SITE_URL is required in production (e.g. https://your-domain.ir, no trailing slash).");
  }
  if (process.env.NODE_ENV === "production") {
    console.warn("[site] NEXT_PUBLIC_SITE_URL is not set; falling back to http://localhost:3000. Set it before deploying.");
  }
  return "http://localhost:3000";
}

const persianDigits = "۰۱۲۳۴۵۶۷۸۹";

export function toPersianDigits(value: string) {
  return value.replace(/\d/g, (digit) => persianDigits[Number(digit)]);
}

// Builds both forms from one local number, e.g. "08634859005". `groups` splits the display digits.
function phoneNumber(local: string, groups: readonly number[]) {
  let offset = 0;
  const parts = groups.map((size) => {
    const part = local.slice(offset, offset + size);
    offset += size;
    return part;
  });
  return {
    href: `tel:+98${local.slice(1)}`,
    display: toPersianDigits(parts.join("-")),
    local,
  };
}

const mobile = phoneNumber("09188635854", [4, 3, 4]);
// Landlines keep their previously configured display format.
const landlines = [
  phoneNumber("08634859005", [3, 8]),
  phoneNumber("08634859006", [3, 8]),
  phoneNumber("08633252085", [3, 8]),
];

// The client's mobile number is the primary direct-call number (every call CTA uses `contact.phone`);
// the three business landlines stay published beside it.
const phones = [mobile, ...landlines];

export const siteConfig = {
  name: "استادکاران",
  title: "استادکاران | تعمیر و نصب لوازم خانگی در اراک و استان مرکزی",
  description:
    "استادکاران با ۳۲ سال سابقه، تعمیر و نصب لوازم خانگی ایرانی و خارجی در اراک و استان مرکزی، با ضمانت کتبی ۶ ماهه و اعلام هزینه پیش از تعمیر.",
  locale: "fa_IR",
  url: resolveSiteUrl(),
  business: {
    city: "اراک",
    region: "استان مرکزی",
    address: "اراک، پردیس یک، خیابان مددی، کوچه مرادی",
    postalCode: "3817681583",
    email: "haniheydari854@gmail.com",
    hours: "۸ صبح تا ۱۰ شب",
    duty: "کشیک شب و تعطیلات",
    experienceYears: "۳۲",
    warranty: "ضمانت کتبی ۶ ماهه",
  },
  contact: {
    phone: phones[0],
    phones,
  },
  links: {
    // Every repair CTA links here. Online submission is not connected yet (see components/repair-request).
    repairRequest: "/repair-request",
  },
} as const;

// Default Open Graph / Twitter image (1200x630). Pages that define their own `openGraph` replace the layout's
// object, so each one repeats `images: defaultOgImages`.
// TODO(owner): replace with a designed share image (logo + name) when one exists; this one is a composite of the
// existing hero artwork and technician photo, with no text.
export const defaultOgImages = [
  {
    url: "/images/og/og-default.jpg",
    width: 1200,
    height: 630,
    alt: "تکنسین استادکاران در حال تعمیر لوازم خانگی",
  },
];

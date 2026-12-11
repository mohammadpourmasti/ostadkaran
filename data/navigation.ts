import { servicePath, services } from "@/data/services";

export type NavItem = {
  label: string;
  href: string;
};

// Homepage section ids. Every section and every link below must use these.
export const sectionIds = {
  services: "services",
  repairProcess: "repair-process",
  about: "about",
  serviceAreas: "service-areas",
  faq: "faq",
  contact: "contact",
} as const;

// Header and mobile menu. The logo already links home, so there is no separate "خانه" item.
// Hash links start with "/" so they also work from other pages (e.g. /repair-request).
export const mainNavigation: readonly NavItem[] = [
  { label: "خدمات", href: `/#${sectionIds.services}` },
  { label: "مراحل تعمیر", href: `/#${sectionIds.repairProcess}` },
  { label: "درباره ما", href: `/#${sectionIds.about}` },
  { label: "سوالات متداول", href: `/#${sectionIds.faq}` },
  { label: "تماس با ما", href: `/#${sectionIds.contact}` },
  { label: "راهنمای کدهای خطا", href: "/error-codes" },
];

// Shown in the header only while the public shop is switched on (see site-header.tsx).
export const shopNavigation: NavItem = { label: "فروشگاه", href: "/shop" };

// Footer: the main items plus sections that are too minor for the header.
export const footerNavigation: readonly NavItem[] = [
  ...mainNavigation.slice(0, 3),
  { label: "بنیان‌گذار و مسئول فنی", href: "/about/founder" },
  { label: "مناطق خدمات", href: `/#${sectionIds.serviceAreas}` },
  // In the footer "تماس با ما" opens the contact page (the header keeps the homepage section).
  ...mainNavigation.slice(3).map((item) => (item.href === `/#${sectionIds.contact}` ? { ...item, href: "/contact" } : item)),
  { label: "درخواست تعمیر", href: "/repair-request" },
];

// Dropdown / mobile service list, derived from the real service pages so links are never defined twice.
export const serviceNavigation: readonly NavItem[] = services.map((service) => ({
  label: service.navTitle,
  href: servicePath(service),
}));

// Same target the "خدمات" item in mainNavigation points to; used as the "all services" link.
export const servicesOverviewHref = "/services";


export const homeNavigation: NavItem = { label: "صفحه اصلی", href: "/" };

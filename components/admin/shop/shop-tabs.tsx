import Link from "next/link";

const tabs = [
  { href: "/admin/shop", label: "محصولات", key: "products" },
  { href: "/admin/shop/categories", label: "دسته‌بندی‌ها", key: "categories" },
  { href: "/admin/shop/orders", label: "سفارش‌ها", key: "orders" },
  { href: "/admin/shop/reviews", label: "نظرها", key: "reviews" },
  { href: "/admin/shop/discounts", label: "تخفیف‌ها", key: "discounts" },
  { href: "/admin/shop/settings", label: "تنظیمات", key: "settings" },
] as const;

export function ShopTabs({ current }: { current: (typeof tabs)[number]["key"] }) {
  return (
    <nav aria-label="بخش‌های فروشگاه" className="mb-5 flex gap-1 overflow-x-auto border-b border-border sm:gap-2">
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-bold sm:px-4 transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              active ? "border-accent-strong text-primary" : "border-transparent text-muted hover:text-foreground"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

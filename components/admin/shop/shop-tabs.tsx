import Link from "next/link";

const tabs = [
  { href: "/admin/shop", label: "محصولات", key: "products" },
  { href: "/admin/shop/categories", label: "دسته‌بندی‌ها", key: "categories" },
] as const;

export function ShopTabs({ current }: { current: (typeof tabs)[number]["key"] }) {
  return (
    <nav aria-label="بخش‌های فروشگاه" className="mb-5 flex gap-2 border-b border-border">
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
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

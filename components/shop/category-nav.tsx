import Link from "next/link";
import type { PublicCategory } from "@/lib/shop/catalog";
import { shopCategoryPath } from "@/lib/shop/config";

const chip =
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function CategoryNav({ categories, current }: { categories: PublicCategory[]; current?: string }) {
  if (categories.length === 0) return null;

  return (
    <nav aria-label="دسته‌بندی محصولات" className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      <ul className="flex gap-2 sm:flex-wrap">
        <li>
          <Link
            href="/shop"
            aria-current={!current ? "page" : undefined}
            className={`${chip} ${!current ? "border-primary bg-primary text-white" : "border-border bg-surface text-foreground hover:border-accent-strong"}`}
          >
            همهٔ محصولات
          </Link>
        </li>
        {categories.map((category) => {
          const active = category.slug === current;
          return (
            <li key={category.id}>
              <Link
                href={shopCategoryPath(category.slug)}
                aria-current={active ? "page" : undefined}
                className={`${chip} ${active ? "border-primary bg-primary text-white" : "border-border bg-surface text-foreground hover:border-accent-strong"}`}
              >
                {category.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

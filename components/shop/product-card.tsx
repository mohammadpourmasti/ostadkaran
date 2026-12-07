import Image from "next/image";
import Link from "next/link";
import type { PublicProduct } from "@/lib/shop/catalog";
import { productImageUrl, shopProductPath } from "@/lib/shop/config";
import { formatToman } from "@/lib/shop/format";

export function ProductCard({ product, priority = false }: { product: PublicProduct; priority?: boolean }) {
  const cover = product.images[0];
  const available = product.stock > 0;

  return (
    <Link
      href={shopProductPath(product.slug)}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-sm transition hover:-translate-y-0.5 hover:border-accent-strong hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="relative block aspect-square bg-white">
        {cover ? (
          <Image
            src={productImageUrl(cover.storage_path)}
            alt={cover.alt || product.name}
            fill
            priority={priority}
            sizes="(min-width: 1024px) 280px, (min-width: 640px) 45vw, 50vw"
            className="object-contain p-3 transition group-hover:scale-[1.02]"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-sm text-muted">بدون عکس</span>
        )}
        {!available && (
          <span className="absolute start-2 top-2 rounded-full bg-slate-800/85 px-2.5 py-1 text-xs font-bold text-white">ناموجود</span>
        )}
      </span>
      <span className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
        {product.category && <span className="text-xs text-muted">{product.category.name}</span>}
        <span className="line-clamp-2 text-sm font-bold leading-7 text-foreground sm:text-base">{product.name}</span>
        <span className={`mt-auto text-sm font-extrabold sm:text-base ${available ? "text-primary" : "text-muted"}`}>
          {formatToman(product.price_toman)}
        </span>
      </span>
    </Link>
  );
}

export function ProductGrid({ products }: { products: PublicProduct[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard product={product} priority={index < 4} />
        </li>
      ))}
    </ul>
  );
}

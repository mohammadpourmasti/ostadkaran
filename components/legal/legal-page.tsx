import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { legalPages, legalUpdatedOn } from "@/data/legal";
import { formatDateOnly } from "@/lib/shop/format";
import { defaultOgImages, siteConfig } from "@/lib/site";

export function legalMetadata(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      locale: siteConfig.locale,
      siteName: siteConfig.name,
      title: `${title} | ${siteConfig.name}`,
      description,
      url: path,
      images: defaultOgImages,
    },
  };
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-extrabold text-foreground sm:text-xl">{title}</h2>
      <div className="mt-3 flex flex-col gap-3 leading-8 text-foreground/90 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:ps-6">
        {children}
      </div>
    </section>
  );
}

export function LegalPage({ path, title, intro, children }: { path: string; title: string; intro: string; children: ReactNode }) {
  return (
    <main dir="rtl" className="page-container flex-1 py-6 sm:py-10">
      <Breadcrumbs items={[{ label: "خانه", href: "/" }, { label: title }]} />
      <article className="mx-auto mt-5 max-w-3xl">
        <h1 className="text-2xl font-extrabold leading-relaxed text-foreground sm:text-3xl">{title}</h1>
        <p className="mt-2 leading-8 text-muted">{intro}</p>
        {children}
        <p className="mt-8 text-xs text-muted">آخرین به‌روزرسانی: {formatDateOnly(legalUpdatedOn)}</p>
        <nav aria-label="صفحه‌های مرتبط" className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-4 text-sm">
          {legalPages
            .filter((page) => page.href !== path)
            .map((page) => (
              <Link key={page.href} href={page.href} className="inline-flex min-h-11 items-center font-bold text-primary hover:underline">
                {page.label}
              </Link>
            ))}
        </nav>
      </article>
    </main>
  );
}

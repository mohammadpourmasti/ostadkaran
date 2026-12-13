import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ShopBar } from "@/components/shop/shop-bar";
import { isShopPublic } from "@/lib/shop/catalog";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Customer accounts exist for the shop only: while the shop is switched off, the whole area answers 404.
export default function AccountLayout({ children }: { children: ReactNode }) {
  if (!isShopPublic()) notFound();
  return (
    <>
      <ShopBar />
      <main dir="rtl" data-clarity-mask="true" className="page-container flex-1 py-6 sm:py-10">
        {children}
      </main>
    </>
  );
}

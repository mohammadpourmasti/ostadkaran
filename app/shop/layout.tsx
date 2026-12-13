import type { ReactNode } from "react";
import { ShopBar } from "@/components/shop/shop-bar";
import { isShopPublic } from "@/lib/shop/catalog";

// Shared by every /shop page. It reads nothing per visitor, so product and category pages stay statically cached;
// the cart badge asks for its count after load. Each page still calls notFound() while the shop is switched off.
export default function ShopLayout({ children }: { children: ReactNode }) {
  // While the shop is off, its pages answer 404 and must not show shop navigation either.
  if (!isShopPublic()) return children;
  return (
    <>
      <ShopBar />
      {children}
    </>
  );
}

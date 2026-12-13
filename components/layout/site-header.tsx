import { ShopIcon } from "@/components/icons/ui-icons";
import { DesktopNav } from "@/components/navigation/desktop-nav";
import { PhoneCta } from "@/components/ui/phone-cta";
import { RepairRequestCta } from "@/components/ui/repair-request-cta";
import { shopNavigation } from "@/data/navigation";
import { isShopPublic } from "@/lib/shop/catalog";
import Link from "next/link";
import { Logo } from "./logo";

export function SiteHeader() {
  const showShop = isShopPublic();

  return (<header className="relative z-40 border-b border-border bg-surface/90 backdrop-blur-md lg:sticky lg:top-0">
    
      <div className="page-container flex h-14 items-center gap-3 xl:gap-6">
        <div>
          <Logo />
        </div>

        <DesktopNav showShop={showShop} />

        <div className="ms-auto flex items-center gap-2">
          {/* Below lg there is no top menu and the bottom bar is full, so the shop lives here. */}
          {showShop && (
            <Link
              href={shopNavigation.href}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-primary/30 text-sm font-semibold whitespace-nowrap text-primary transition-colors hover:bg-primary/5 max-sm:w-10 sm:px-3.5 lg:hidden"
            >
              <ShopIcon className="size-5 shrink-0 sm:size-4" />
              <span className="max-sm:sr-only">{shopNavigation.label}</span>
            </Link>
          )}
          <RepairRequestCta variant="header-outline" />
          {/* The icon form is also used between lg and xl, where the menu needs the width. */}
          <PhoneCta variant="header" className="max-sm:hidden lg:max-xl:hidden" />
          <PhoneCta variant="icon" className="sm:hidden lg:max-xl:inline-flex" />
        </div>
      </div>
    </header>
  );
}

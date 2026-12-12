import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CartLineControls, CleanCartButton } from "@/components/shop/cart-line-controls";
import { PriceTag } from "@/components/shop/price-tag";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { PhoneCta } from "@/components/ui/phone-cta";
import { getCart } from "@/lib/shop/cart";
import { isShopPublic } from "@/lib/shop/catalog";
import { productImageUrl, shopProductPath } from "@/lib/shop/config";
import { formatToman } from "@/lib/shop/format";

export const metadata: Metadata = { title: "سبد خرید", robots: { index: false, follow: false } };
// Per visitor: reads the session or the guest-cart cookie on every request.
export const dynamic = "force-dynamic";

const persian = new Intl.NumberFormat("fa-IR");

export default async function CartPage() {
  if (!isShopPublic()) notFound();
  const cart = await getCart();

  return (
    <main dir="rtl" data-clarity-mask="true" className="page-container flex-1 py-6 sm:py-10">
      <Breadcrumbs items={[{ label: "خانه", href: "/" }, { label: "فروشگاه", href: "/shop" }, { label: "سبد خرید" }]} />
      <h1 className="mt-5 mb-6 text-2xl font-extrabold text-foreground sm:text-3xl">سبد خرید</h1>

      {!cart ? (
        <p role="alert" className="rounded-2xl border border-cta/40 bg-cta/10 p-5 text-sm text-amber-950">
          سبد خرید هنوز راه‌اندازی نشده است. کمی بعد دوباره سر بزنید.
        </p>
      ) : cart.lines.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <p className="font-bold text-foreground">سبد خرید شما خالی است</p>
          <Link
            href="/shop"
            className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            دیدن محصولات
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-label="کالاهای سبد" className="flex flex-col gap-3">
            {cart.hasProblems && (
              <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-cta/40 bg-cta/10 p-4 text-sm leading-7 text-amber-950 sm:flex-row sm:items-center">
                <p className="flex-1">موجودی یا وضعیت بعضی کالاها تغییر کرده است. آن‌ها در جمع حساب نمی‌شوند تا سبد را هماهنگ کنید.</p>
                <CleanCartButton />
              </div>
            )}
            <ul className="flex flex-col gap-3">
              {cart.lines.map((line) => {
                const unavailable = line.availableQuantity === 0;
                const tooMany = !unavailable && line.quantity > line.availableQuantity;
                const priceChanged = line.priceSeenToman !== null && line.priceSeenToman !== line.priceToman && !unavailable;
                return (
                  <li key={line.productId} className="flex gap-3 rounded-2xl border border-border bg-surface p-3 shadow-sm sm:gap-4 sm:p-4">
                    <span className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-white sm:size-24">
                      {line.coverPath ? (
                        <Image src={productImageUrl(line.coverPath)} alt="" fill sizes="96px" className="object-contain p-1.5" />
                      ) : (
                        <span className="flex size-full items-center justify-center text-[0.65rem] text-muted">بدون عکس</span>
                      )}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      {line.slug && !unavailable ? (
                        <Link href={shopProductPath(line.slug)} className="font-bold leading-7 text-foreground hover:text-accent-strong">
                          {line.name}
                        </Link>
                      ) : (
                        <span className="font-bold leading-7 text-muted">{line.name}</span>
                      )}
                      {unavailable ? (
                        <p className="text-sm font-semibold text-red-800">ناموجود؛ این کالا الان قابل خرید نیست.</p>
                      ) : (
                        <div className="flex flex-col gap-1 text-sm text-muted">
                          <PriceTag price={line.priceToman} listPrice={line.listPriceToman} />
                          <p>
                            × {persian.format(line.quantity)} ={" "}
                            <span className="font-extrabold text-primary">{formatToman(line.priceToman * line.quantity)}</span>
                          </p>
                        </div>
                      )}
                      {tooMany && (
                        <p className="text-sm font-semibold text-amber-900">فقط {persian.format(line.availableQuantity)} عدد موجود است.</p>
                      )}
                      {priceChanged && line.priceSeenToman !== null && (
                        <p className="text-xs text-amber-900">
                          قیمت از {formatToman(line.priceSeenToman)} به {formatToman(line.priceToman)} تغییر کرده است.
                        </p>
                      )}
                      <CartLineControls productId={line.productId} name={line.name} quantity={line.quantity} maxQuantity={line.availableQuantity} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <aside aria-labelledby="summary-heading" className="h-fit rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5 lg:sticky lg:top-24">
            <h2 id="summary-heading" className="text-lg font-extrabold text-foreground">
              خلاصهٔ سبد
            </h2>
            <dl className="mt-4 flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">تعداد کالا</dt>
                <dd className="font-semibold">{persian.format(cart.itemCount)}</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-border pt-2">
                <dt className="font-bold">جمع کالاها</dt>
                <dd className="font-black text-primary">{formatToman(cart.subtotalToman)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-6 text-muted">هزینهٔ ارسال و کد تخفیف در مرحلهٔ تکمیل خرید محاسبه می‌شوند.</p>
            {cart.hasProblems || cart.subtotalToman === 0 ? (
              <>
                <button
                  type="button"
                  disabled
                  aria-describedby="checkout-blocked"
                  className="mt-4 inline-flex h-12 w-full cursor-not-allowed items-center justify-center rounded-xl bg-primary/40 text-sm font-bold text-white"
                >
                  تکمیل خرید
                </button>
                <p id="checkout-blocked" className="mt-2 text-xs leading-6 text-muted">
                  اول کالاهای ناموجود را از سبد خارج یا سبد را هماهنگ کنید.
                </p>
              </>
            ) : (
              <Link
                href={cart.owner === "customer" ? "/shop/checkout" : "/account/login?next=/shop/checkout"}
                className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary text-sm font-bold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {cart.owner === "customer" ? "تکمیل خرید" : "ورود و تکمیل خرید"}
              </Link>
            )}
            <p className="mt-3 text-xs leading-6 text-muted">برای سفارش فوری یا پرسش دربارهٔ کالا تماس بگیرید:</p>
            <PhoneCta variant="outline" className="mt-2 w-full" />
            {cart.owner === "guest" && (
              <p className="mt-4 rounded-xl bg-background p-3 text-xs leading-6 text-foreground">
                <Link href="/account/login?next=/shop/cart" className="font-bold text-primary underline">
                  وارد حساب شوید
                </Link>{" "}
                تا سبد خرید روی همهٔ دستگاه‌هایتان ذخیره بماند.
              </p>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}

import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { CouponManager, DiscountManager } from "@/components/admin/shop/discount-manager";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminCategories, listAdminProducts } from "@/lib/shop/admin-queries";
import { listAdminCoupons, listAdminDiscounts } from "@/lib/shop/admin-orders";

export const metadata: Metadata = { title: "تخفیف‌های فروشگاه" };
export const dynamic = "force-dynamic";

export default async function ShopDiscountsPage() {
  await requireManager();
  const [discounts, coupons, categories, products] = await Promise.all([
    listAdminDiscounts(),
    listAdminCoupons(),
    listAdminCategories(),
    listAdminProducts({ search: "", categoryId: null, status: "all", page: 1, pageSize: 200 }),
  ]);

  const setup = [discounts, coupons, categories, products].some((r) => r.status === "setup_required");

  return (
    <>
      <PageHeader title="فروشگاه" description="تخفیف محصول و دسته‌بندی، و کد تخفیف برای مشتری‌ها." />
      <ShopTabs current="discounts" />
      {setup || discounts.status !== "ok" || coupons.status !== "ok" || categories.status !== "ok" || products.status !== "ok" ? (
        <SetupRequired reason="setup" />
      ) : (
        <div className="flex flex-col gap-10">
          <section aria-labelledby="discounts-heading">
            <h2 id="discounts-heading" className="mb-4 text-xl font-extrabold text-primary">
              تخفیف محصول و دسته‌بندی
            </h2>
            <DiscountManager
              discounts={discounts.data}
              products={products.data.rows.map((p) => ({ id: p.id, name: p.name }))}
              categories={categories.data.map((c) => ({ id: c.id, name: c.name }))}
            />
          </section>
          <section aria-labelledby="coupons-heading">
            <h2 id="coupons-heading" className="mb-4 text-xl font-extrabold text-primary">
              کد تخفیف
            </h2>
            <CouponManager coupons={coupons.data} />
          </section>
        </div>
      )}
    </>
  );
}

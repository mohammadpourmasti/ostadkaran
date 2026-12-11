import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { CategoryManager } from "@/components/admin/shop/category-manager";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminCategories } from "@/lib/shop/admin-queries";

export const metadata: Metadata = { title: "دسته‌بندی‌های فروشگاه" };
export const dynamic = "force-dynamic";

export default async function ShopCategoriesPage() {
  await requireManager();
  const categories = await listAdminCategories();

  return (
    <>
      <PageHeader title="فروشگاه" description="دسته‌بندی‌ها محصولات را در سایت گروه‌بندی می‌کنند. دستهٔ پنهان، محصولاتش را هم از سایت پنهان می‌کند." />
      <ShopTabs current="categories" />
      {categories.status === "setup_required" ? <SetupRequired reason="setup" /> : <CategoryManager categories={categories.data} />}
    </>
  );
}

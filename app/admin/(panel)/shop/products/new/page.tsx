import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { ProductForm, emptyProduct } from "@/components/admin/shop/product-form";
import { requireManager } from "@/lib/admin/require-manager";
import { listAdminCategories } from "@/lib/shop/admin-queries";

export const metadata: Metadata = { title: "افزودن محصول" };
export const dynamic = "force-dynamic";

export default async function NewProductPage() {
  await requireManager();
  const categories = await listAdminCategories();

  return (
    <>
      <Link href="/admin/shop" className="mb-4 inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → بازگشت به محصولات
      </Link>
      <PageHeader title="افزودن محصول" description="اول مشخصات را ثبت کنید؛ بعد از ثبت، به صفحهٔ عکس‌های همین محصول می‌روید." />
      {categories.status === "setup_required" ? (
        <SetupRequired reason="setup" />
      ) : (
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
          <ProductForm initial={emptyProduct} categories={categories.data} hasImages={false} />
        </section>
      )}
    </>
  );
}

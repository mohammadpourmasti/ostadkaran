import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { SetupRequired } from "@/components/admin/setup-required";
import { SettingsForm } from "@/components/admin/shop/settings-form";
import { ShopTabs } from "@/components/admin/shop/shop-tabs";
import { requireManager } from "@/lib/admin/require-manager";
import { getAdminSettings } from "@/lib/shop/admin-orders";

export const metadata: Metadata = { title: "تنظیمات فروشگاه" };
export const dynamic = "force-dynamic";

export default async function ShopSettingsPage() {
  await requireManager();
  const settings = await getAdminSettings();

  return (
    <>
      <PageHeader title="فروشگاه" description="هزینهٔ ارسال، رزرو موجودی و راهنمای پرداخت." />
      <ShopTabs current="settings" />
      {settings.status === "setup_required" ? (
        <SetupRequired reason="setup" />
      ) : (
        <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-6">
          {settings.data.shipping_cost_toman === 0 && settings.data.free_shipping_from_toman === null && (
            <p className="mb-4 rounded-xl border border-cta/40 bg-cta/10 px-4 py-3 text-sm leading-7 text-amber-950">
              هزینهٔ ارسال الان ۰ است؛ یعنی ارسال همهٔ سفارش‌ها رایگان حساب می‌شود. اگر ارسال رایگان نمی‌خواهید، هزینه را تنظیم کنید.
            </p>
          )}
          {settings.data.manual_payment_enabled && !(settings.data.payment_instructions ?? "").trim() && (
            <p role="alert" className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm leading-7 text-red-900">
              پرداخت دستی روشن است ولی راهنمای پرداخت خالی است؛ تا آن را ننویسید (مثلاً شمارهٔ کارت)، مشتری‌ها نمی‌توانند سفارش ثبت کنند.
            </p>
          )}
          <SettingsForm settings={settings.data} />
        </section>
      )}
    </>
  );
}

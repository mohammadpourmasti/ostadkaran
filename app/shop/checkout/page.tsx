import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CheckoutForm, type CheckoutAddress } from "@/components/shop/checkout-form";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";
import { isShopPublic } from "@/lib/shop/catalog";
import { loadCheckoutPreview } from "@/lib/shop/checkout";

export const metadata: Metadata = { title: "تکمیل خرید", robots: { index: false, follow: false } };
// Per customer: reads the session on every request.
export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  if (!isShopPublic()) notFound();

  const session = await getCustomerSession();
  if (session.status === "anonymous" || session.status === "needs_profile") redirect("/account/login?next=/shop/checkout");
  if (session.status !== "customer") redirect("/shop/cart");

  const preview = await loadCheckoutPreview("");
  if (preview.lines.length === 0) redirect("/shop/cart");

  // Runs as the customer: RLS returns only their own addresses.
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase
    .from("customer_addresses")
    .select("id, label, recipient_name, recipient_phone, province, city, address_line, postal_code, is_default")
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) throw new Error("customer_addresses_query_failed");

  return (
    <main dir="rtl" data-clarity-mask="true" className="page-container flex-1 py-6 sm:py-10">
      <Breadcrumbs items={[{ label: "خانه", href: "/" }, { label: "فروشگاه", href: "/shop" }, { label: "سبد خرید", href: "/shop/cart" }, { label: "تکمیل خرید" }]} />
      <h1 className="mt-5 mb-6 text-2xl font-extrabold text-foreground sm:text-3xl">تکمیل خرید</h1>
      <CheckoutForm addresses={(data ?? []) as CheckoutAddress[]} initialPreview={preview} />
    </main>
  );
}

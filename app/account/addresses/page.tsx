import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AddressManager, type CustomerAddress } from "@/components/customer/address-manager";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { getCustomerSession } from "@/lib/customer/session";

export const metadata: Metadata = { title: "نشانی‌های ارسال" };
export const dynamic = "force-dynamic";

export default async function AddressesPage() {
  const session = await getCustomerSession();
  if (session.status !== "customer") redirect("/account");

  // Runs as the customer: RLS returns only their own addresses.
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase
    .from("customer_addresses")
    .select("id, label, recipient_name, recipient_phone, province, city, address_line, postal_code, is_default")
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) throw new Error("customer_addresses_query_failed");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link href="/account" className="inline-flex min-h-11 items-center text-sm font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent">
        → بازگشت به حساب
      </Link>
      <header>
        <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">نشانی‌های ارسال</h1>
        <p className="mt-1 text-sm leading-7 text-muted">تا ۱۰ نشانی؛ نشانی پیش‌فرض در تکمیل خرید پیشنهاد می‌شود.</p>
      </header>
      <AddressManager addresses={(data ?? []) as CustomerAddress[]} />
    </div>
  );
}

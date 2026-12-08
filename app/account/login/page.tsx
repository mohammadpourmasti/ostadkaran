import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OtpLogin } from "@/components/customer/otp-login";
import { getCustomerSession } from "@/lib/customer/session";
import { safeNextPath } from "@/lib/customer/validation";

export const metadata: Metadata = { title: "ورود به حساب کاربری" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function CustomerLoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : "/account");
  const session = await getCustomerSession();
  if (session.status === "customer") redirect(next);

  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">ورود یا ثبت‌نام</h1>
      <p className="mt-2 mb-6 text-sm leading-7 text-muted">با شمارهٔ موبایل وارد شوید تا سبد خرید و نشانی‌هایتان ذخیره بماند.</p>

      {session.status === "staff" ? (
        <div role="status" className="rounded-2xl border border-border bg-surface p-5 text-sm leading-7">
          الان با حساب کارکنان وارد شده‌اید. حساب کارکنان و حساب مشتری جدا هستند؛ برای خرید، اول از{" "}
          <Link href="/admin" className="font-bold text-primary underline">
            پنل مدیریت
          </Link>{" "}
          خارج شوید.
        </div>
      ) : session.status === "setup_required" ? (
        <p role="alert" className="rounded-2xl border border-cta/40 bg-cta/10 p-5 text-sm text-amber-950">
          ورود مشتریان هنوز راه‌اندازی نشده است.
        </p>
      ) : (
        <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
          <OtpLogin next={next} />
        </section>
      )}
    </div>
  );
}

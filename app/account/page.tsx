import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutCustomerAction } from "@/actions/customer/auth";
import { ProfileForm } from "@/components/customer/profile-form";
import { getCustomerSession } from "@/lib/customer/session";
import { formatMobile } from "@/lib/customer/validation";

export const metadata: Metadata = { title: "حساب کاربری" };
export const dynamic = "force-dynamic";

const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6";
const linkCard =
  "flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-4 font-bold text-foreground shadow-sm transition hover:border-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default async function AccountPage() {
  const session = await getCustomerSession();
  if (session.status === "anonymous" || session.status === "needs_profile") redirect("/account/login?next=/account");

  if (session.status === "staff") {
    return (
      <div className={`${card} mx-auto max-w-xl text-sm leading-7`} role="status">
        با حساب کارکنان وارد شده‌اید. حساب کارکنان و حساب مشتری جدا هستند؛ برای خرید، از{" "}
        <Link href="/admin" className="font-bold text-primary underline">
          پنل مدیریت
        </Link>{" "}
        خارج شوید و با شمارهٔ موبایل وارد شوید.
      </div>
    );
  }
  if (session.status === "setup_required") {
    return (
      <p role="alert" className="rounded-2xl border border-cta/40 bg-cta/10 p-5 text-sm text-amber-950">
        حساب مشتریان هنوز راه‌اندازی نشده است.
      </p>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <header>
        <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">حساب کاربری</h1>
        {session.phone && (
          <p className="mt-1 text-sm text-muted">
            شمارهٔ ورود: <bdi dir="ltr" className="font-semibold text-foreground">{formatMobile(session.phone)}</bdi>
          </p>
        )}
      </header>

      <section aria-labelledby="profile-heading" className={card}>
        <h2 id="profile-heading" className="mb-4 text-lg font-extrabold text-primary">
          مشخصات
        </h2>
        <ProfileForm fullName={session.fullName ?? ""} />
      </section>

      <nav aria-label="بخش‌های حساب" className="grid gap-3 sm:grid-cols-2">
        <Link href="/account/addresses" className={linkCard}>
          نشانی‌های ارسال <span aria-hidden="true">←</span>
        </Link>
        <Link href="/account/orders" className={linkCard}>
          سفارش‌های من <span aria-hidden="true">←</span>
        </Link>
        <Link href="/shop/cart" className={linkCard}>
          سبد خرید <span aria-hidden="true">←</span>
        </Link>
      </nav>

      <form action={signOutCustomerAction}>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-background/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          خروج از حساب
        </button>
      </form>
    </div>
  );
}

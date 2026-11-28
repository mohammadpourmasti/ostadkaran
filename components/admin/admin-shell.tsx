import type { ReactNode } from "react";
import type { StaffSession } from "@/lib/admin/auth";
import { roleLabels } from "@/lib/admin/statuses";
import { MobileNav } from "./mobile-nav";
import { NavLinks } from "./nav-links";
import { SignOutButton } from "./sign-out-button";

function Account({ staff }: { staff: StaffSession }) {
  return (
    <div className="flex items-center gap-3 px-1">
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm font-extrabold text-white"
      >
        {staff.fullName.slice(0, 1)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold text-white">{staff.fullName}</span>
        <span className="block text-xs text-white/60">{roleLabels[staff.role]}</span>
      </span>
    </div>
  );
}

// Right-hand sidebar on desktop (RTL: first flex child), drawer + compact header on small screens.
export function AdminShell({ staff, children }: { staff: StaffSession; children: ReactNode }) {
  const footer = (
    <>
      <Account staff={staff} />
      <SignOutButton />
    </>
  );

  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="admin-sidebar-surface sticky top-3 my-3 ms-3 hidden h-[calc(100dvh-1.5rem)] w-64 shrink-0 flex-col self-start overflow-hidden rounded-3xl p-4 text-white shadow-[0_18px_40px_-16px_rgba(11,58,99,0.55)] ring-1 ring-white/10 lg:flex">
        <div className="flex shrink-0 items-center gap-3 px-1 pt-1">
          <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-white text-lg font-black text-primary shadow-sm">
            ا
          </span>
          <span className="leading-tight">
            <span className="block text-base font-extrabold">استادکاران</span>
            <span className="flex items-center gap-1.5 text-xs text-white/65">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-cta" />
              پنل مدیریت
            </span>
          </span>
        </div>
        <div className="-mx-1 mt-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
          <NavLinks role={staff.role} />
        </div>
        <div className="mt-4 flex shrink-0 flex-col gap-3 border-t border-white/15 pt-4">{footer}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 admin-sidebar-surface px-4 text-white shadow-md lg:hidden">
          <MobileNav footer={footer} role={staff.role} />
          <span className="text-sm font-extrabold">پنل استادکاران</span>
          <span className="ms-auto text-xs text-white/70">{staff.fullName}</span>
        </header>

        <div className="flex-1 p-2.5 sm:p-4 lg:p-5">
          <main className="mx-auto min-h-full w-full max-w-6xl rounded-3xl border border-border/70 bg-surface px-4 py-6 shadow-[0_1px_2px_rgba(31,35,40,0.04),0_14px_34px_-14px_rgba(31,35,40,0.14)] sm:px-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

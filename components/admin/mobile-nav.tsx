"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { CloseIcon, MenuIcon } from "@/components/icons/ui-icons";
import { NavLinks } from "./nav-links";

// Drawer for small screens. `footer` is the server-rendered account block (name, role, sign-out).
export function MobileNav({ footer, role }: { footer: ReactNode; role: "manager" | "operator" }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="باز کردن منو"
        aria-expanded={open}
        className="flex size-11 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden"
      >
        <MenuIcon className="size-6" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <button
            type="button"
            aria-label="بستن منو"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-foreground/50 backdrop-blur-[2px]"
          />
          <div className="admin-sidebar-surface absolute inset-y-3 start-3 flex w-72 max-w-[calc(100vw-1.5rem)] animate-rise flex-col overflow-hidden rounded-3xl p-4 text-white shadow-[0_24px_60px_-12px_rgba(11,58,99,0.6)] ring-1 ring-white/10">
            <div className="flex shrink-0 items-center justify-between">
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-xl bg-white text-base font-black text-primary">
                  ا
                </span>
                <span id={titleId} className="text-base font-extrabold">
                  پنل استادکاران
                </span>
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="بستن منو"
                className="flex size-11 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
              >
                <CloseIcon className="size-6" />
              </button>
            </div>
            <div className="-mx-1 mt-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
              <NavLinks role={role} onNavigate={() => setOpen(false)} />
            </div>
            <div className="mt-4 flex shrink-0 flex-col gap-3 border-t border-white/15 pt-4">{footer}</div>
          </div>
        </div>
      )}
    </>
  );
}

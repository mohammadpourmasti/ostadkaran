import { isPrivatePath } from "@/lib/analytics/config";

type GuardedWindow = Pick<Window, "history" | "location" | "addEventListener">;

const installed = new WeakSet<object>();

// Statistics scripts cannot be unloaded once they run. So from the moment they are loaded, any in-app move to a
// private page (link, router.push, redirect, back/forward) becomes a full page load: the new document never loads
// them, and they never see the private address. Must be installed BEFORE the scripts, so it runs ahead of the
// history hooks they add.
// The private page may already be in the DOM for a moment while the new document loads, so keep data-clarity-mask on
// private areas.
export function installPrivateNavigationGuard(win: GuardedWindow): void {
  if (installed.has(win)) return;
  installed.add(win);

  for (const method of ["pushState", "replaceState"] as const) {
    const original = win.history[method].bind(win.history);
    win.history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
      if (url) {
        const target = new URL(url, win.location.href);
        if (isPrivatePath(target.pathname)) {
          win.location[method === "pushState" ? "assign" : "replace"](target.href);
          return;
        }
      }
      original(data, unused, url);
    };
  }

  // The address has already changed when popstate fires: stop every later listener and load the page afresh.
  win.addEventListener(
    "popstate",
    (event) => {
      if (!isPrivatePath(win.location.pathname)) return;
      event.stopImmediatePropagation();
      win.location.reload();
    },
    true,
  );
}

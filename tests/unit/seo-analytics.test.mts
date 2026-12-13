import assert from "node:assert/strict";
import { test } from "node:test";
import { isPrivatePath, validClarityId, validGaId } from "@/lib/analytics/config";
import { installPrivateNavigationGuard } from "@/lib/analytics/guard";
import { currentSourceUrl } from "@/lib/error-codes/source-links";
import { joinLines } from "@/lib/seo/text";

test("Bosch appliance pages lose the trailing slash that breaks them; other links are untouched", () => {
  const index = "https://www.bosch-home.com/us/owner-support/error-codes/";
  for (const appliance of ["washers", "dishwashers", "refrigeration", "slide-in-ranges"]) {
    assert.equal(currentSourceUrl(`${index}${appliance}/`), `${index}${appliance}`);
    assert.equal(currentSourceUrl(`${index}${appliance}`), `${index}${appliance}`);
  }
  assert.equal(currentSourceUrl("http://bosch-home.com/us/owner-support/error-codes/Washers/"), `${index}washers`);
  assert.equal(currentSourceUrl(`${index}washers/?lang=en`), `${index}washers?lang=en`);
  assert.equal(currentSourceUrl(index), index);
  assert.equal(currentSourceUrl(`${index}washers-dryers/`), `${index}washers-dryers/`);
  assert.equal(currentSourceUrl("https://example.com/a/"), "https://example.com/a/");
  assert.equal(currentSourceUrl(null), null);
});

test("analytics IDs that could break out of the inline script are rejected", () => {
  assert.equal(validGaId("G-AB12CD34EF"), "G-AB12CD34EF");
  assert.equal(validGaId("G-1');alert(1)//"), null);
  assert.equal(validGaId(""), null);
  assert.equal(validClarityId("abc123xyz9"), "abc123xyz9");
  assert.equal(validClarityId('x");alert(1)//'), null);
});

test("staff and customer pages are private, shop listings are not", () => {
  for (const path of ["/admin", "/admin/requests", "/account/orders/1", "/shop/cart", "/shop/checkout"]) {
    assert.equal(isPrivatePath(path), true, path);
  }
  for (const path of ["/", "/shop", "/shop/product/x", "/repair-request", "/accounting"]) {
    assert.equal(isPrivatePath(path), false, path);
  }
});

test("joinLines turns a multi-line list into one line", () => {
  assert.equal(joinLines("الف\r\n\r\nب\n ج "), "الف، ب، ج");
  assert.equal(joinLines(null), "");
});

test("after statistics load, private addresses are opened as full page loads", () => {
  const calls: string[] = [];
  let popstate: ((event: Event) => void) | undefined;
  const location = {
    href: "https://x.test/shop",
    pathname: "/shop",
    assign: (url: string) => calls.push(`assign ${url}`),
    replace: (url: string) => calls.push(`replace ${url}`),
    reload: () => calls.push("reload"),
  };
  const win = {
    location,
    history: {
      pushState: (_d: unknown, _u: string, url?: string) => calls.push(`push ${url}`),
      replaceState: (_d: unknown, _u: string, url?: string) => calls.push(`swap ${url}`),
    },
    addEventListener: (_type: string, listener: (event: Event) => void) => {
      popstate = listener;
    },
  } as unknown as Window;

  installPrivateNavigationGuard(win);
  installPrivateNavigationGuard(win);
  win.history.pushState(null, "", "/services");
  win.history.pushState(null, "", "/account/orders/1?x=1");
  win.history.replaceState(null, "", "/shop/checkout");
  win.history.replaceState(null, "");
  let stopped = 0;
  const event = { stopImmediatePropagation: () => (stopped += 1) } as unknown as Event;
  popstate?.(event);
  location.pathname = "/shop/cart";
  popstate?.(event);

  assert.deepEqual(calls, [
    "push /services",
    "assign https://x.test/account/orders/1?x=1",
    "replace https://x.test/shop/checkout",
    "swap undefined",
    "reload",
  ]);
  assert.equal(stopped, 1);
});

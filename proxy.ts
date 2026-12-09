import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/*
 * Helper layer only: refreshes the Supabase session cookie and sends visitors without a session to the right login
 * page. It is NOT the access control:
 *   - /admin: roles are enforced in lib/admin/auth.ts (requireStaff) on every page and Server Action, and again inside
 *     the database functions. Signed-out visitors go to /admin/login (staff, email).
 *   - /account, /shop/cart: customer data is protected by RLS / auth.uid()-scoped functions; signed-out visitors to
 *     /account go to /account/login (customers, phone + SMS code). The cart also works for guests.
 * The two areas never redirect into each other.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const { pathname } = request.nextUrl;
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAdminLogin = pathname === "/admin/login";
  const isAccount = pathname === "/account" || pathname.startsWith("/account/");
  const isAccountLogin = pathname === "/account/login";

  if (!url || !key) {
    // Not configured: only the login pages (which explain the problem) are reachable.
    if (isAdmin) return isAdminLogin ? response : NextResponse.redirect(new URL("/admin/login", request.url));
    if (isAccount && !isAccountLogin) return NextResponse.redirect(new URL("/account/login", request.url));
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(items: { name: string; value: string; options: CookieOptions }[]) {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getUser();

  if (isAdmin && !data.user && !isAdminLogin) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }

  if (isAccount && !data.user && !isAccountLogin) {
    const login = new URL("/account/login", request.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  // Private areas must never be cached or indexed.
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: ["/admin", "/admin/:path*", "/account", "/account/:path*", "/shop/cart", "/shop/checkout"],
};

import "server-only";

import { cache } from "react";
import { createSupabaseSessionClient } from "@/lib/admin/supabase-session";
import { fromAuthPhone } from "./validation";

/*
 * Customer identity. Customers and staff share Supabase Auth, but they are different accounts:
 *   - a customer signs in with phone + SMS code and has a row in customer_profiles;
 *   - staff sign in with email at /admin/login and have a row in staff_profiles (checked by lib/admin/auth.ts).
 * The database refuses an account that is both. This module never grants anything: it only tells the customer pages
 * who is signed in. Every private read/write still runs as that user under RLS or auth.uid()-scoped functions.
 */

export type CustomerSession =
  | { status: "anonymous" }
  | { status: "staff" } // signed in with a staff account: customer features are not offered
  | { status: "needs_profile"; userId: string; phone: string | null } // phone sign-in done, profile not created yet
  | { status: "customer"; userId: string; phone: string | null; fullName: string | null }
  | { status: "setup_required" };

function missingSchema(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883";
}

export const getCustomerSession = cache(async (): Promise<CustomerSession> => {
  const supabase = await createSupabaseSessionClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { status: "anonymous" };
  const user = data.user;

  // Own staff row (RLS lets a user read only their own). Any staff row, active or not, means "not a customer".
  const staff = await supabase.from("staff_profiles").select("user_id").eq("user_id", user.id).maybeSingle();
  if (staff.data) return { status: "staff" };

  const profile = await supabase.from("customer_profiles").select("full_name").eq("user_id", user.id).maybeSingle();
  if (profile.error) {
    if (missingSchema(profile.error.code)) return { status: "setup_required" };
    throw new Error("customer_profile_query_failed");
  }

  const phone = fromAuthPhone(user.phone);
  if (!profile.data) return { status: "needs_profile", userId: user.id, phone };
  return { status: "customer", userId: user.id, phone, fullName: profile.data.full_name };
});

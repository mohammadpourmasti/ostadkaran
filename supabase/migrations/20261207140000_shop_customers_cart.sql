-- DRAFT FOR REVIEW - NOT APPLIED. Transactional; safe to re-run. Additive.
--
-- PURPOSE (shop phase 2: customer accounts and carts)
--   * customer_profiles  - one row per customer (Supabase Auth user signed in with phone + SMS code).
--   * customer_addresses - up to 10 shipping addresses per customer, one default.
--   * shop_cart_items    - the signed-in customer's cart (product + quantity; price is NEVER stored as truth).
--   * customer_* functions for the cart: they read the CURRENT product state (live, active, category active, stock,
--     price) on every call, so the browser can never set a price or add a hidden/archived/out-of-stock product.
--
-- SEPARATION FROM STAFF (customers never gain staff permissions)
--   * Staff access comes only from public.staff_profiles (manager/operator/technician), which customers cannot write.
--   * A user id can be a customer OR staff, never both: a trigger on each table refuses the other.
--   * Every admin_* / tech_* function keeps checking staff_profiles; nothing here changes them.
--
-- RLS / PERMISSIONS (all restricted to auth.uid(); anon gets nothing)
--   * customer_profiles:  select/update (full_name) OWN row; created only by customer_ensure_profile(). No delete.
--   * customer_addresses: select/insert/update/delete OWN rows; user_id defaults to auth.uid() and is checked.
--   * shop_cart_items:    select/delete OWN rows directly; inserts/updates only through customer_cart_* functions
--                         (SECURITY DEFINER, scoped to auth.uid(); no user id is ever a parameter).
--
-- PREREQUISITES
--   * 20261101100000 (staff_profiles), 20261207120000 and 20261207130000 (shop catalogue + archive) applied.
--   * Supabase Auth phone provider + Send SMS hook configured (see docs/customer-auth.md); not needed to apply this.
--
-- HOW TO TEST
--   supabase/tests/shop_customers_test.sql (local throwaway DB or a TEST project; never production).
--
-- ROLLBACK (manual; deletes customer data)
--   drop function public.customer_cart_get(); drop function public.customer_cart_set_item(uuid, integer);
--   drop function public.customer_cart_merge(jsonb); drop function public.customer_cart_clear_unavailable();
--   drop function public.customer_ensure_profile(text);
--   drop table public.shop_cart_items; drop table public.customer_addresses; drop table public.customer_profiles;
--   drop trigger staff_profiles_not_customer on public.staff_profiles; drop function public.shop_refuse_customer_staff_overlap();
--   drop function public.customer_addresses_guard(); drop function public.customer_addresses_after_delete();
--   drop function public.customer_require(); drop function public.shop_product_buyable_stock(uuid);
--   drop function public.shop_is_postal_code(text);

begin;

do $$
begin
  if to_regclass('public.staff_profiles') is null
     or to_regclass('public.shop_products') is null
     or to_regprocedure('public.admin_shop_archive_product(uuid)') is null then
    raise exception 'Apply 20261101100000, 20261207120000 and 20261207130000 first. Aborting without changes.';
  end if;

  -- Re-running this file after 20261209120000 would put back the old cart functions (list price, old result shape).
  if to_regclass('public.shop_settings') is not null then
    raise exception '20261209120000_shop_orders_discounts is already applied; this earlier migration must not be re-run. Aborting without changes.';
  end if;
end
$$;

-- 1. Validation helpers.
-- Iranian postal code: 10 digits; the first five never contain 0 or 2, the 5th is not 5, the last five never 2,
-- and not four equal leading digits (the format used by the national post).
create or replace function public.shop_is_postal_code(p_value text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select p_value ~ '^[13-9]{4}[1346-9][013-9]{5}$' and p_value !~ '^(\d)\1{3}'
$function$;

-- 2. Tables.
create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(btrim(full_name)) between 2 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label text check (label is null or char_length(btrim(label)) between 1 and 40),
  recipient_name text not null check (char_length(btrim(recipient_name)) between 2 and 80),
  recipient_phone text not null check (recipient_phone ~ '^09[0-9]{9}$'),
  province text not null check (char_length(btrim(province)) between 2 and 40),
  city text not null check (char_length(btrim(city)) between 2 and 60),
  address_line text not null check (char_length(btrim(address_line)) between 10 and 300),
  postal_code text not null check (public.shop_is_postal_code(postal_code)),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_addresses_user_idx on public.customer_addresses (user_id, created_at);
create unique index if not exists customer_addresses_one_default on public.customer_addresses (user_id) where is_default;

create table if not exists public.shop_cart_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.shop_products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 20),
  -- Price the customer saw when adding; only used to tell them that the price has changed since. Never charged.
  price_seen_toman bigint not null check (price_seen_toman between 1 and 10000000000),
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- 3. Triggers: updated_at, staff/customer separation, address rules.
drop trigger if exists customer_profiles_touch_updated_at on public.customer_profiles;
create trigger customer_profiles_touch_updated_at
  before update on public.customer_profiles
  for each row execute function public.shop_touch_updated_at();

drop trigger if exists customer_addresses_touch_updated_at on public.customer_addresses;
create trigger customer_addresses_touch_updated_at
  before update on public.customer_addresses
  for each row execute function public.shop_touch_updated_at();

create or replace function public.shop_refuse_customer_staff_overlap()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- Same lock from both tables, so a staff row and a customer row for one user cannot be created at the same moment.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('identity_kind:' || new.user_id::text));
  if tg_table_name = 'staff_profiles' then
    if exists (select 1 from public.customer_profiles c where c.user_id = new.user_id) then
      raise exception 'customer_cannot_be_staff' using errcode = '42501';
    end if;
  else
    if exists (select 1 from public.staff_profiles s where s.user_id = new.user_id) then
      raise exception 'staff_cannot_be_customer' using errcode = '42501';
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists staff_profiles_not_customer on public.staff_profiles;
create trigger staff_profiles_not_customer
  before insert or update of user_id on public.staff_profiles
  for each row execute function public.shop_refuse_customer_staff_overlap();

drop trigger if exists customer_profiles_not_staff on public.customer_profiles;
create trigger customer_profiles_not_staff
  before insert or update of user_id on public.customer_profiles
  for each row execute function public.shop_refuse_customer_staff_overlap();

-- Address rules: owner is fixed, at most 10 per customer, exactly one default when any exist.
create or replace function public.customer_addresses_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- Rows changed by this trigger's own UPDATE below (moving the default) pass through unchanged.
  if pg_catalog.pg_trigger_depth() > 1 then
    return new;
  end if;

  -- A signed-in user may only write their own rows. Checked here too (not only in RLS), because this trigger runs
  -- before the policy and must not touch or count another customer's addresses.
  if (select auth.uid()) is not null and new.user_id is distinct from (select auth.uid()) then
    raise exception 'address_owner_mismatch' using errcode = '42501';
  end if;

  -- One lock per customer for every address change, so concurrent "make default" or inserts cannot collide.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('customer_addresses:' || new.user_id::text));

  if tg_op = 'INSERT' then
    if (select count(*) from public.customer_addresses a where a.user_id = new.user_id) >= 10 then
      raise exception 'too_many_addresses' using errcode = '22023';
    end if;
    -- The first address becomes the default.
    if not exists (select 1 from public.customer_addresses a where a.user_id = new.user_id) then
      new.is_default := true;
    end if;
  else
    if new.user_id is distinct from old.user_id or new.id is distinct from old.id then
      raise exception 'address_owner_fixed' using errcode = '42501';
    end if;
    -- The default cannot be switched off directly; choosing another address as default moves it.
    if old.is_default and not new.is_default then
      new.is_default := true;
    end if;
  end if;

  if new.is_default then
    update public.customer_addresses a
       set is_default = false
     where a.user_id = new.user_id and a.id <> new.id and a.is_default;
  end if;
  return new;
end
$function$;

drop trigger if exists customer_addresses_guard on public.customer_addresses;
create trigger customer_addresses_guard
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_guard();

-- Deleting the default promotes the oldest remaining address.
create or replace function public.customer_addresses_after_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.is_default then
    update public.customer_addresses a
       set is_default = true
     where a.id = (select b.id from public.customer_addresses b
                    where b.user_id = old.user_id order by b.created_at, b.id limit 1);
  end if;
  return null;
end
$function$;

drop trigger if exists customer_addresses_after_delete on public.customer_addresses;
create trigger customer_addresses_after_delete
  after delete on public.customer_addresses
  for each row execute function public.customer_addresses_after_delete();

-- 4. RLS and grants.
alter table public.customer_profiles enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.shop_cart_items enable row level security;

revoke all on table public.customer_profiles from anon, authenticated;
revoke all on table public.customer_addresses from anon, authenticated;
revoke all on table public.shop_cart_items from anon, authenticated;

-- Profiles are created only by customer_ensure_profile() (it checks phone sign-in and refuses staff).
grant select (user_id, full_name, created_at, updated_at) on table public.customer_profiles to authenticated;
grant update (full_name) on table public.customer_profiles to authenticated;
grant select, insert, update, delete on table public.customer_addresses to authenticated;
grant select, delete on table public.shop_cart_items to authenticated;

drop policy if exists "Customers read their own profile" on public.customer_profiles;
create policy "Customers read their own profile" on public.customer_profiles
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Customers update their own profile" on public.customer_profiles;
create policy "Customers update their own profile" on public.customer_profiles
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Customers read their own addresses" on public.customer_addresses;
create policy "Customers read their own addresses" on public.customer_addresses
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Customers add their own addresses" on public.customer_addresses;
create policy "Customers add their own addresses" on public.customer_addresses
  for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.customer_profiles c where c.user_id = (select auth.uid())));
drop policy if exists "Customers edit their own addresses" on public.customer_addresses;
create policy "Customers edit their own addresses" on public.customer_addresses
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Customers delete their own addresses" on public.customer_addresses;
create policy "Customers delete their own addresses" on public.customer_addresses
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Customers read their own cart" on public.shop_cart_items;
create policy "Customers read their own cart" on public.shop_cart_items
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Customers remove from their own cart" on public.shop_cart_items;
create policy "Customers remove from their own cart" on public.shop_cart_items
  for delete to authenticated using (user_id = (select auth.uid()));

-- 5. Customer functions (all scoped to auth.uid(); no user id parameter anywhere).

-- Internal: the caller as a customer, or an error. Staff accounts are refused.
create or replace function public.customer_require()
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff_profiles s where s.user_id = v_uid) then
    raise exception 'staff_cannot_be_customer' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customer_profiles c where c.user_id = v_uid) then
    raise exception 'customer_profile_missing' using errcode = '42501';
  end if;
  return v_uid;
end
$function$;

-- Called right after a successful SMS sign-in: creates the profile once (idempotent). Refuses staff accounts and
-- accounts without a confirmed phone (a customer is always a phone sign-in).
create or replace function public.customer_ensure_profile(p_full_name text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_name text := nullif(pg_catalog.btrim(coalesce(p_full_name, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff_profiles s where s.user_id = v_uid) then
    raise exception 'staff_cannot_be_customer' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.phone is not null and u.phone <> '') then
    raise exception 'phone_required' using errcode = '42501';
  end if;
  if v_name is not null and pg_catalog.char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  insert into public.customer_profiles (user_id, full_name)
  values (v_uid, v_name)
  on conflict (user_id) do nothing;
end
$function$;

-- Internal: the purchasable state of one product right now.
create or replace function public.shop_product_buyable_stock(p_product_id uuid)
returns integer
language sql
stable
security definer
set search_path to ''
as $function$
  select case
           when p.archived_at is null and p.is_active and (c.id is null or c.is_active) then p.stock
           else 0
         end
    from public.shop_products p
    left join public.shop_categories c on c.id = p.category_id
   where p.id = p_product_id
$function$;

-- Sets the quantity of one product in the caller's cart (0 removes it). The quantity is capped at the current
-- stock and at 20 per line; the line count is capped at 20. Returns the quantity actually stored.
create or replace function public.customer_cart_set_item(p_product_id uuid, p_quantity integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_stock integer;
  v_qty integer;
  v_price bigint;
begin
  if p_quantity is null or p_quantity not between 0 and 1000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;

  if p_quantity = 0 then
    delete from public.shop_cart_items where user_id = v_uid and product_id = p_product_id;
    return 0;
  end if;

  v_stock := public.shop_product_buyable_stock(p_product_id);
  if v_stock is null then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_stock <= 0 then
    raise exception 'product_unavailable' using errcode = '22023';
  end if;

  v_qty := least(p_quantity, v_stock, 20);
  select p.price_toman into v_price from public.shop_products p where p.id = p_product_id;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop_cart:' || v_uid::text));
  if not exists (select 1 from public.shop_cart_items i where i.user_id = v_uid and i.product_id = p_product_id)
     and (select count(*) from public.shop_cart_items i where i.user_id = v_uid) >= 20 then
    raise exception 'cart_full' using errcode = '22023';
  end if;

  insert into public.shop_cart_items (user_id, product_id, quantity, price_seen_toman)
  values (v_uid, p_product_id, v_qty, v_price)
  on conflict (user_id, product_id) do update
    set quantity = excluded.quantity,
        -- Setting the quantity again means the customer has seen the current price.
        price_seen_toman = excluded.price_seen_toman,
        updated_at = pg_catalog.now();

  return v_qty;
end
$function$;

-- Adds a guest cart (from the browser cookie) to the caller's cart after sign-in: [{"product_id": uuid, "quantity": n}].
-- Unknown, hidden, archived and out-of-stock products are skipped; quantities are added and capped as above.
-- Returns the number of lines merged.
create or replace function public.customer_cart_merge(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_item jsonb;
  v_product uuid;
  v_qty integer;
  v_existing integer;
  v_merged integer := 0;
begin
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' or pg_catalog.jsonb_array_length(p_items) > 20 then
    raise exception 'invalid_cart' using errcode = '22023';
  end if;

  for v_item in select * from pg_catalog.jsonb_array_elements(p_items) loop
    begin
      v_product := (v_item ->> 'product_id')::uuid;
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      continue;
    end;
    if v_product is null or v_qty is null or v_qty < 1 then
      continue;
    end if;

    select i.quantity into v_existing from public.shop_cart_items i where i.user_id = v_uid and i.product_id = v_product;
    begin
      perform public.customer_cart_set_item(v_product, least(coalesce(v_existing, 0) + v_qty, 1000));
      v_merged := v_merged + 1;
    exception when sqlstate '22023' or sqlstate 'P0002' then
      continue; -- unavailable product or full cart: skip this line
    end;
  end loop;

  return v_merged;
end
$function$;

-- The caller's cart with CURRENT product data. price_toman and line_total_toman come from shop_products only.
-- available_quantity is what can be bought now (0 = unavailable). Lines are returned even when unavailable so the
-- customer sees why; checkout (a later phase) must use only lines whose quantity <= available_quantity.
create or replace function public.customer_cart_get()
returns table (
  product_id uuid,
  slug text,
  name text,
  cover_path text,
  quantity integer,
  price_toman bigint,
  price_seen_toman bigint,
  available_quantity integer,
  line_total_toman bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
begin
  return query
    select i.product_id,
           p.slug,
           p.name,
           (select im.storage_path from public.shop_product_images im
             where im.product_id = p.id order by im.sort_order, im.created_at limit 1),
           i.quantity,
           p.price_toman,
           i.price_seen_toman,
           least(coalesce(public.shop_product_buyable_stock(p.id), 0), 20),
           p.price_toman * i.quantity
      from public.shop_cart_items i
      join public.shop_products p on p.id = i.product_id
     where i.user_id = v_uid
     order by i.added_at;
end
$function$;

-- Removes lines that can no longer be bought and caps quantities at current stock. Returns lines changed.
create or replace function public.customer_cart_clear_unavailable()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_changed integer := 0;
  v_count integer;
begin
  delete from public.shop_cart_items i
   where i.user_id = v_uid and coalesce(public.shop_product_buyable_stock(i.product_id), 0) <= 0;
  get diagnostics v_count = row_count;
  v_changed := v_count;

  update public.shop_cart_items i
     set quantity = least(public.shop_product_buyable_stock(i.product_id), 20), updated_at = pg_catalog.now()
   where i.user_id = v_uid and i.quantity > least(public.shop_product_buyable_stock(i.product_id), 20);
  get diagnostics v_count = row_count;

  return v_changed + v_count;
end
$function$;

-- 6. Function grants.
revoke all on function public.shop_is_postal_code(text) from public, anon, authenticated;
revoke all on function public.shop_refuse_customer_staff_overlap() from public, anon, authenticated;
revoke all on function public.customer_addresses_guard() from public, anon, authenticated;
revoke all on function public.customer_addresses_after_delete() from public, anon, authenticated;
revoke all on function public.customer_require() from public, anon, authenticated;
revoke all on function public.shop_product_buyable_stock(uuid) from public, anon, authenticated;
revoke all on function public.customer_ensure_profile(text) from public, anon, authenticated;
revoke all on function public.customer_cart_set_item(uuid, integer) from public, anon, authenticated;
revoke all on function public.customer_cart_merge(jsonb) from public, anon, authenticated;
revoke all on function public.customer_cart_get() from public, anon, authenticated;
revoke all on function public.customer_cart_clear_unavailable() from public, anon, authenticated;

-- The postal-code check runs inside a CHECK constraint with the caller's role.
grant execute on function public.shop_is_postal_code(text) to authenticated, service_role;
grant execute on function public.customer_ensure_profile(text) to authenticated;
grant execute on function public.customer_cart_set_item(uuid, integer) to authenticated;
grant execute on function public.customer_cart_merge(jsonb) to authenticated;
grant execute on function public.customer_cart_get() to authenticated;
grant execute on function public.customer_cart_clear_unavailable() to authenticated;

commit;

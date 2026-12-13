-- DRAFT FOR REVIEW - NOT APPLIED. Transactional; safe to re-run. Additive on top of 20261207140000_shop_customers_cart.
--
-- PURPOSE (shop phase 3: orders, shipping and discounts; NO online payment yet)
--   * shop_settings        - one row: flat shipping cost, free-shipping threshold, stock reservation times,
--                            manual (card-to-card / phone) payment switch and instructions.
--   * shop_discounts       - product and category discounts (percent or fixed, optional dates). The best single
--                            discount per product wins; they never stack with each other.
--   * shop_coupons         - coupon codes (percent or fixed, minimum cart, total and per-customer limits, dates).
--                            One coupon per order, applied to the subtotal after product/category discounts.
--   * shop_orders / shop_order_items / shop_order_events - orders with a SNAPSHOT of names, prices and the shipping
--                            address, so later price changes or archived products never change past orders.
--   * customer_* functions - checkout preview, place order, my orders, cancel an unpaid order.
--   * admin_shop_* functions - orders (list, detail, status changes), discounts, coupons, settings (managers only).
--   * customer_cart_get / customer_cart_set_item now use the EFFECTIVE (discounted) price.
--
-- RULES (enforced in the database)
--   * Prices are never taken from the browser: placing an order prices the cart inside the database, locks the
--     products, checks stock, and compares the result with the total the customer saw (total_changed otherwise).
--   * Stock is reserved (decremented) when an order is placed. An unpaid order is released (stock restored) when it is
--     cancelled or when its reservation expires; expiry is applied lazily by every path that reads stock or orders
--     (cart, checkout preview, place order, my orders, admin orders, the storefront catalogue).
--   * Manual payment is only offered while the payment instructions are filled in.
--   * Customers can only see and cancel their OWN orders. Staff and customer identities stay separate.
--   * Order status transitions are fixed: pending_payment -> paid | cancelled; paid -> processing | cancelled;
--     processing -> shipped | cancelled; shipped -> delivered. cancelled / expired / delivered are final.
--   * Cancelling a paid order restocks it; refunding the money is done outside the system.
--
-- PREREQUISITES
--   * 20261207120000, 20261207130000, 20261207140000 applied.
--
-- PERMISSIONS
--   * All new tables: RLS enabled, no policies, every privilege revoked from anon/authenticated.
--   * Functions: SECURITY DEFINER, empty search_path. customer_* and admin_shop_* are executable by 'authenticated'
--     only (role checks inside; admin ones are manager-only). Internal helpers are executable by nobody.
--     shop_public_prices() (public effective prices for the storefront) and shop_expire_unpaid_orders() (so the
--     storefront can release expired reservations before reading stock) are executable by service_role only.
--
-- HOW TO TEST
--   supabase/tests/shop_orders_test.sql (local throwaway DB or a TEST project; never production).
--
-- ROLLBACK (manual; deletes orders, discounts and coupons)
--   drop the functions customer_checkout_preview, customer_place_order, customer_list_orders, customer_get_order,
--   customer_cancel_order, admin_shop_*_order*, admin_shop_*_discount*, admin_shop_*_coupon*, admin_shop_get_settings,
--   admin_shop_save_settings, shop_public_prices, shop_price_cart, shop_eval_coupon, shop_effective_price,
--   shop_release_order, shop_expire_unpaid_orders, shop_today_tehran; drop the tables shop_order_events,
--   shop_order_items, shop_orders, shop_coupons, shop_discounts, shop_settings; drop sequence shop_order_number_seq;
--   then re-run 20261207140000_shop_customers_cart.sql to restore the previous cart functions.

begin;

do $$
begin
  if to_regprocedure('public.customer_require()') is null
     or to_regprocedure('public.shop_product_buyable_stock(uuid)') is null
     or to_regprocedure('public.admin_require_manager()') is null then
    raise exception 'Apply 20261207120000, 20261207130000 and 20261207140000 first. Aborting without changes.';
  end if;
end
$$;

-- 1. Tables ----------------------------------------------------------------------------------------------------------

create table if not exists public.shop_settings (
  id boolean primary key default true check (id),
  shipping_cost_toman bigint not null default 0 check (shipping_cost_toman between 0 and 100000000),
  free_shipping_from_toman bigint check (free_shipping_from_toman is null or free_shipping_from_toman between 1 and 10000000000),
  online_reservation_minutes integer not null default 30 check (online_reservation_minutes between 10 and 1440),
  manual_payment_enabled boolean not null default true,
  manual_reservation_hours integer not null default 24 check (manual_reservation_hours between 1 and 168),
  payment_instructions text check (payment_instructions is null or char_length(payment_instructions) <= 1000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.shop_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.shop_discounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  product_id uuid references public.shop_products (id) on delete cascade,
  category_id uuid references public.shop_categories (id) on delete cascade,
  kind text not null check (kind in ('percent', 'fixed')),
  value bigint not null check (value between 1 and 10000000000),
  starts_on date,
  ends_on date,
  is_active boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((product_id is not null) <> (category_id is not null)),
  check (kind <> 'percent' or value <= 90),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);
create index if not exists shop_discounts_product_idx on public.shop_discounts (product_id) where product_id is not null;
create index if not exists shop_discounts_category_idx on public.shop_discounts (category_id) where category_id is not null;

create table if not exists public.shop_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,30}$'),
  kind text not null check (kind in ('percent', 'fixed')),
  value bigint not null check (value between 1 and 10000000000),
  max_discount_toman bigint check (max_discount_toman is null or max_discount_toman >= 1),
  min_cart_toman bigint not null default 0 check (min_cart_toman between 0 and 10000000000),
  max_uses integer check (max_uses is null or max_uses >= 1),
  max_uses_per_customer integer check (max_uses_per_customer is null or max_uses_per_customer >= 1),
  starts_on date,
  ends_on date,
  is_active boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 90),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create sequence if not exists public.shop_order_number_seq start 10001;

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint not null unique default nextval('public.shop_order_number_seq'),
  user_id uuid references auth.users (id) on delete set null,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'expired')),
  payment_method text not null check (payment_method in ('manual', 'zarinpal')),
  subtotal_toman bigint not null check (subtotal_toman >= 1),
  coupon_id uuid references public.shop_coupons (id) on delete restrict,
  coupon_code text,
  coupon_discount_toman bigint not null default 0 check (coupon_discount_toman >= 0),
  shipping_toman bigint not null check (shipping_toman >= 0),
  total_toman bigint not null check (total_toman >= 1),
  customer_phone text,
  recipient_name text not null,
  recipient_phone text not null,
  province text not null,
  city text not null,
  address_line text not null,
  postal_code text not null,
  tracking_code text check (tracking_code is null or char_length(tracking_code) <= 60),
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  reserved_until timestamptz,
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shop_orders_user_idx on public.shop_orders (user_id, created_at desc);
create index if not exists shop_orders_status_idx on public.shop_orders (status, created_at desc);
create index if not exists shop_orders_coupon_idx on public.shop_orders (coupon_id) where coupon_id is not null;

create table if not exists public.shop_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders (id) on delete cascade,
  product_id uuid not null references public.shop_products (id) on delete restrict,
  product_name text not null,
  product_sku text,
  cover_path text,
  list_price_toman bigint not null check (list_price_toman >= 1),
  unit_price_toman bigint not null check (unit_price_toman >= 1),
  quantity integer not null check (quantity between 1 and 20),
  line_total_toman bigint not null check (line_total_toman >= 1)
);
create index if not exists shop_order_items_order_idx on public.shop_order_items (order_id);
create index if not exists shop_order_items_product_idx on public.shop_order_items (product_id);

create table if not exists public.shop_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor text not null check (actor in ('customer', 'staff', 'system')),
  actor_user_id uuid references auth.users (id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists shop_order_events_order_idx on public.shop_order_events (order_id, created_at);

drop trigger if exists shop_settings_touch_updated_at on public.shop_settings;
create trigger shop_settings_touch_updated_at before update on public.shop_settings
  for each row execute function public.shop_touch_updated_at();
drop trigger if exists shop_discounts_touch_updated_at on public.shop_discounts;
create trigger shop_discounts_touch_updated_at before update on public.shop_discounts
  for each row execute function public.shop_touch_updated_at();
drop trigger if exists shop_coupons_touch_updated_at on public.shop_coupons;
create trigger shop_coupons_touch_updated_at before update on public.shop_coupons
  for each row execute function public.shop_touch_updated_at();
drop trigger if exists shop_orders_touch_updated_at on public.shop_orders;
create trigger shop_orders_touch_updated_at before update on public.shop_orders
  for each row execute function public.shop_touch_updated_at();

alter table public.shop_settings enable row level security;
alter table public.shop_discounts enable row level security;
alter table public.shop_coupons enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;
alter table public.shop_order_events enable row level security;

revoke all on table public.shop_settings from anon, authenticated;
revoke all on table public.shop_discounts from anon, authenticated;
revoke all on table public.shop_coupons from anon, authenticated;
revoke all on table public.shop_orders from anon, authenticated;
revoke all on table public.shop_order_items from anon, authenticated;
revoke all on table public.shop_order_events from anon, authenticated;
revoke all on sequence public.shop_order_number_seq from anon, authenticated;

-- 2. Pricing helpers (internal) --------------------------------------------------------------------------------------

create or replace function public.shop_today_tehran()
returns date
language sql
stable
set search_path to ''
as $function$ select (pg_catalog.now() at time zone 'Asia/Tehran')::date $function$;

-- Current price of one product: the cheapest result among its ACTIVE, in-date product and category discounts,
-- never below 1 toman; the list price when no discount applies; null when the product does not exist.
create or replace function public.shop_effective_price(p_product_id uuid)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  with p as (
    select s.id, s.price_toman, s.category_id from public.shop_products s where s.id = p_product_id
  ),
  d as (
    select case when x.kind = 'percent'
                then greatest(1, p.price_toman - (p.price_toman * x.value) / 100)
                else greatest(1, p.price_toman - x.value) end as price
      from p
      join public.shop_discounts x
        on x.is_active
       and (x.product_id = p.id or (x.category_id is not null and x.category_id = p.category_id))
       and (x.starts_on is null or x.starts_on <= public.shop_today_tehran())
       and (x.ends_on is null or x.ends_on >= public.shop_today_tehran())
  )
  select coalesce((select min(d.price) from d), (select p.price_toman from p))
$function$;

-- Coupon check for a cart subtotal. Returns {coupon_id, code, discount, problem}; problem is null when it applies.
create or replace function public.shop_eval_coupon(p_uid uuid, p_code text, p_subtotal bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_code text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')));
  c public.shop_coupons%rowtype;
  v_today date := public.shop_today_tehran();
  v_discount bigint;
  v_problem text;
begin
  if v_code = '' then
    return pg_catalog.jsonb_build_object('coupon_id', null, 'code', null, 'discount', 0, 'problem', null);
  end if;

  select * into c from public.shop_coupons k where k.code = v_code;
  if not found or not c.is_active then
    v_problem := 'coupon_invalid';
  elsif c.starts_on is not null and c.starts_on > v_today then
    v_problem := 'coupon_not_started';
  elsif c.ends_on is not null and c.ends_on < v_today then
    v_problem := 'coupon_expired';
  elsif p_subtotal < c.min_cart_toman then
    v_problem := 'coupon_min_cart';
  elsif c.max_uses is not null and (
          select count(*) from public.shop_orders o
           where o.coupon_id = c.id and o.status not in ('cancelled', 'expired')) >= c.max_uses then
    v_problem := 'coupon_used_up';
  elsif c.max_uses_per_customer is not null and (
          select count(*) from public.shop_orders o
           where o.coupon_id = c.id and o.user_id = p_uid and o.status not in ('cancelled', 'expired')) >= c.max_uses_per_customer then
    v_problem := 'coupon_used_by_you';
  end if;

  if v_problem is not null then
    return pg_catalog.jsonb_build_object('coupon_id', null, 'code', v_code, 'discount', 0, 'problem', v_problem);
  end if;

  if c.kind = 'percent' then
    v_discount := (p_subtotal * c.value) / 100;
    if c.max_discount_toman is not null then v_discount := least(v_discount, c.max_discount_toman); end if;
  else
    v_discount := c.value;
  end if;
  -- At least 1 toman of goods is always paid for.
  v_discount := greatest(0, least(v_discount, p_subtotal - 1));

  return pg_catalog.jsonb_build_object('coupon_id', c.id, 'code', c.code, 'discount', v_discount, 'problem', null);
end
$function$;

-- Prices the customer's cart from the CURRENT database state. Lines that cannot be bought are listed (ok = false) but
-- not counted. Shipping is the flat cost, free when the goods total (after the coupon) reaches the threshold.
create or replace function public.shop_price_cart(p_uid uuid, p_coupon text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  s public.shop_settings%rowtype;
  v_lines jsonb;
  v_subtotal bigint;
  v_problem_lines integer;
  v_coupon jsonb;
  v_after bigint;
  v_shipping bigint;
begin
  select * into s from public.shop_settings x where x.id;

  with l as (
    select i.added_at, i.product_id, p.slug, p.name, p.sku,
           p.price_toman as list_price,
           public.shop_effective_price(p.id) as unit_price,
           i.quantity,
           least(coalesce(public.shop_product_buyable_stock(p.id), 0), 20) as available,
           (select im.storage_path from public.shop_product_images im
             where im.product_id = p.id order by im.sort_order, im.created_at limit 1) as cover_path
      from public.shop_cart_items i
      join public.shop_products p on p.id = i.product_id
     where i.user_id = p_uid
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'product_id', l.product_id, 'slug', l.slug, 'name', l.name, 'sku', l.sku, 'cover_path', l.cover_path,
           'list_price_toman', l.list_price, 'unit_price_toman', l.unit_price, 'quantity', l.quantity,
           'available_quantity', l.available,
           'ok', (l.available > 0 and l.quantity <= l.available),
           'line_total_toman', l.unit_price * l.quantity) order by l.added_at), '[]'::jsonb),
         coalesce(sum(l.unit_price * l.quantity) filter (where l.available > 0 and l.quantity <= l.available), 0),
         count(*) filter (where not (l.available > 0 and l.quantity <= l.available))
    into v_lines, v_subtotal, v_problem_lines
    from l;

  v_coupon := public.shop_eval_coupon(p_uid, p_coupon, v_subtotal);
  v_after := v_subtotal - coalesce((v_coupon ->> 'discount')::bigint, 0);
  v_shipping := case
    when v_subtotal = 0 then 0
    when s.free_shipping_from_toman is not null and v_after >= s.free_shipping_from_toman then 0
    else s.shipping_cost_toman end;

  return pg_catalog.jsonb_build_object(
    'lines', v_lines,
    'subtotal_toman', v_subtotal,
    'coupon_id', v_coupon -> 'coupon_id',
    'coupon_code', v_coupon -> 'code',
    'coupon_discount_toman', coalesce((v_coupon ->> 'discount')::bigint, 0),
    'coupon_problem', v_coupon -> 'problem',
    'shipping_toman', v_shipping,
    'total_toman', v_after + v_shipping,
    'problem_lines', v_problem_lines,
    'free_shipping_from_toman', s.free_shipping_from_toman,
    -- Manual payment is only offered while the customer can be told HOW to pay (instructions filled in).
    'manual_payment_enabled', (s.manual_payment_enabled and coalesce(pg_catalog.btrim(s.payment_instructions), '') <> ''));
end
$function$;

-- Effective prices of every public product, for the storefront (read with the server key).
create or replace function public.shop_public_prices()
returns table (product_id uuid, list_price_toman bigint, price_toman bigint)
language sql
stable
security definer
set search_path to ''
as $function$
  select p.id, p.price_toman, public.shop_effective_price(p.id)
    from public.shop_products p
   where p.is_active and p.archived_at is null
$function$;

-- 3. Releasing orders (internal) -------------------------------------------------------------------------------------

-- Moves an order to a released state (cancelled / expired), restocks its items and records the event.
create or replace function public.shop_release_order(p_order_id uuid, p_to text, p_actor text, p_actor_user uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_from text;
begin
  select o.status into v_from from public.shop_orders o where o.id = p_order_id for update;
  if v_from is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  -- Lock the products in id order first (the same order placing an order uses), then restock.
  perform 1 from public.shop_products p
   where p.id in (select i.product_id from public.shop_order_items i where i.order_id = p_order_id)
   order by p.id for update;

  update public.shop_products p
     set stock = least(p.stock + x.quantity, 100000)
    from (select i.product_id, sum(i.quantity)::integer as quantity
            from public.shop_order_items i where i.order_id = p_order_id group by i.product_id) x
   where p.id = x.product_id;

  update public.shop_orders o
     set status = p_to, cancelled_at = pg_catalog.now(), cancel_reason = p_note, reserved_until = null
   where o.id = p_order_id;

  insert into public.shop_order_events (order_id, from_status, to_status, actor, actor_user_id, note)
  values (p_order_id, v_from, p_to, p_actor, p_actor_user, p_note);
end
$function$;

-- Releases every unpaid order whose reservation has run out. Called lazily whenever orders are read or placed.
create or replace function public.shop_expire_unpaid_orders()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  v_count integer := 0;
begin
  for r in select o.id from public.shop_orders o
            where o.status = 'pending_payment' and o.reserved_until is not null and o.reserved_until < pg_catalog.now()
            order by o.id
            for update skip locked loop
    perform public.shop_release_order(r.id, 'expired', 'system', null, 'reservation_expired');
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$function$;

-- 4. Cart functions now use the effective price ----------------------------------------------------------------------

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

  -- An unpaid order whose reservation ran out must give its stock back before availability is checked.
  perform public.shop_expire_unpaid_orders();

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
  v_price := public.shop_effective_price(p_product_id);

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop_cart:' || v_uid::text));
  if not exists (select 1 from public.shop_cart_items i where i.user_id = v_uid and i.product_id = p_product_id)
     and (select count(*) from public.shop_cart_items i where i.user_id = v_uid) >= 20 then
    raise exception 'cart_full' using errcode = '22023';
  end if;

  insert into public.shop_cart_items (user_id, product_id, quantity, price_seen_toman)
  values (v_uid, p_product_id, v_qty, v_price)
  on conflict (user_id, product_id) do update
    set quantity = excluded.quantity,
        price_seen_toman = excluded.price_seen_toman,
        updated_at = pg_catalog.now();

  return v_qty;
end
$function$;

drop function if exists public.customer_cart_get();
create function public.customer_cart_get()
returns table (
  product_id uuid,
  slug text,
  name text,
  cover_path text,
  quantity integer,
  price_toman bigint,
  list_price_toman bigint,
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
  perform public.shop_expire_unpaid_orders();

  return query
    select i.product_id,
           p.slug,
           p.name,
           (select im.storage_path from public.shop_product_images im
             where im.product_id = p.id order by im.sort_order, im.created_at limit 1),
           i.quantity,
           public.shop_effective_price(p.id),
           p.price_toman,
           i.price_seen_toman,
           least(coalesce(public.shop_product_buyable_stock(p.id), 0), 20),
           public.shop_effective_price(p.id) * i.quantity
      from public.shop_cart_items i
      join public.shop_products p on p.id = i.product_id
     where i.user_id = v_uid
     order by i.added_at;
end
$function$;

-- 5. Customer: checkout, orders --------------------------------------------------------------------------------------

create or replace function public.customer_checkout_preview(p_coupon text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
begin
  perform public.shop_expire_unpaid_orders();
  return public.shop_price_cart(v_uid, p_coupon);
end
$function$;

-- Places an order for the caller's cart. p_expected_total is the total the customer saw; if prices, shipping or the
-- coupon changed meanwhile the call fails with total_changed and nothing is written.
create or replace function public.customer_place_order(p_address_id uuid, p_coupon text, p_expected_total bigint)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  s public.shop_settings%rowtype;
  a public.customer_addresses%rowtype;
  v_priced jsonb;
  v_id uuid;
  v_phone text;
begin
  -- One order at a time per customer (double clicks, two tabs).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop_order:' || v_uid::text));
  perform public.shop_expire_unpaid_orders();

  select * into s from public.shop_settings x where x.id;
  if not s.manual_payment_enabled or coalesce(pg_catalog.btrim(s.payment_instructions), '') = '' then
    raise exception 'payment_method_unavailable' using errcode = '22023';
  end if;

  select * into a from public.customer_addresses d where d.id = p_address_id and d.user_id = v_uid;
  if not found then
    raise exception 'address_not_found' using errcode = 'P0002';
  end if;

  if not exists (select 1 from public.shop_cart_items i where i.user_id = v_uid) then
    raise exception 'cart_empty' using errcode = '22023';
  end if;

  -- Lock the products (id order) and the coupon before pricing, so stock and limits cannot change underneath.
  perform 1 from public.shop_products p
   where p.id in (select i.product_id from public.shop_cart_items i where i.user_id = v_uid)
   order by p.id for update;
  if pg_catalog.btrim(coalesce(p_coupon, '')) <> '' then
    perform 1 from public.shop_coupons k where k.code = pg_catalog.upper(pg_catalog.btrim(p_coupon)) for update;
  end if;

  v_priced := public.shop_price_cart(v_uid, p_coupon);

  if (v_priced ->> 'problem_lines')::integer > 0 then
    raise exception 'cart_has_problems' using errcode = '22023';
  end if;
  if (v_priced ->> 'coupon_problem') is not null then
    raise exception 'coupon_invalid' using errcode = '22023', detail = v_priced ->> 'coupon_problem';
  end if;
  if p_expected_total is null or p_expected_total <> (v_priced ->> 'total_toman')::bigint then
    raise exception 'total_changed' using errcode = '22023', detail = v_priced ->> 'total_toman';
  end if;

  select u.phone into v_phone from auth.users u where u.id = v_uid;

  insert into public.shop_orders (user_id, status, payment_method, subtotal_toman, coupon_id, coupon_code,
                                  coupon_discount_toman, shipping_toman, total_toman, customer_phone,
                                  recipient_name, recipient_phone, province, city, address_line, postal_code,
                                  reserved_until)
  values (v_uid, 'pending_payment', 'manual', (v_priced ->> 'subtotal_toman')::bigint,
          nullif(v_priced ->> 'coupon_id', '')::uuid, nullif(v_priced ->> 'coupon_code', ''),
          (v_priced ->> 'coupon_discount_toman')::bigint, (v_priced ->> 'shipping_toman')::bigint,
          (v_priced ->> 'total_toman')::bigint, v_phone,
          a.recipient_name, a.recipient_phone, a.province, a.city, a.address_line, a.postal_code,
          pg_catalog.now() + pg_catalog.make_interval(hours => s.manual_reservation_hours))
  returning id into v_id;

  insert into public.shop_order_items (order_id, product_id, product_name, product_sku, cover_path,
                                       list_price_toman, unit_price_toman, quantity, line_total_toman)
  select v_id, (l ->> 'product_id')::uuid, l ->> 'name', nullif(l ->> 'sku', ''), nullif(l ->> 'cover_path', ''),
         (l ->> 'list_price_toman')::bigint, (l ->> 'unit_price_toman')::bigint,
         (l ->> 'quantity')::integer, (l ->> 'line_total_toman')::bigint
    from pg_catalog.jsonb_array_elements(v_priced -> 'lines') l;

  update public.shop_products p
     set stock = p.stock - i.quantity
    from public.shop_order_items i
   where i.order_id = v_id and p.id = i.product_id;

  delete from public.shop_cart_items where user_id = v_uid;

  insert into public.shop_order_events (order_id, from_status, to_status, actor, actor_user_id, note)
  values (v_id, null, 'pending_payment', 'customer', v_uid, null);

  return v_id;
end
$function$;

create or replace function public.customer_list_orders()
returns table (
  id uuid,
  order_number bigint,
  status text,
  total_toman bigint,
  created_at timestamptz,
  item_count integer,
  first_item text
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
begin
  perform public.shop_expire_unpaid_orders();

  return query
    select o.id, o.order_number, o.status, o.total_toman, o.created_at,
           (select coalesce(sum(i.quantity), 0)::integer from public.shop_order_items i where i.order_id = o.id),
           (select i.product_name from public.shop_order_items i where i.order_id = o.id order by i.line_total_toman desc limit 1)
      from public.shop_orders o
     where o.user_id = v_uid
     order by o.created_at desc
     limit 100;
end
$function$;

create or replace function public.customer_get_order(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_result jsonb;
begin
  perform public.shop_expire_unpaid_orders();

  select pg_catalog.jsonb_build_object(
           'id', o.id, 'order_number', o.order_number, 'status', o.status, 'payment_method', o.payment_method,
           'subtotal_toman', o.subtotal_toman, 'coupon_code', o.coupon_code,
           'coupon_discount_toman', o.coupon_discount_toman, 'shipping_toman', o.shipping_toman,
           'total_toman', o.total_toman, 'recipient_name', o.recipient_name, 'recipient_phone', o.recipient_phone,
           'province', o.province, 'city', o.city, 'address_line', o.address_line, 'postal_code', o.postal_code,
           'tracking_code', o.tracking_code, 'reserved_until', o.reserved_until, 'created_at', o.created_at,
           'paid_at', o.paid_at, 'shipped_at', o.shipped_at, 'delivered_at', o.delivered_at,
           'cancelled_at', o.cancelled_at,
           'payment_instructions', case when o.status = 'pending_payment' and o.payment_method = 'manual'
                                        then (select x.payment_instructions from public.shop_settings x where x.id) end,
           'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'product_id', i.product_id, 'name', i.product_name, 'sku', i.product_sku,
                      'cover_path', i.cover_path, 'list_price_toman', i.list_price_toman,
                      'unit_price_toman', i.unit_price_toman, 'quantity', i.quantity,
                      'line_total_toman', i.line_total_toman) order by i.line_total_toman desc)
                      from public.shop_order_items i where i.order_id = o.id), '[]'::jsonb))
    into v_result
    from public.shop_orders o
   where o.id = p_id and o.user_id = v_uid;

  return v_result;
end
$function$;

create or replace function public.customer_cancel_order(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_status text;
begin
  perform public.shop_expire_unpaid_orders();

  select o.status into v_status from public.shop_orders o where o.id = p_id and o.user_id = v_uid for update;
  if v_status is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending_payment' then
    raise exception 'order_not_cancellable' using errcode = '22023';
  end if;

  perform public.shop_release_order(p_id, 'cancelled', 'customer', v_uid, 'cancelled_by_customer');
end
$function$;

-- 6. Admin: orders ---------------------------------------------------------------------------------------------------

create or replace function public.admin_shop_list_orders(
  p_status text default 'all',
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  order_number bigint,
  status text,
  recipient_name text,
  recipient_phone text,
  total_toman bigint,
  created_at timestamptz,
  item_count integer,
  total_count bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := coalesce(p_status, 'all');
begin
  perform public.admin_require_manager();
  if v_status not in ('all', 'pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'expired', 'open') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  perform public.shop_expire_unpaid_orders();

  return query
    select o.id, o.order_number, o.status, o.recipient_name, o.recipient_phone, o.total_toman, o.created_at,
           (select coalesce(sum(i.quantity), 0)::integer from public.shop_order_items i where i.order_id = o.id),
           count(*) over ()
      from public.shop_orders o
     where (v_status = 'all'
            or (v_status = 'open' and o.status in ('pending_payment', 'paid', 'processing', 'shipped'))
            or o.status = v_status)
       and (v_search is null
            or o.order_number::text = v_search
            or o.recipient_name ilike '%' || v_search || '%'
            or o.recipient_phone like '%' || v_search || '%'
            or o.tracking_code = v_search)
     order by o.created_at desc
     limit v_limit offset v_offset;
end
$function$;

create or replace function public.admin_shop_get_order(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  perform public.admin_require_manager();
  perform public.shop_expire_unpaid_orders();

  select pg_catalog.jsonb_build_object(
           'id', o.id, 'order_number', o.order_number, 'status', o.status, 'payment_method', o.payment_method,
           'subtotal_toman', o.subtotal_toman, 'coupon_code', o.coupon_code,
           'coupon_discount_toman', o.coupon_discount_toman, 'shipping_toman', o.shipping_toman,
           'total_toman', o.total_toman, 'customer_phone', o.customer_phone,
           'recipient_name', o.recipient_name, 'recipient_phone', o.recipient_phone, 'province', o.province,
           'city', o.city, 'address_line', o.address_line, 'postal_code', o.postal_code,
           'tracking_code', o.tracking_code, 'admin_note', o.admin_note, 'reserved_until', o.reserved_until,
           'created_at', o.created_at, 'paid_at', o.paid_at, 'shipped_at', o.shipped_at,
           'delivered_at', o.delivered_at, 'cancelled_at', o.cancelled_at, 'cancel_reason', o.cancel_reason,
           'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'product_id', i.product_id, 'name', i.product_name, 'sku', i.product_sku,
                      'cover_path', i.cover_path, 'list_price_toman', i.list_price_toman,
                      'unit_price_toman', i.unit_price_toman, 'quantity', i.quantity,
                      'line_total_toman', i.line_total_toman) order by i.line_total_toman desc)
                      from public.shop_order_items i where i.order_id = o.id), '[]'::jsonb),
           'events', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'from_status', e.from_status, 'to_status', e.to_status, 'actor', e.actor,
                      'note', e.note, 'created_at', e.created_at) order by e.created_at, e.id)
                      from public.shop_order_events e where e.order_id = o.id), '[]'::jsonb))
    into v_result
    from public.shop_orders o
   where o.id = p_id;

  return v_result;
end
$function$;

create or replace function public.admin_shop_set_order_status(p_id uuid, p_to text, p_note text, p_tracking text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_from text;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_tracking text := nullif(pg_catalog.btrim(coalesce(p_tracking, '')), '');
  v_actor uuid := (select auth.uid());
begin
  perform public.admin_require_manager();
  if v_note is not null and pg_catalog.char_length(v_note) > 500 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  if v_tracking is not null and pg_catalog.char_length(v_tracking) > 60 then
    raise exception 'invalid_tracking' using errcode = '22023';
  end if;
  perform public.shop_expire_unpaid_orders();

  select o.status into v_from from public.shop_orders o where o.id = p_id for update;
  if v_from is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  if p_to is null then
    raise exception 'invalid_transition' using errcode = '22023';
  end if;

  if not ((v_from = 'pending_payment' and p_to in ('paid', 'cancelled'))
       or (v_from = 'paid' and p_to in ('processing', 'cancelled'))
       or (v_from = 'processing' and p_to in ('shipped', 'cancelled'))
       or (v_from = 'shipped' and p_to = 'delivered')) then
    raise exception 'invalid_transition' using errcode = '22023';
  end if;

  if p_to = 'cancelled' then
    perform public.shop_release_order(p_id, 'cancelled', 'staff', v_actor, coalesce(v_note, 'cancelled_by_staff'));
    return;
  end if;

  update public.shop_orders o
     set status = p_to,
         reserved_until = null,
         paid_at = case when p_to = 'paid' then pg_catalog.now() else o.paid_at end,
         shipped_at = case when p_to = 'shipped' then pg_catalog.now() else o.shipped_at end,
         delivered_at = case when p_to = 'delivered' then pg_catalog.now() else o.delivered_at end,
         tracking_code = case when p_to = 'shipped' and v_tracking is not null then v_tracking else o.tracking_code end
   where o.id = p_id;

  insert into public.shop_order_events (order_id, from_status, to_status, actor, actor_user_id, note)
  values (p_id, v_from, p_to, 'staff', v_actor, v_note);
end
$function$;

create or replace function public.admin_shop_save_order_note(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  perform public.admin_require_manager();
  if v_note is not null and pg_catalog.char_length(v_note) > 1000 then
    raise exception 'invalid_note' using errcode = '22023';
  end if;
  update public.shop_orders o set admin_note = v_note where o.id = p_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
end
$function$;

-- 7. Admin: discounts, coupons, settings -----------------------------------------------------------------------------

create or replace function public.admin_shop_list_discounts()
returns table (
  id uuid,
  name text,
  product_id uuid,
  product_name text,
  category_id uuid,
  category_name text,
  kind text,
  value bigint,
  starts_on date,
  ends_on date,
  is_active boolean,
  running boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();
  return query
    select d.id, d.name, d.product_id, p.name, d.category_id, c.name, d.kind, d.value, d.starts_on, d.ends_on, d.is_active,
           (d.is_active and (d.starts_on is null or d.starts_on <= public.shop_today_tehran())
                        and (d.ends_on is null or d.ends_on >= public.shop_today_tehran()))
      from public.shop_discounts d
      left join public.shop_products p on p.id = d.product_id
      left join public.shop_categories c on c.id = d.category_id
     order by d.created_at desc;
end
$function$;

create or replace function public.admin_shop_save_discount(
  p_id uuid, p_name text, p_product_id uuid, p_category_id uuid, p_kind text, p_value bigint,
  p_starts_on date, p_ends_on date, p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
begin
  perform public.admin_require_manager();

  if pg_catalog.char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if (p_product_id is null) = (p_category_id is null) then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  if p_kind not in ('percent', 'fixed') or p_value is null or p_value < 1 or p_value > 10000000000
     or (p_kind = 'percent' and p_value > 90) then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_starts_on > p_ends_on then
    raise exception 'invalid_dates' using errcode = '22023';
  end if;
  if p_product_id is not null and not exists (select 1 from public.shop_products p where p.id = p_product_id) then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if p_category_id is not null and not exists (select 1 from public.shop_categories c where c.id = p_category_id) then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;

  if p_id is null then
    insert into public.shop_discounts (name, product_id, category_id, kind, value, starts_on, ends_on, is_active, updated_by)
    values (v_name, p_product_id, p_category_id, p_kind, p_value, p_starts_on, p_ends_on, coalesce(p_is_active, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.shop_discounts d
       set name = v_name, product_id = p_product_id, category_id = p_category_id, kind = p_kind, value = p_value,
           starts_on = p_starts_on, ends_on = p_ends_on, is_active = coalesce(p_is_active, true),
           updated_by = (select auth.uid())
     where d.id = p_id
    returning d.id into v_id;
    if v_id is null then
      raise exception 'discount_not_found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end
$function$;

create or replace function public.admin_shop_delete_discount(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();
  delete from public.shop_discounts d where d.id = p_id;
  if not found then
    raise exception 'discount_not_found' using errcode = 'P0002';
  end if;
end
$function$;

create or replace function public.admin_shop_list_coupons()
returns table (
  id uuid,
  code text,
  kind text,
  value bigint,
  max_discount_toman bigint,
  min_cart_toman bigint,
  max_uses integer,
  max_uses_per_customer integer,
  starts_on date,
  ends_on date,
  is_active boolean,
  used_count bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();
  return query
    select k.id, k.code, k.kind, k.value, k.max_discount_toman, k.min_cart_toman, k.max_uses, k.max_uses_per_customer,
           k.starts_on, k.ends_on, k.is_active,
           (select count(*) from public.shop_orders o where o.coupon_id = k.id and o.status not in ('cancelled', 'expired'))
      from public.shop_coupons k
     order by k.created_at desc;
end
$function$;

create or replace function public.admin_shop_save_coupon(
  p_id uuid, p_code text, p_kind text, p_value bigint, p_max_discount bigint, p_min_cart bigint,
  p_max_uses integer, p_max_per_customer integer, p_starts_on date, p_ends_on date, p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_code text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')));
begin
  perform public.admin_require_manager();

  if v_code !~ '^[A-Z0-9_-]{3,30}$' then
    raise exception 'invalid_code' using errcode = '22023';
  end if;
  if p_kind not in ('percent', 'fixed') or p_value is null or p_value < 1 or p_value > 10000000000
     or (p_kind = 'percent' and p_value > 90) then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if (p_max_discount is not null and p_max_discount < 1) or coalesce(p_min_cart, 0) < 0
     or (p_max_uses is not null and p_max_uses < 1) or (p_max_per_customer is not null and p_max_per_customer < 1) then
    raise exception 'invalid_limits' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_starts_on > p_ends_on then
    raise exception 'invalid_dates' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.shop_coupons (code, kind, value, max_discount_toman, min_cart_toman, max_uses,
                                     max_uses_per_customer, starts_on, ends_on, is_active, updated_by)
    values (v_code, p_kind, p_value, p_max_discount, coalesce(p_min_cart, 0), p_max_uses, p_max_per_customer,
            p_starts_on, p_ends_on, coalesce(p_is_active, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.shop_coupons k
       set code = v_code, kind = p_kind, value = p_value, max_discount_toman = p_max_discount,
           min_cart_toman = coalesce(p_min_cart, 0), max_uses = p_max_uses, max_uses_per_customer = p_max_per_customer,
           starts_on = p_starts_on, ends_on = p_ends_on, is_active = coalesce(p_is_active, true),
           updated_by = (select auth.uid())
     where k.id = p_id
    returning k.id into v_id;
    if v_id is null then
      raise exception 'coupon_not_found' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end
$function$;

-- A coupon that was used by any order is deactivated instead of deleted (the order keeps pointing at it).
create or replace function public.admin_shop_delete_coupon(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();
  if exists (select 1 from public.shop_orders o where o.coupon_id = p_id) then
    raise exception 'coupon_used' using errcode = '23503';
  end if;
  delete from public.shop_coupons k where k.id = p_id;
  if not found then
    raise exception 'coupon_not_found' using errcode = 'P0002';
  end if;
end
$function$;

create or replace function public.admin_shop_get_settings()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  perform public.admin_require_manager();
  select pg_catalog.to_jsonb(s) - 'updated_by' - 'id' into v_result from public.shop_settings s where s.id;
  return v_result;
end
$function$;

create or replace function public.admin_shop_save_settings(
  p_shipping bigint, p_free_from bigint, p_online_minutes integer, p_manual_enabled boolean,
  p_manual_hours integer, p_instructions text
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_text text := nullif(pg_catalog.btrim(coalesce(p_instructions, '')), '');
begin
  perform public.admin_require_manager();
  if p_shipping is null or p_shipping not between 0 and 100000000 then
    raise exception 'invalid_shipping' using errcode = '22023';
  end if;
  if p_free_from is not null and p_free_from not between 1 and 10000000000 then
    raise exception 'invalid_free_shipping' using errcode = '22023';
  end if;
  if p_online_minutes is null or p_online_minutes not between 10 and 1440
     or p_manual_hours is null or p_manual_hours not between 1 and 168 then
    raise exception 'invalid_reservation' using errcode = '22023';
  end if;
  if v_text is not null and pg_catalog.char_length(v_text) > 1000 then
    raise exception 'invalid_instructions' using errcode = '22023';
  end if;

  update public.shop_settings s
     set shipping_cost_toman = p_shipping, free_shipping_from_toman = p_free_from,
         online_reservation_minutes = p_online_minutes, manual_payment_enabled = coalesce(p_manual_enabled, true),
         manual_reservation_hours = p_manual_hours, payment_instructions = v_text, updated_by = (select auth.uid())
   where s.id;
end
$function$;

-- 8. Grants ----------------------------------------------------------------------------------------------------------

revoke all on function public.shop_today_tehran() from public, anon, authenticated;
revoke all on function public.shop_effective_price(uuid) from public, anon, authenticated;
revoke all on function public.shop_eval_coupon(uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.shop_price_cart(uuid, text) from public, anon, authenticated;
revoke all on function public.shop_public_prices() from public, anon, authenticated;
revoke all on function public.shop_release_order(uuid, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.shop_expire_unpaid_orders() from public, anon, authenticated;
revoke all on function public.customer_cart_set_item(uuid, integer) from public, anon, authenticated;
revoke all on function public.customer_cart_get() from public, anon, authenticated;
revoke all on function public.customer_checkout_preview(text) from public, anon, authenticated;
revoke all on function public.customer_place_order(uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.customer_list_orders() from public, anon, authenticated;
revoke all on function public.customer_get_order(uuid) from public, anon, authenticated;
revoke all on function public.customer_cancel_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_list_orders(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_get_order(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_set_order_status(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_shop_save_order_note(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_shop_list_discounts() from public, anon, authenticated;
revoke all on function public.admin_shop_save_discount(uuid, text, uuid, uuid, text, bigint, date, date, boolean) from public, anon, authenticated;
revoke all on function public.admin_shop_delete_discount(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_list_coupons() from public, anon, authenticated;
revoke all on function public.admin_shop_save_coupon(uuid, text, text, bigint, bigint, bigint, integer, integer, date, date, boolean) from public, anon, authenticated;
revoke all on function public.admin_shop_delete_coupon(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_get_settings() from public, anon, authenticated;
revoke all on function public.admin_shop_save_settings(bigint, bigint, integer, boolean, integer, text) from public, anon, authenticated;

grant execute on function public.shop_public_prices() to service_role;
-- The storefront releases expired reservations before it reads stock (server key only).
grant execute on function public.shop_expire_unpaid_orders() to service_role;
grant execute on function public.customer_cart_set_item(uuid, integer) to authenticated;
grant execute on function public.customer_cart_get() to authenticated;
grant execute on function public.customer_checkout_preview(text) to authenticated;
grant execute on function public.customer_place_order(uuid, text, bigint) to authenticated;
grant execute on function public.customer_list_orders() to authenticated;
grant execute on function public.customer_get_order(uuid) to authenticated;
grant execute on function public.customer_cancel_order(uuid) to authenticated;
grant execute on function public.admin_shop_list_orders(text, text, integer, integer) to authenticated;
grant execute on function public.admin_shop_get_order(uuid) to authenticated;
grant execute on function public.admin_shop_set_order_status(uuid, text, text, text) to authenticated;
grant execute on function public.admin_shop_save_order_note(uuid, text) to authenticated;
grant execute on function public.admin_shop_list_discounts() to authenticated;
grant execute on function public.admin_shop_save_discount(uuid, text, uuid, uuid, text, bigint, date, date, boolean) to authenticated;
grant execute on function public.admin_shop_delete_discount(uuid) to authenticated;
grant execute on function public.admin_shop_list_coupons() to authenticated;
grant execute on function public.admin_shop_save_coupon(uuid, text, text, bigint, bigint, bigint, integer, integer, date, date, boolean) to authenticated;
grant execute on function public.admin_shop_delete_coupon(uuid) to authenticated;
grant execute on function public.admin_shop_get_settings() to authenticated;
grant execute on function public.admin_shop_save_settings(bigint, bigint, integer, boolean, integer, text) to authenticated;

commit;

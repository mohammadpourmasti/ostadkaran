-- Security / behaviour test for 20261209120000_shop_orders_discounts.sql (orders, shipping, discounts, coupons).
--
-- Run it on a LOCAL throwaway database or on a separate Supabase TEST project that has ALL migrations in
-- supabase/migrations applied. NEVER run it on production.
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/shop_orders_test.sql
--
-- One transaction that ends with ROLLBACK. Each check prints "PASS : ..." / "FAIL : ...". Any failure raises at the end.
-- Covers: effective prices (best single discount, dates, inactive), coupons (limits, dates, caps), shipping, placing
-- an order (server-side pricing, total_changed, stock, snapshot, cart cleared), cross-customer isolation, cancel and
-- expiry (restock, coupon release), status transitions and staff-only access, settings.
-- Requires the roles anon / authenticated, auth.users(id, email, phone) and auth.uid() (supabase/tests/local-shim.sql).

begin;

create schema if not exists ot;
create table ot.results (name text, ok boolean, detail text);
grant usage on schema ot to public;
grant insert on ot.results to public;

create function ot.check(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into ot.results values (p_name, coalesce(p_ok, false), p_detail);
  raise notice '% : %', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_name || coalesce(' [' || p_detail || ']', '');
end $$;
grant execute on function ot.check(text, boolean, text) to public;

-- Runs p_sql as the given user (null = anon) and returns the error message ('' when it succeeded).
create function ot.try_as(p_user uuid, p_sql text) returns text
language plpgsql as $$
declare v_err text := '';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  execute 'set local role ' || case when p_user is null then 'anon' else 'authenticated' end;
  begin
    execute p_sql;
  exception when others then
    v_err := sqlerrm;
  end;
  reset role;
  return v_err;
end $$;

create temp table ids (name text primary key, id uuid);
grant all on ids to public;

-- People: M manager, O operator (staff); A and B customers.
insert into auth.users (id, email, phone) values
  ('11111111-1111-1111-1111-111111111111', 'manager@test.local', null),
  ('22222222-2222-2222-2222-222222222222', 'operator@test.local', null),
  ('aaaaaaaa-0000-0000-0000-00000000000a', null, '989121111111'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', null, '989122222222');
insert into public.staff_profiles (user_id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'مدیر تست', 'manager'),
  ('22222222-2222-2222-2222-222222222222', 'اپراتور تست', 'operator');

-- 1. Structure and grants ----------------------------------------------------------------------------------------------
select ot.check('RLS on the 6 new tables',
  (select count(*) from pg_tables where schemaname = 'public' and rowsecurity
    and tablename in ('shop_settings','shop_discounts','shop_coupons','shop_orders','shop_order_items','shop_order_events')) = 6);
select ot.check('anon/authenticated have no grants on the new tables',
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name in ('shop_settings','shop_discounts','shop_coupons','shop_orders','shop_order_items','shop_order_events')
    and grantee in ('anon', 'authenticated')) = 0);
select ot.check('pricing helpers are not callable by signed-in users',
  not has_function_privilege('authenticated', 'public.shop_price_cart(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_effective_price(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_release_order(uuid, text, text, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_expire_unpaid_orders()', 'execute'));
select ot.check('public prices only for the server key',
  has_function_privilege('service_role', 'public.shop_public_prices()', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_public_prices()', 'execute')
  and not has_function_privilege('anon', 'public.shop_public_prices()', 'execute'));
select ot.check('anon cannot execute customer or admin shop functions',
  not has_function_privilege('anon', 'public.customer_place_order(uuid, text, bigint)', 'execute')
  and not has_function_privilege('anon', 'public.admin_shop_list_orders(text, text, integer, integer)', 'execute'));

-- Fixture (as the manager).
select ot.check('fixture: category and products',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$
    insert into ids select 'cat', public.admin_shop_save_category(null, 'parts', 'قطعات', null, 0, true);
    insert into ids select 'p1', public.admin_shop_save_product(null, 'p1', null, 'کالای یک', null, null, null, 100000, 10, true, '{}', '{}');
    insert into ids select 'p2', public.admin_shop_save_product(null, 'p2', null, 'کالای دو', null, null, (select id from ids where name = 'cat'), 50000, 2, true, '{}', '{}');
    insert into ids select 'p3', public.admin_shop_save_product(null, 'p3', null, 'کالای سه', null, null, (select id from ids where name = 'cat'), 200000, 20, true, '{}', '{}');
  $q$) = '');
select ot.check('settings: shipping 30000, free from 500000, manual payment on',
  ot.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_settings(30000, 500000, 30, true, 24, 'کارت‌به‌کارت به شمارهٔ ...')$q$) = '');

-- 2. Role checks -------------------------------------------------------------------------------------------------------
select ot.check('customer cannot use admin order functions',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select * from public.admin_shop_list_orders('all', null, 10, 0)$q$) like '%not_authorized%');
select ot.check('operator cannot use admin order/discount/settings functions',
  ot.try_as('22222222-2222-2222-2222-222222222222', $q$select * from public.admin_shop_list_orders('all', null, 10, 0)$q$) like '%not_allowed%'
  and ot.try_as('22222222-2222-2222-2222-222222222222', $q$select public.admin_shop_get_settings()$q$) like '%not_allowed%'
  and ot.try_as('22222222-2222-2222-2222-222222222222', $q$select * from public.admin_shop_list_discounts()$q$) like '%not_allowed%');
select ot.check('staff cannot place orders',
  ot.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.customer_place_order('00000000-0000-0000-0000-000000000000', null, 1)$q$) like '%staff_cannot_be_customer%');
select ot.check('anon cannot place orders',
  ot.try_as(null, $q$select public.customer_place_order('00000000-0000-0000-0000-000000000000', null, 1)$q$) like '%permission denied%');

-- 3. Discounts ---------------------------------------------------------------------------------------------------------
select ot.check('percent product discount: 10% off p1',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    insert into ids select 'd_p1', public.admin_shop_save_discount(null, 'ده درصد', %L, null, 'percent', 10, null, null, true)$q$,
    (select id from ids where name = 'p1'))) = '');
select ot.check('p1 effective price is 90000', public.shop_effective_price((select id from ids where name = 'p1')) = 90000);
select ot.check('category fixed discount: 5000 off the category',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    insert into ids select 'd_cat', public.admin_shop_save_discount(null, 'دسته', null, %L, 'fixed', 5000, null, null, true)$q$,
    (select id from ids where name = 'cat'))) = '');
select ot.check('p2 effective 45000, p3 effective 195000',
  public.shop_effective_price((select id from ids where name = 'p2')) = 45000
  and public.shop_effective_price((select id from ids where name = 'p3')) = 195000);
select ot.check('the best single discount wins (no stacking): 20% on p2 beats 5000 off',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    select public.admin_shop_save_discount(null, 'بیست درصد', %L, null, 'percent', 20, null, null, true)$q$,
    (select id from ids where name = 'p2'))) = ''
);
select ot.check('p2 effective is 40000', public.shop_effective_price((select id from ids where name = 'p2')) = 40000);
select ot.check('future, expired and inactive discounts do not apply',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    select public.admin_shop_save_discount(null, 'آینده', %L, null, 'percent', 50, %L, null, true);
    select public.admin_shop_save_discount(null, 'گذشته', %L, null, 'percent', 50, null, %L, true);
    select public.admin_shop_save_discount(null, 'غیرفعال', %L, null, 'percent', 50, null, null, false);$q$,
    (select id from ids where name = 'p3'), (public.shop_today_tehran() + 30)::text,
    (select id from ids where name = 'p3'), (public.shop_today_tehran() - 1)::text,
    (select id from ids where name = 'p3'))) = '');
select ot.check('p3 is still 195000', public.shop_effective_price((select id from ids where name = 'p3')) = 195000);
select ot.check('add a discount that runs only today',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    select public.admin_shop_save_discount(null, 'امروز', %L, null, 'fixed', 6000, %L, %L, true)$q$,
    (select id from ids where name = 'p3'), public.shop_today_tehran()::text, public.shop_today_tehran()::text)) = '');
select ot.check('a discount that runs today applies (inclusive dates): 194000',
  public.shop_effective_price((select id from ids where name = 'p3')) = 194000);
select ot.check('add a fixed discount larger than the price',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    select public.admin_shop_save_discount(null, 'بزرگ', %L, null, 'fixed', 9999999, null, null, true)$q$,
    (select id from ids where name = 'p3'))) = '');
select ot.check('...it still leaves 1 toman',
  public.shop_effective_price((select id from ids where name = 'p3')) = 1);
select ot.check('remove the huge discount again',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$
    select public.admin_shop_delete_discount((select d.id from public.admin_shop_list_discounts() d where d.name = 'بزرگ'))$q$) = '');
select ot.check('...p3 is back to 194000',
  public.shop_effective_price((select id from ids where name = 'p3')) = 194000);
select ot.check('discount validation',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_discount(null, 'x1', %L, null, 'percent', 95, null, null, true)$q$, (select id from ids where name = 'p1'))) like '%invalid_value%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_discount(null, 'x2', %L, %L, 'percent', 5, null, null, true)$q$, (select id from ids where name = 'p1'), (select id from ids where name = 'cat'))) like '%invalid_target%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_discount(null, 'x3', null, null, 'percent', 5, null, null, true)$q$) like '%invalid_target%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_discount(null, 'x4', %L, null, 'percent', 5, '2030-02-01', '2030-01-01', true)$q$, (select id from ids where name = 'p1'))) like '%invalid_dates%');
select ot.check('storefront prices come from one SQL function',
  (select count(*) from public.shop_public_prices()) = 3
  and (select price_toman from public.shop_public_prices() where product_id = (select id from ids where name = 'p1')) = 90000
  and (select list_price_toman from public.shop_public_prices() where product_id = (select id from ids where name = 'p1')) = 100000);

-- 4. Coupons -----------------------------------------------------------------------------------------------------------
select ot.check('coupon: save a lower-case code',
  ot.try_as('11111111-1111-1111-1111-111111111111',
    $q$insert into ids select 'c_save', public.admin_shop_save_coupon(null, 'save10', 'percent', 10, 20000, 100000, 3, 1, null, null, true)$q$) = '');
select ot.check('...it is stored upper-cased',
  (select code from public.shop_coupons where id = (select id from ids where name = 'c_save')) = 'SAVE10');
select ot.check('coupon: duplicate and invalid codes are rejected',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_coupon(null, 'SAVE10', 'fixed', 100, null, 0, null, null, null, null, true)$q$) like '%duplicate key%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_coupon(null, 'a', 'fixed', 100, null, 0, null, null, null, null, true)$q$) like '%invalid_code%');
select ot.check('coupons: fixed, expired, future, inactive, minimum cart',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$
    insert into ids select 'c_fix', public.admin_shop_save_coupon(null, 'FIX25', 'fixed', 25000, null, 0, null, null, null, null, true);
    select public.admin_shop_save_coupon(null, 'OLD', 'fixed', 1000, null, 0, null, null, null, %L, true);
    select public.admin_shop_save_coupon(null, 'SOON', 'fixed', 1000, null, 0, null, null, %L, null, true);
    select public.admin_shop_save_coupon(null, 'OFF', 'fixed', 1000, null, 0, null, null, null, null, false);
    select public.admin_shop_save_coupon(null, 'BIGCART', 'fixed', 1000, null, 300000, null, null, null, null, true);$q$,
    (public.shop_today_tehran() - 1)::text, (public.shop_today_tehran() + 30)::text)) = '');

-- 5. Customers, addresses, cart ----------------------------------------------------------------------------------------
select ot.check('customers A and B get profiles and addresses',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_ensure_profile('مشتری الف')$q$) = ''
  and ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$select public.customer_ensure_profile('مشتری ب')$q$) = ''
  and ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    with r as (insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
               values ('علی رضایی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '3814756981') returning id)
    insert into ids select 'addrA', id from r$q$) = ''
  and ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$
    with r as (insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
               values ('بهرام کریمی', '09122222222', 'تهران', 'تهران', 'خیابان آزادی، پلاک ۱۰۰، واحد ۴', '1345678913') returning id)
    insert into ids select 'addrB', id from r$q$) = '');
select ot.check('A fills the cart: p1 x2, p2 x1',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    select public.customer_cart_set_item(%L, 2); select public.customer_cart_set_item(%L, 1);$q$,
    (select id from ids where name = 'p1'), (select id from ids where name = 'p2'))) = '');
select ot.check('cart shows the DISCOUNTED price, the list price and the line total',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ declare r record; begin
    select * into r from public.customer_cart_get() where product_id = %L;
    if r.price_toman <> 90000 or r.list_price_toman <> 100000 or r.line_total_toman <> 180000 or r.price_seen_toman <> 90000 then
      raise exception 'bad %%', row_to_json(r); end if; end $d$$q$, (select id from ids where name = 'p1'))) = '');

-- 6. Checkout preview --------------------------------------------------------------------------------------------------
select ot.check('preview: 180000 + 40000 + 30000 shipping = 250000',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare r jsonb; begin
    r := public.customer_checkout_preview(null);
    if (r->>'subtotal_toman')::bigint <> 220000 or (r->>'shipping_toman')::bigint <> 30000 or (r->>'total_toman')::bigint <> 250000
       or (r->>'problem_lines')::int <> 0 then raise exception 'bad %', r; end if; end $d$$q$) = '');
select ot.check('preview: SAVE10 is 10% capped at 20000 (lower-case input works)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare r jsonb; begin
    r := public.customer_checkout_preview(' save10 ');
    if (r->>'coupon_discount_toman')::bigint <> 20000 or (r->>'total_toman')::bigint <> 230000 or r->>'coupon_problem' is not null then
      raise exception 'bad %', r; end if; end $d$$q$) = '');
select ot.check('preview: FIX25 is 25000 off',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare r jsonb; begin
    r := public.customer_checkout_preview('FIX25');
    if (r->>'total_toman')::bigint <> 225000 then raise exception 'bad %', r; end if; end $d$$q$) = '');
select ot.check('preview: coupon problems are reported, not raised',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare r jsonb; begin
    if public.customer_checkout_preview('OLD')->>'coupon_problem' <> 'coupon_expired' then raise exception 'old'; end if;
    if public.customer_checkout_preview('SOON')->>'coupon_problem' <> 'coupon_not_started' then raise exception 'soon'; end if;
    if public.customer_checkout_preview('OFF')->>'coupon_problem' <> 'coupon_invalid' then raise exception 'off'; end if;
    if public.customer_checkout_preview('NOPE')->>'coupon_problem' <> 'coupon_invalid' then raise exception 'nope'; end if;
    if public.customer_checkout_preview('BIGCART')->>'coupon_problem' <> 'coupon_min_cart' then raise exception 'bigcart'; end if;
    if (public.customer_checkout_preview('OLD')->>'total_toman')::bigint <> 250000 then raise exception 'price changed by a bad coupon'; end if;
  end $d$$q$) = '');
select ot.check('preview: free shipping once the goods reach 500000',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ declare r jsonb; begin
    perform public.customer_cart_set_item(%L, 3);
    r := public.customer_checkout_preview(null);
    if (r->>'shipping_toman')::bigint <> 0 or (r->>'subtotal_toman')::bigint <> 802000 or (r->>'total_toman')::bigint <> 802000 then
      raise exception 'bad %%', r; end if;
    perform public.customer_cart_set_item(%L, 0);
  end $d$$q$, (select id from ids where name = 'p3'), (select id from ids where name = 'p3'))) = '');
select ot.check('fixture: edge products at 499999 and 500000, and one for rounding',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$
    insert into ids select 'edge1', public.admin_shop_save_product(null, 'edge1', null, 'مرزی یک', null, null, null, 499999, 5, true, '{}', '{}');
    insert into ids select 'edge2', public.admin_shop_save_product(null, 'edge2', null, 'مرزی دو', null, null, null, 500000, 5, true, '{}', '{}');
    insert into ids select 'rnd', public.admin_shop_save_product(null, 'rnd', null, 'گرد', null, null, null, 33333, 5, true, '{}', '{}');
  $q$) = '');
select ot.check('free shipping boundary: 499999 pays shipping, exactly 500000 is free',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$do $d$ declare r jsonb; begin
    perform public.customer_cart_set_item(%L, 1);
    r := public.customer_checkout_preview(null);
    if (r->>'shipping_toman')::bigint <> 30000 or (r->>'total_toman')::bigint <> 529999 then raise exception 'at 499999: %%', r; end if;
    perform public.customer_cart_set_item(%L, 0);
    perform public.customer_cart_set_item(%L, 1);
    r := public.customer_checkout_preview(null);
    if (r->>'shipping_toman')::bigint <> 0 or (r->>'total_toman')::bigint <> 500000 then raise exception 'at 500000: %%', r; end if;
    -- the threshold is checked AFTER the coupon: 500000 - 25000 = 475000 < 500000 pays shipping again
    r := public.customer_checkout_preview('FIX25');
    if (r->>'shipping_toman')::bigint <> 30000 or (r->>'total_toman')::bigint <> 505000 then raise exception 'coupon below threshold: %%', r; end if;
    perform public.customer_cart_set_item(%L, 0);
  end $d$$q$, (select id from ids where name = 'edge1'), (select id from ids where name = 'edge1'), (select id from ids where name = 'edge2'), (select id from ids where name = 'edge2'))) = '');
select ot.check('percent discounts round the discount DOWN: 15%% of 33333 = 4999 off -> 28334',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_discount(null, 'گرد', %L, null, 'percent', 15, null, null, true)$q$, (select id from ids where name = 'rnd'))) = '');
select ot.check('...rounded price is 28334', public.shop_effective_price((select id from ids where name = 'rnd')) = 28334);
select ot.check('coupon: a LATE coupon is valid in the preview but refused once it expires before the order',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$insert into ids select 'c_late', public.admin_shop_save_coupon(null, 'LATE', 'fixed', 1000, null, 0, null, null, null, null, true)$q$) = ''
);
select ot.check('...LATE works in the preview',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if public.customer_checkout_preview('LATE')->>'coupon_problem' is not null then raise exception 'bad'; end if; end $d$$q$) = '');
select ot.check('manager ends LATE yesterday',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_coupon(%L, 'LATE', 'fixed', 1000, null, 0, null, null, null, %L, true)$q$,
    (select id from ids where name = 'c_late'), (public.shop_today_tehran() - 1)::text)) = '');
select ot.check('...placing the order with LATE is refused',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, 'LATE', 249000)$q$, (select id from ids where name = 'addrA'))) like '%coupon_invalid%');
select ot.check('preview: an empty cart costs nothing',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$do $d$ declare r jsonb; begin
    r := public.customer_checkout_preview(null);
    if (r->>'total_toman')::bigint <> 0 or (r->>'shipping_toman')::bigint <> 0 then raise exception 'bad %', r; end if; end $d$$q$) = '');

-- 7. Placing an order --------------------------------------------------------------------------------------------------
select ot.check('a wrong expected total is refused (total_changed)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, 'SAVE10', 1)$q$,
    (select id from ids where name = 'addrA'))) like '%total_changed%');
select ot.check('an empty cart cannot be ordered',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_place_order(%L, null, 1)$q$,
    (select id from ids where name = 'addrB'))) like '%cart_empty%');
select ot.check('another customer''s address cannot be used',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, null, 250000)$q$,
    (select id from ids where name = 'addrB'))) like '%address_not_found%');
select ot.check('an unusable coupon blocks the order',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, 'OLD', 250000)$q$,
    (select id from ids where name = 'addrA'))) like '%coupon_invalid%');
select ot.check('A places an order with SAVE10 (total 230000)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    insert into ids select 'orderA1', public.customer_place_order(%L, 'save10', 230000)$q$, (select id from ids where name = 'addrA'))) = '');
select ot.check('order row: status, amounts, coupon, address snapshot, reservation',
  exists (select 1 from public.shop_orders o where o.id = (select id from ids where name = 'orderA1')
    and o.status = 'pending_payment' and o.payment_method = 'manual' and o.subtotal_toman = 220000
    and o.coupon_code = 'SAVE10' and o.coupon_discount_toman = 20000 and o.shipping_toman = 30000 and o.total_toman = 230000
    and o.recipient_name = 'علی رضایی' and o.postal_code = '3814756981' and o.customer_phone = '989121111111'
    and o.reserved_until > now() and o.user_id = 'aaaaaaaa-0000-0000-0000-00000000000a'));
select ot.check('order lines keep names and discounted prices',
  (select count(*) from public.shop_order_items where order_id = (select id from ids where name = 'orderA1')) = 2
  and exists (select 1 from public.shop_order_items i where i.order_id = (select id from ids where name = 'orderA1')
    and i.product_name = 'کالای یک' and i.unit_price_toman = 90000 and i.list_price_toman = 100000 and i.quantity = 2 and i.line_total_toman = 180000));
select ot.check('placing the same order again right away creates nothing (cart is empty)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, 'save10', 230000)$q$, (select id from ids where name = 'addrA'))) like '%cart_empty%'
  and (select count(*) from public.shop_orders where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 1);
select ot.check('stock was reserved (p1 10->8, p2 2->1) and the cart is empty',
  (select stock from public.shop_products where id = (select id from ids where name = 'p1')) = 8
  and (select stock from public.shop_products where id = (select id from ids where name = 'p2')) = 1
  and (select count(*) from public.shop_cart_items where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 0);
select ot.check('an event was recorded',
  exists (select 1 from public.shop_order_events e where e.order_id = (select id from ids where name = 'orderA1')
    and e.to_status = 'pending_payment' and e.actor = 'customer'));
select ot.check('a later price change does not touch the order',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_product(%L, 'p1', null, 'کالای یک', null, null, null, 150000, 8, true, '{}', '{}')$q$,
    (select id from ids where name = 'p1'))) = '');
select ot.check('...the old line price is unchanged',
  (select unit_price_toman from public.shop_order_items where order_id = (select id from ids where name = 'orderA1') and product_name = 'کالای یک') = 90000
  and (select total_toman from public.shop_orders where id = (select id from ids where name = 'orderA1')) = 230000);
select ot.check('restore the p1 price',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_product(%L, 'p1', null, 'کالای یک', null, null, null, 100000, 8, true, '{}', '{}')$q$,
    (select id from ids where name = 'p1'))) = '');
select ot.check('SAVE10 usage is counted once',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ begin
    if (select used_count from public.admin_shop_list_coupons() where code = 'SAVE10') <> 1 then raise exception 'bad'; end if; end $d$$q$) = '');
select ot.check('A cannot reuse SAVE10 (once per customer)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ begin
    perform public.customer_cart_set_item(%L, 2);
    if public.customer_checkout_preview('SAVE10')->>'coupon_problem' <> 'coupon_used_by_you' then raise exception 'bad'; end if;
    perform public.customer_cart_set_item(%L, 0);
  end $d$$q$, (select id from ids where name = 'p1'), (select id from ids where name = 'p1'))) = '');

-- 8. Cross-customer isolation ------------------------------------------------------------------------------------------
select ot.check('B cannot read A''s order, and sees no orders of their own yet',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$do $d$ begin
    if public.customer_get_order(%L) is not null then raise exception 'leak'; end if;
    if (select count(*) from public.customer_list_orders()) <> 0 then raise exception 'leak2'; end if;
  end $d$$q$, (select id from ids where name = 'orderA1'))) = '');
select ot.check('B cannot cancel A''s order',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_cancel_order(%L)$q$, (select id from ids where name = 'orderA1'))) like '%order_not_found%');
select ot.check('B cannot touch order tables directly',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$select count(*) from public.shop_orders$q$) like '%permission denied%'
  and ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$update public.shop_orders set total_toman = 1$q$) like '%permission denied%');
select ot.check('A sees their order with items and payment instructions, but not the staff note',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ declare r jsonb; begin
    r := public.customer_get_order(%L);
    if jsonb_array_length(r->'items') <> 2 or (r->>'payment_instructions') is null or r ? 'admin_note' or r ? 'customer_phone' then
      raise exception 'bad %%', r; end if;
    if (select count(*) from public.customer_list_orders()) <> 1 then raise exception 'list'; end if;
  end $d$$q$, (select id from ids where name = 'orderA1'))) = '');

-- 9. Stock races: the last unit goes to whoever orders first ----------------------------------------------------------
select ot.check('A and B both put the last p2 in their carts',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$, (select id from ids where name = 'p2'))) = ''
  and ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_cart_set_item(%L, 1)$q$, (select id from ids where name = 'p2'))) = '');
select ot.check('B orders first (40000 + 30000 shipping)',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$
    insert into ids select 'orderB1', public.customer_place_order(%L, null, 70000)$q$, (select id from ids where name = 'addrB'))) = '');
select ot.check('A is refused: the cart has a line that can no longer be bought',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, null, 70000)$q$, (select id from ids where name = 'addrA'))) like '%cart_has_problems%'
  and (select stock from public.shop_products where id = (select id from ids where name = 'p2')) = 0);
select ot.check('A''s cart keeps the line, marked unavailable, and the subtotal ignores it',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare r jsonb; begin
    r := public.customer_checkout_preview(null);
    if (r->>'problem_lines')::int <> 1 or (r->>'subtotal_toman')::bigint <> 0 then raise exception 'bad %', r; end if; end $d$$q$) = '');
select ot.check('A clears the unavailable line',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_cart_clear_unavailable()$q$) = '');

-- 10. Cancel and expiry ------------------------------------------------------------------------------------------------
select ot.check('A cancels their unpaid order: stock restored, coupon released',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cancel_order(%L)$q$, (select id from ids where name = 'orderA1'))) = '');
select ot.check('...p1 back to 10, p2 back to 1, status cancelled, SAVE10 unused again',
  (select stock from public.shop_products where id = (select id from ids where name = 'p1')) = 10
  and (select stock from public.shop_products where id = (select id from ids where name = 'p2')) = 1
  and (select status from public.shop_orders where id = (select id from ids where name = 'orderA1')) = 'cancelled'
  and not exists (select 1 from public.shop_orders o where o.coupon_id = (select id from ids where name = 'c_save') and o.status not in ('cancelled', 'expired')));
select ot.check('a second cancel is refused',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cancel_order(%L)$q$, (select id from ids where name = 'orderA1'))) like '%order_not_cancellable%');
select ot.check('B''s reservation runs out',
  (select count(*) from (select 1 from public.shop_orders where id = (select id from ids where name = 'orderB1')
    and status = 'pending_payment') x) = 1);
update public.shop_orders set reserved_until = now() - interval '1 minute' where id = (select id from ids where name = 'orderB1');
select ot.check('...the next read expires it and restocks p2 (1 -> 2)',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$do $d$ begin
    if (select count(*) from public.customer_list_orders() where status = 'expired') <> 1 then raise exception 'not expired'; end if; end $d$$q$) = ''
);
select ot.check('...stock and event are right',
  (select stock from public.shop_products where id = (select id from ids where name = 'p2')) = 2
  and exists (select 1 from public.shop_order_events e where e.order_id = (select id from ids where name = 'orderB1') and e.to_status = 'expired' and e.actor = 'system'));
select ot.check('an expired order cannot be cancelled again',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_cancel_order(%L)$q$, (select id from ids where name = 'orderB1'))) like '%order_not_cancellable%');

-- 11. Manual payment switch --------------------------------------------------------------------------------------------
select ot.check('with manual payment off nobody can order',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(30000, 500000, 30, false, 24, null)$q$) = ''
  and ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$, (select id from ids where name = 'p1'))) = ''
  and ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, null, 120000)$q$, (select id from ids where name = 'addrA'))) like '%payment_method_unavailable%');
select ot.check('manual payment ON but no instructions: ordering is refused',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(30000, 500000, 30, true, 24, '   ')$q$) = '');
select ot.check('...the order is refused and the preview says manual payment is unavailable',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_place_order(%L, null, 120000)$q$, (select id from ids where name = 'addrA'))) like '%payment_method_unavailable%'
  and ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if (public.customer_checkout_preview(null)->>'manual_payment_enabled')::boolean then raise exception 'still enabled'; end if; end $d$$q$) = '');
select ot.check('switch it back on',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(30000, 500000, 30, true, 24, 'کارت‌به‌کارت')$q$) = '');

-- 12. Staff order handling ---------------------------------------------------------------------------------------------
select ot.check('A orders p1 x1 (90000 + 30000 = 120000)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    insert into ids select 'orderA2', public.customer_place_order(%L, null, 120000)$q$, (select id from ids where name = 'addrA'))) = '');
select ot.check('operators cannot change an order',
  ot.try_as('22222222-2222-2222-2222-222222222222', format($q$select public.admin_shop_set_order_status(%L, 'paid', null, null)$q$, (select id from ids where name = 'orderA2'))) like '%not_allowed%');
select ot.check('invalid transitions are refused',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'processing', null, null)$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'delivered', null, null)$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%');
select ot.check('pending -> paid',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'paid', 'کارت‌به‌کارت تأیید شد', null)$q$, (select id from ids where name = 'orderA2'))) = '');
select ot.check('...paid_at is set and the reservation is released',
  (select paid_at is not null and reserved_until is null from public.shop_orders where id = (select id from ids where name = 'orderA2')));
select ot.check('paid -> shipped is refused, paid -> processing -> shipped with a tracking code works',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'shipped', null, 'TRK1')$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'processing', null, null)$q$, (select id from ids where name = 'orderA2'))) = ''
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'shipped', null, 'TRK123456')$q$, (select id from ids where name = 'orderA2'))) = '');
select ot.check('the customer sees the tracking code and the shipped status',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ declare r jsonb; begin
    r := public.customer_get_order(%L);
    if r->>'status' <> 'shipped' or r->>'tracking_code' <> 'TRK123456' or r->>'payment_instructions' is not null then raise exception 'bad %%', r; end if;
  end $d$$q$, (select id from ids where name = 'orderA2'))) = '');
select ot.check('shipped orders cannot be cancelled; delivered is final',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'cancelled', null, null)$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'delivered', null, null)$q$, (select id from ids where name = 'orderA2'))) = ''
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'cancelled', null, null)$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%');
select ot.check('the order history has every step',
  (select count(*) from public.shop_order_events where order_id = (select id from ids where name = 'orderA2')) = 5);

select ot.check('A orders p1 x2 (180000 + 30000)',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    select public.customer_cart_set_item(%L, 2);
    insert into ids select 'orderA3', public.customer_place_order(%L, null, 210000)$q$,
    (select id from ids where name = 'p1'), (select id from ids where name = 'addrA'))) = '');
select ot.check('...p1 stock is 7',
  (select stock from public.shop_products where id = (select id from ids where name = 'p1')) = 7);
select ot.check('paid then cancelled by staff',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'paid', null, null)$q$, (select id from ids where name = 'orderA3'))) = ''
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, 'cancelled', 'مشتری انصراف داد', null)$q$, (select id from ids where name = 'orderA3'))) = '');
select ot.check('...p1 stock restored (7 -> 9) and the reason is stored',
  (select stock from public.shop_products where id = (select id from ids where name = 'p1')) = 9
  and (select cancel_reason from public.shop_orders where id = (select id from ids where name = 'orderA3')) = 'مشتری انصراف داد');

-- 13. Admin reads ------------------------------------------------------------------------------------------------------
select ot.check('manager lists all 4 orders',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ begin
    if (select count(*) from public.admin_shop_list_orders('all', null, 50, 0)) <> 4 then raise exception 'all'; end if; end $d$$q$) = '');
select ot.check('status filter: 2 cancelled, 1 expired, 1 delivered, none open',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ begin
    if (select count(*) from public.admin_shop_list_orders('cancelled', null, 50, 0)) <> 2 then raise exception 'cancelled'; end if;
    if (select count(*) from public.admin_shop_list_orders('expired', null, 50, 0)) <> 1 then raise exception 'expired'; end if;
    if (select count(*) from public.admin_shop_list_orders('delivered', null, 50, 0)) <> 1 then raise exception 'delivered'; end if;
    if (select count(*) from public.admin_shop_list_orders('open', null, 50, 0)) <> 0 then raise exception 'open'; end if;
  end $d$$q$) = '');
select ot.check('search by tracking code',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ begin
    if (select count(*) from public.admin_shop_list_orders('all', 'TRK123456', 50, 0)) <> 1 then raise exception 'tracking'; end if; end $d$$q$) = '');
select ot.check('search by order number',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$do $d$ begin
    if (select count(*) from public.admin_shop_list_orders('all', %L, 50, 0)) <> 1 then raise exception 'number'; end if; end $d$$q$,
    (select order_number::text from public.shop_orders where id = (select id from ids where name = 'orderA2')))) = '');
select ot.check('invalid status filter is refused',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select * from public.admin_shop_list_orders('weird', null, 10, 0)$q$) like '%invalid_status%');
select ot.check('manager reads an order with the staff note and the events',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$do $d$ declare r jsonb; begin
    perform public.admin_shop_save_order_note(%L, 'تماس گرفته شد');
    r := public.admin_shop_get_order(%L);
    if r->>'admin_note' <> 'تماس گرفته شد' or jsonb_array_length(r->'events') <> 5 or r->>'customer_phone' is null then raise exception 'bad %%', r; end if;
  end $d$$q$, (select id from ids where name = 'orderA2'), (select id from ids where name = 'orderA2'))) = '');

-- 14. Coupons and discounts housekeeping -------------------------------------------------------------------------------
select ot.check('a coupon that was used cannot be deleted; an unused one can',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_delete_coupon(%L)$q$, (select id from ids where name = 'c_save'))) like '%coupon_used%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_delete_coupon(%L)$q$, (select id from ids where name = 'c_fix'))) = '');
select ot.check('settings validation and read-back',
  ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(-1, null, 30, true, 24, null)$q$) like '%invalid_shipping%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(1000, 0, 30, true, 24, null)$q$) like '%invalid_free_shipping%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_save_settings(1000, null, 5, true, 24, null)$q$) like '%invalid_reservation%'
  and ot.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ begin
        if (public.admin_shop_get_settings()->>'shipping_cost_toman')::bigint <> 30000 then raise exception 'bad'; end if; end $d$$q$) = '');

-- 15. Expired reservations give their stock back on every path that reads stock ---------------------------------------
select ot.check('last unit of p3 is reserved by an unpaid order of A',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_product(%L, 'p3', null, 'کالای سه', null, null, (select id from ids where name = 'cat'), 200000, 1, true, '{}', '{}')$q$, (select id from ids where name = 'p3'))) = '');
select ot.check('A orders it',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    select public.customer_cart_set_item(%L, 1);
    insert into ids select 'orderA4', public.customer_place_order(%L, null, 224000)$q$, (select id from ids where name = 'p3'), (select id from ids where name = 'addrA'))) = '');
select ot.check('B cannot add it while it is reserved',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_cart_set_item(%L, 1)$q$, (select id from ids where name = 'p3'))) like '%product_unavailable%');
update public.shop_orders set reserved_until = now() - interval '1 minute' where id = (select id from ids where name = 'orderA4');
select ot.check('after the reservation ran out, B can add it (cart_set_item releases it) without anyone opening an order page',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$select public.customer_cart_set_item(%L, 1)$q$, (select id from ids where name = 'p3'))) = '');
select ot.check('...orderA4 is expired and the unit is back',
  (select status from public.shop_orders where id = (select id from ids where name = 'orderA4')) = 'expired'
  and (select stock from public.shop_products where id = (select id from ids where name = 'p3')) = 1);
select ot.check('A takes the last unit again; B''s cart line is unavailable',
  ot.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    select public.customer_cart_set_item(%L, 1);
    insert into ids select 'orderA5', public.customer_place_order(%L, null, 224000)$q$, (select id from ids where name = 'p3'), (select id from ids where name = 'addrA'))) = ''
);
select ot.check('...B''s cart shows availability 0',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$do $d$ begin
    if (select available_quantity from public.customer_cart_get() where product_id = %L) <> 0 then raise exception 'bad'; end if; end $d$$q$, (select id from ids where name = 'p3'))) = '');
update public.shop_orders set reserved_until = now() - interval '1 minute' where id = (select id from ids where name = 'orderA5');
select ot.check('...and once A''s reservation expires, B''s cart_get shows it available again',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$do $d$ begin
    if (select available_quantity from public.customer_cart_get() where product_id = %L) <> 1 then raise exception 'bad'; end if; end $d$$q$, (select id from ids where name = 'p3'))) = '');
select ot.check('the checkout preview also releases expired reservations',
  ot.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$do $d$ begin
    if (public.customer_checkout_preview(null)->>'problem_lines')::int <> 0 then raise exception 'still blocked'; end if; end $d$$q$) = '');
select ot.check('a null target status is a clean invalid_transition',
  ot.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_set_order_status(%L, null, null, null)$q$, (select id from ids where name = 'orderA2'))) like '%invalid_transition%');

-- Summary.
select ok, count(*) from ot.results group by ok order by ok;
do $$ begin
  if exists (select 1 from ot.results where not ok) then
    raise exception 'shop orders test: % check(s) FAILED', (select count(*) from ot.results where not ok);
  end if;
  raise notice 'ALL % CHECKS PASSED', (select count(*) from ot.results);
end $$;

rollback;

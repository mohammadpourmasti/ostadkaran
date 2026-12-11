-- Security / behaviour test for 20261207140000_shop_customers_cart.sql (customer accounts, addresses, cart).
--
-- Run it on a LOCAL throwaway database or on a separate Supabase TEST project that has ALL migrations in
-- supabase/migrations applied. NEVER run it on production.
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/shop_customers_test.sql
--
-- One transaction that ends with ROLLBACK. Each check prints "PASS : ..." / "FAIL : ..."; any failure raises at the end.
-- Focus: one customer can never read or change another customer's profile, addresses or cart; customers never reach
-- staff functions; staff and customer identities never overlap; prices and availability always come from the database.
-- Requires auth.users(id, email, phone), auth.uid() and the anon/authenticated roles (local shim: local-shim.sql).

begin;

create schema if not exists ct;
create table ct.results (name text, ok boolean, detail text);
grant usage on schema ct to public;
grant insert on ct.results to public;

create function ct.check(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into ct.results values (p_name, coalesce(p_ok, false), p_detail);
  raise notice '% : %', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_name || coalesce(' [' || p_detail || ']', '');
end $$;
grant execute on function ct.check(text, boolean, text) to public;

-- Runs p_sql as the given user (null = anon) and returns the error message ('' when it succeeded).
create function ct.try_as(p_user uuid, p_sql text) returns text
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

-- People: A and B are customers (phone sign-in), M is a manager (email), X has no phone.
insert into auth.users (id, email, phone) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', null, '989121111111'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', null, '989122222222'),
  ('cccccccc-0000-0000-0000-00000000000c', null, '989123333333'),
  ('11111111-1111-1111-1111-111111111111', 'manager@test.local', null),
  ('99999999-0000-0000-0000-000000000009', 'x@test.local', null);
insert into public.staff_profiles (user_id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'مدیر تست', 'manager');

-- Catalogue fixture (as the manager).
select ct.check('fixture: categories',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$
    insert into ids select 'cat', public.admin_shop_save_category(null, 'parts', 'قطعات', null, 0, true);
    insert into ids select 'hidden_cat', public.admin_shop_save_category(null, 'hidden', 'پنهان', null, 1, false);
  $q$) = '');
select ct.check('fixture: products',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$
    insert into ids select 'live', public.admin_shop_save_product(null, 'live', null, 'کالای فعال', null, null, (select id from ids where name = 'cat'), 100000, 3, true, '{}', '{}');
    insert into ids select 'hidden', public.admin_shop_save_product(null, 'hidden', null, 'کالای پنهان', null, null, null, 100000, 5, false, '{}', '{}');
    insert into ids select 'empty', public.admin_shop_save_product(null, 'empty', null, 'کالای ناموجود', null, null, null, 100000, 0, true, '{}', '{}');
    insert into ids select 'in_hidden_cat', public.admin_shop_save_product(null, 'in-hidden-cat', null, 'در دستهٔ پنهان', null, null, (select id from ids where name = 'hidden_cat'), 100000, 5, true, '{}', '{}');
    insert into ids select 'to_archive', public.admin_shop_save_product(null, 'to-archive', null, 'بایگانی', null, null, null, 100000, 5, true, '{}', '{}');
    insert into ids select 'big', public.admin_shop_save_product(null, 'big', null, 'موجودی زیاد', null, null, null, 25000, 100, true, '{}', '{}');
  $q$) = '');
select ct.check('fixture: archive one product',
  ct.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_archive_product(%L)$q$, (select id from ids where name = 'to_archive'))) = '');

-- 1. Structure and grants.
select ct.check('RLS on customer tables',
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public'
    and tablename in ('customer_profiles', 'customer_addresses', 'shop_cart_items'))
  and (select count(*) from pg_tables where schemaname = 'public'
    and tablename in ('customer_profiles', 'customer_addresses', 'shop_cart_items')) = 3);
select ct.check('anon has no grants on customer tables',
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name in ('customer_profiles', 'customer_addresses', 'shop_cart_items') and grantee = 'anon') = 0
  and (select count(*) from information_schema.column_privileges where table_schema = 'public'
    and table_name in ('customer_profiles', 'customer_addresses', 'shop_cart_items') and grantee = 'anon') = 0);
select ct.check('authenticated cannot insert/update cart rows directly',
  not has_table_privilege('authenticated', 'public.shop_cart_items', 'insert')
  and not has_table_privilege('authenticated', 'public.shop_cart_items', 'update'));
select ct.check('authenticated cannot insert profiles directly',
  not has_table_privilege('authenticated', 'public.customer_profiles', 'insert'));
select ct.check('anon cannot execute customer functions',
  not has_function_privilege('anon', 'public.customer_cart_get()', 'execute')
  and not has_function_privilege('anon', 'public.customer_ensure_profile(text)', 'execute')
  and not has_function_privilege('anon', 'public.customer_cart_set_item(uuid, integer)', 'execute'));
select ct.check('internal helpers are not callable by users',
  not has_function_privilege('authenticated', 'public.customer_require()', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_product_buyable_stock(uuid)', 'execute'));

-- 2. Profiles and identity separation.
select ct.check('anon cannot create a profile',
  ct.try_as(null, $q$select public.customer_ensure_profile(null)$q$) like '%permission denied%');
select ct.check('customer A gets a profile',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_ensure_profile('مشتری الف')$q$) = '');
select ct.check('ensure_profile is idempotent',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_ensure_profile(null)$q$) = ''
);
select ct.check('customer B gets a profile',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$select public.customer_ensure_profile(null)$q$) = '');
select ct.check('account without a phone cannot become a customer',
  ct.try_as('99999999-0000-0000-0000-000000000009', $q$select public.customer_ensure_profile(null)$q$) like '%phone_required%');
select ct.check('staff account cannot become a customer',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$select public.customer_ensure_profile(null)$q$) like '%staff_cannot_be_customer%');
do $$ begin
  begin
    insert into public.staff_profiles (user_id, full_name, role) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'نفوذی', 'manager');
    perform ct.check('customer cannot be given a staff profile', false, 'insert succeeded');
  exception when others then
    perform ct.check('customer cannot be given a staff profile', sqlerrm like '%customer_cannot_be_staff%', sqlerrm);
  end;
end $$;
select ct.check('customer A cannot reach staff functions',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select * from public.admin_shop_list_categories()$q$) like '%not_authorized%'
  and ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select * from public.admin_repair_request_stats()$q$) like '%not_authorized%');
select ct.check('customer A cannot reach technician functions',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select * from public.tech_list_my_requests('open', 10, 0)$q$) like '%not_authorized%');
select ct.check('customer A sees only their own profile',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if (select count(*) from public.customer_profiles) <> 1 then raise exception 'bad'; end if;
    if (select user_id from public.customer_profiles) <> 'aaaaaaaa-0000-0000-0000-00000000000a' then raise exception 'bad2'; end if;
  end $d$$q$) = '');
select ct.check('customer A edits their own name',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a',
    $q$update public.customer_profiles set full_name = 'نام جدید' where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a'$q$) = '');
select ct.check('customer A tries to rename B',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a',
    $q$update public.customer_profiles set full_name = 'هک' where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$) = '');
select ct.check('B''s name is unchanged',
  (select full_name from public.customer_profiles where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b') is null);
select ct.check('customer cannot change their profile''s user_id',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a',
    $q$update public.customer_profiles set user_id = 'cccccccc-0000-0000-0000-00000000000c'$q$) like '%permission denied%');

-- 3. Addresses.
select ct.check('A adds address 1',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    with r as (insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
               values ('علی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '3814756981') returning id)
    insert into ids select 'a1', id from r;
  $q$) = '');
select ct.check('first address is default',
  (select is_default from public.customer_addresses where id = (select id from ids where name = 'a1')));
select ct.check('A adds address 2 as default',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    with r as (insert into public.customer_addresses (label, recipient_name, recipient_phone, province, city, address_line, postal_code, is_default)
               values ('محل کار', 'علی', '09121111111', 'تهران', 'تهران', 'خیابان آزادی، پلاک ۱۰۰، واحد ۴', '1345678913', true) returning id)
    insert into ids select 'a2', id from r;
  $q$) = '');
select ct.check('only address 2 is default now',
  (select array_agg(is_default order by created_at, id) from public.customer_addresses
    where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') @> array[true, false]
  and (select count(*) from public.customer_addresses where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' and is_default) = 1
  and (select is_default from public.customer_addresses where id = (select id from ids where name = 'a2')));
select ct.check('invalid postal code rejected',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('علی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '0123456789')$q$) like '%check constraint%');
select ct.check('postal code with four equal leading digits rejected',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('علی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '1111111111')$q$) like '%check constraint%');
select ct.check('invalid recipient mobile rejected',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('علی', '02133334444', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '3814756981')$q$) like '%check constraint%');
select ct.check('A cannot add an address owned by B',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    insert into public.customer_addresses (user_id, recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('bbbbbbbb-0000-0000-0000-00000000000b', 'علی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '3814756981')$q$)
    like '%address_owner_mismatch%');
select ct.check('staff (no customer profile) cannot add addresses',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$
    insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('مدیر', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، کوچه ۱۲، پلاک ۳', '3814756981')$q$) like '%row-level security%');
select ct.check('B sees none of A''s addresses',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$do $d$ begin
    if (select count(*) from public.customer_addresses) <> 0 then raise exception 'leak'; end if; end $d$$q$) = '');
select ct.check('anon sees no addresses',
  ct.try_as(null, $q$select count(*) from public.customer_addresses$q$) like '%permission denied%');
select ct.check('B tries to edit and delete A''s addresses',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$
    update public.customer_addresses set city = 'هک' where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
    delete from public.customer_addresses where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a';$q$) = '');
select ct.check('A''s addresses are untouched',
  (select count(*) from public.customer_addresses where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' and city <> 'هک') = 2);
select ct.check('A cannot move an address to B',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    update public.customer_addresses set user_id = 'bbbbbbbb-0000-0000-0000-00000000000b' where id = %L$q$,
    (select id from ids where name = 'a1'))) <> '');
select ct.check('the default cannot be switched off directly',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    update public.customer_addresses set is_default = false where id = %L$q$, (select id from ids where name = 'a2'))) = '');
select ct.check('...it stays the default',
  (select is_default from public.customer_addresses where id = (select id from ids where name = 'a2')));
select ct.check('deleting the default promotes the other address',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    delete from public.customer_addresses where id = %L$q$, (select id from ids where name = 'a2'))) = '');
select ct.check('...address 1 is default again',
  (select is_default from public.customer_addresses where id = (select id from ids where name = 'a1')));
select ct.check('at most 10 addresses',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ declare i integer; begin
    for i in 1..9 loop
      insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
      values ('علی', '09121111111', 'مرکزی', 'اراک', 'خیابان شریعتی، پلاک ' || i || '، واحد یک', '3814756981');
    end loop; end $d$$q$) = ''
  and ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$
    insert into public.customer_addresses (recipient_name, recipient_phone, province, city, address_line, postal_code)
    values ('علی', '09121111111', 'مرکزی', 'اراک', 'یازدهمین نشانی، پلاک ۱۱', '3814756981')$q$) like '%too_many_addresses%');

-- 4. Cart: availability and prices come from the database.
select ct.check('anon cannot use the cart',
  ct.try_as(null, $q$select * from public.customer_cart_get()$q$) like '%permission denied%');
select ct.check('staff cannot use the customer cart',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$select * from public.customer_cart_get()$q$) like '%staff_cannot_be_customer%');
select ct.check('signed-in user without a customer profile cannot use the cart',
  ct.try_as('cccccccc-0000-0000-0000-00000000000c', $q$select * from public.customer_cart_get()$q$) like '%customer_profile_missing%');
select ct.check('quantity above stock is capped at stock',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    do $d$ begin if public.customer_cart_set_item(%L, 5) <> 3 then raise exception 'not capped'; end if; end $d$$q$,
    (select id from ids where name = 'live'))) = '');
select ct.check('quantity above 20 is capped at 20',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    do $d$ begin if public.customer_cart_set_item(%L, 999) <> 20 then raise exception 'not capped'; end if; end $d$$q$,
    (select id from ids where name = 'big'))) = '');
select ct.check('hidden product refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$,
    (select id from ids where name = 'hidden'))) like '%product_unavailable%');
select ct.check('out-of-stock product refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$,
    (select id from ids where name = 'empty'))) like '%product_unavailable%');
select ct.check('product in a hidden category refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$,
    (select id from ids where name = 'in_hidden_cat'))) like '%product_unavailable%');
select ct.check('archived product refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, 1)$q$,
    (select id from ids where name = 'to_archive'))) like '%product_unavailable%');
select ct.check('unknown product refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a',
    $q$select public.customer_cart_set_item('00000000-0000-0000-0000-000000000000', 1)$q$) like '%product_not_found%');
select ct.check('negative quantity refused',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_cart_set_item(%L, -1)$q$,
    (select id from ids where name = 'live'))) like '%invalid_quantity%');
select ct.check('A cannot write cart rows directly (price tampering)',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    update public.shop_cart_items set price_seen_toman = 1 where product_id = %L$q$, (select id from ids where name = 'live'))) like '%permission denied%'
  and ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$
    insert into public.shop_cart_items (user_id, product_id, quantity, price_seen_toman) values ('aaaaaaaa-0000-0000-0000-00000000000a', %L, 1, 1)$q$,
    (select id from ids where name = 'hidden'))) like '%permission denied%');
select ct.check('manager raises the price',
  ct.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_product(%L, 'live', null, 'کالای فعال', null, null, %L, 120000, 3, true, '{}', '{}')$q$,
    (select id from ids where name = 'live'), (select id from ids where name = 'cat'))) = '');
select ct.check('cart shows the CURRENT price and the price seen',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ declare r record; begin
    select * into r from public.customer_cart_get() where product_id = %L;
    if r.price_toman <> 120000 or r.price_seen_toman <> 100000 or r.line_total_toman <> 360000 or r.available_quantity <> 3 then
      raise exception 'bad line %%', row_to_json(r); end if; end $d$$q$, (select id from ids where name = 'live'))) = '');
select ct.check('B''s cart is empty (no cross-customer read)',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$do $d$ begin
    if (select count(*) from public.customer_cart_get()) <> 0 then raise exception 'leak'; end if;
    if (select count(*) from public.shop_cart_items) <> 0 then raise exception 'leak2'; end if; end $d$$q$) = '');
select ct.check('B cannot delete A''s cart rows',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$delete from public.shop_cart_items$q$) = ''
  and (select count(*) from public.shop_cart_items where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 2);
select ct.check('merge: valid lines merged, junk and unavailable skipped',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', format($q$do $d$ begin
    if public.customer_cart_merge(%L::jsonb) <> 1 then raise exception 'bad merge'; end if; end $d$$q$,
    json_build_array(
      json_build_object('product_id', (select id from ids where name = 'live'), 'quantity', 2),
      json_build_object('product_id', (select id from ids where name = 'hidden'), 'quantity', 1),
      json_build_object('product_id', 'not-a-uuid', 'quantity', 1),
      json_build_object('product_id', (select id from ids where name = 'empty'), 'quantity', 'x'))::text)) = '');
select ct.check('merge result belongs to B only',
  (select count(*) from public.shop_cart_items where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b') = 1
  and (select count(*) from public.shop_cart_items where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 2);
select ct.check('merge rejects a non-array payload',
  ct.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$select public.customer_cart_merge('{"a":1}'::jsonb)$q$) like '%invalid_cart%');
select ct.check('manager hides a product in A''s cart',
  ct.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_save_product(%L, 'big', null, 'موجودی زیاد', null, null, null, 25000, 100, false, '{}', '{}')$q$,
    (select id from ids where name = 'big'))) = '');
select ct.check('cart marks it unavailable',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ begin
    if (select available_quantity from public.customer_cart_get() where product_id = %L) <> 0 then raise exception 'bad'; end if; end $d$$q$,
    (select id from ids where name = 'big'))) = '');
select ct.check('clear_unavailable removes it',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if public.customer_cart_clear_unavailable() <> 1 then raise exception 'bad'; end if;
    if (select count(*) from public.customer_cart_get()) <> 1 then raise exception 'bad2'; end if; end $d$$q$) = '');
select ct.check('quantity 0 removes a line',
  ct.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$do $d$ begin
    perform public.customer_cart_set_item(%L, 0);
    if (select count(*) from public.customer_cart_get()) <> 0 then raise exception 'bad'; end if; end $d$$q$,
    (select id from ids where name = 'live'))) = '');
select ct.check('cart holds at most 20 lines',
  ct.try_as('11111111-1111-1111-1111-111111111111', $q$do $d$ declare i integer; begin
    for i in 1..21 loop
      insert into ids select 'p' || i, public.admin_shop_save_product(null, 'cart-p' || i, null, 'کالا ' || i, null, null, null, 1000, 5, true, '{}', '{}');
    end loop; end $d$$q$) = ''
  and ct.try_as('cccccccc-0000-0000-0000-00000000000c', $q$select public.customer_ensure_profile(null)$q$) = ''
  and ct.try_as('cccccccc-0000-0000-0000-00000000000c', $q$do $d$ declare i integer; begin
    for i in 1..20 loop perform public.customer_cart_set_item((select id from ids where name = 'p' || i), 1); end loop; end $d$$q$) = ''
  and ct.try_as('cccccccc-0000-0000-0000-00000000000c',
    $q$select public.customer_cart_set_item((select id from ids where name = 'p21'), 1)$q$) like '%cart_full%');

-- Summary.
select ok, count(*) from ct.results group by ok order by ok;
do $$ begin
  if exists (select 1 from ct.results where not ok) then
    raise exception 'shop customers test: % check(s) FAILED', (select count(*) from ct.results where not ok);
  end if;
  raise notice 'ALL % CHECKS PASSED', (select count(*) from ct.results);
end $$;

rollback;

-- Security / behaviour test for 20261216120000_shop_reviews.sql (customer product reviews).
--
-- Run it on a LOCAL throwaway database or on a separate Supabase TEST project that has ALL migrations in
-- supabase/migrations applied. NEVER run it on production.
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/shop_reviews_test.sql
--
-- One transaction that ends with ROLLBACK. Each check prints "PASS : ..." / "FAIL : ...". Any failure raises at the end.
-- Requires the roles anon / authenticated, auth.users(id, email, phone) and auth.uid() (supabase/tests/local-shim.sql).

begin;

create schema if not exists rt;
create table rt.results (name text, ok boolean, detail text);
grant usage on schema rt to public;
grant insert on rt.results to public;

create function rt.check(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into rt.results values (p_name, coalesce(p_ok, false), p_detail);
  raise notice '% : %', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_name || coalesce(' [' || p_detail || ']', '');
end $$;
grant execute on function rt.check(text, boolean, text) to public;

-- Runs p_sql as the given user (null = anon) and returns the error message ('' when it succeeded).
create function rt.try_as(p_user uuid, p_sql text) returns text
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

-- People: M manager, O operator (staff); A bought and received the product, B bought but is not delivered yet, C never bought.
insert into auth.users (id, email, phone) values
  ('11111111-1111-1111-1111-111111111111', 'manager@test.local', null),
  ('22222222-2222-2222-2222-222222222222', 'operator@test.local', null),
  ('aaaaaaaa-0000-0000-0000-00000000000a', null, '989121111111'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', null, '989122222222'),
  ('cccccccc-0000-0000-0000-00000000000c', null, '989123333333');
insert into public.staff_profiles (user_id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'مدیر تست', 'manager'),
  ('22222222-2222-2222-2222-222222222222', 'اپراتور تست', 'operator');
insert into public.customer_profiles (user_id, full_name) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'علی رضایی'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'بهار احمدی'),
  ('cccccccc-0000-0000-0000-00000000000c', 'سارا کریمی');

insert into public.shop_products (id, slug, name, price_toman, stock) values
  ('99999999-0000-0000-0000-000000000001', 'review-product', 'محصول آزمایشی', 100000, 5),
  ('99999999-0000-0000-0000-000000000002', 'other-product', 'محصول دیگر', 200000, 5);

-- Orders written directly (the ordering functions are covered by shop_orders_test.sql).
insert into public.shop_orders (id, user_id, status, payment_method, subtotal_toman, shipping_toman, total_toman,
                                recipient_name, recipient_phone, province, city, address_line, postal_code) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'delivered', 'manual', 100000, 0, 100000,
   'علی', '09121111111', 'مرکزی', 'اراک', 'خیابان تست', '3813815415'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-00000000000b', 'shipped', 'manual', 100000, 0, 100000,
   'بهار', '09122222222', 'مرکزی', 'اراک', 'خیابان تست', '3813815415');
insert into public.shop_order_items (order_id, product_id, product_name, list_price_toman, unit_price_toman, quantity, line_total_toman) values
  ('a0000000-0000-0000-0000-00000000000a', '99999999-0000-0000-0000-000000000001', 'محصول آزمایشی', 100000, 100000, 1, 100000),
  ('b0000000-0000-0000-0000-00000000000b', '99999999-0000-0000-0000-000000000001', 'محصول آزمایشی', 100000, 100000, 1, 100000);

-- 1. Structure and grants ----------------------------------------------------------------------------------------------
select rt.check('RLS on shop_reviews and no grants for anon/authenticated',
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'shop_reviews')
  and (select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name = 'shop_reviews'
        and grantee in ('anon', 'authenticated')) = 0);
select rt.check('public reviews only for the server key',
  has_function_privilege('service_role', 'public.shop_public_reviews(uuid, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.shop_public_reviews(uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.shop_public_reviews(uuid, integer)', 'execute'));
select rt.check('anon cannot call the customer or admin review functions',
  not has_function_privilege('anon', 'public.customer_submit_review(uuid, integer, text)', 'execute')
  and not has_function_privilege('anon', 'public.customer_review_state(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_shop_list_reviews(text, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_shop_moderate_review(uuid, text)', 'execute'));

-- 2. Who may review ---------------------------------------------------------------------------------------------------
select rt.check('a customer who never bought it cannot review',
  rt.try_as('cccccccc-0000-0000-0000-00000000000c', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, 'کیفیت بسیار خوب بود')$q$) like '%not_purchased%');
select rt.check('a customer whose order is not delivered yet cannot review',
  rt.try_as('bbbbbbbb-0000-0000-0000-00000000000b', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, 'کیفیت بسیار خوب بود')$q$) like '%not_purchased%');
select rt.check('delivered buyer state is ok; others are not_purchased',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if public.customer_review_state('99999999-0000-0000-0000-000000000001')->>'state' <> 'ok' then raise exception 'bad'; end if; end $d$$q$) = ''
  and rt.try_as('cccccccc-0000-0000-0000-00000000000c', $q$do $d$ begin
    if public.customer_review_state('99999999-0000-0000-0000-000000000001')->>'state' <> 'not_purchased' then raise exception 'bad'; end if; end $d$$q$) = '');
select rt.check('a delivered order of ANOTHER product does not allow reviewing this one',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000002', 5, 'کیفیت بسیار خوب بود')$q$) like '%not_purchased%');
select rt.check('staff cannot review and anonymous cannot review',
  rt.try_as('11111111-1111-1111-1111-111111111111', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, 'کیفیت بسیار خوب بود')$q$) like '%staff_cannot_be_customer%'
  and rt.try_as(null, $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, 'کیفیت بسیار خوب بود')$q$) <> '');

-- 3. Input rules -------------------------------------------------------------------------------------------------------
select rt.check('rating must be 1-5 and the comment 10-1000 characters',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 6, 'کیفیت بسیار خوب بود')$q$) like '%invalid_rating%'
  and rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 0, 'کیفیت بسیار خوب بود')$q$) like '%invalid_rating%'
  and rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, 'کوتاه')$q$) like '%invalid_body%'
  and rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 5, %L)$q$, repeat('ب', 1001))) like '%invalid_body%'
  and (select count(*) from public.shop_reviews) = 0);

-- 4. Submit, one per product, moderation -------------------------------------------------------------------------------
select rt.check('the delivered buyer can send a review',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 4, 'کیفیت بسیار خوب بود')$q$) = '');
select rt.check('...and it starts as pending',
  (select status from public.shop_reviews where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 'pending');
select rt.check('a second review of the same product is refused and the state says already_reviewed',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select public.customer_submit_review('99999999-0000-0000-0000-000000000001', 1, 'تلاش دوباره برای نظر دوم')$q$) like '%already_reviewed%'
  and (select count(*) from public.shop_reviews) = 1
  and rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$do $d$ begin
    if public.customer_review_state('99999999-0000-0000-0000-000000000001')->>'state' <> 'already_reviewed' then raise exception 'bad'; end if; end $d$$q$) = '');
select rt.check('a pending review is not public',
  (public.shop_public_reviews('99999999-0000-0000-0000-000000000001')->>'count')::int = 0);
select rt.check('an operator and a customer cannot moderate',
  rt.try_as('22222222-2222-2222-2222-222222222222', format($q$select public.admin_shop_moderate_review(%L, 'approved')$q$, (select id from public.shop_reviews))) like '%not_allowed%'
  and rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', format($q$select public.admin_shop_moderate_review(%L, 'approved')$q$, (select id from public.shop_reviews))) <> ''
  and (select status from public.shop_reviews) = 'pending');
select rt.check('a manager can approve',
  rt.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_moderate_review(%L, 'approved')$q$, (select id from public.shop_reviews))) = '');
select rt.check('...and the review is then approved',
  (select status from public.shop_reviews) = 'approved');
select rt.check('an approved review is public with the first name only, and the average is right',
  (public.shop_public_reviews('99999999-0000-0000-0000-000000000001')->>'count')::int = 1
  and (public.shop_public_reviews('99999999-0000-0000-0000-000000000001')->>'average')::numeric = 4.0
  and public.shop_public_reviews('99999999-0000-0000-0000-000000000001')->'items'->0->>'author' = 'علی'
  and public.shop_public_reviews('99999999-0000-0000-0000-000000000001')::text not like '%989121111111%'
  and public.shop_public_reviews('99999999-0000-0000-0000-000000000001')::text not like '%رضایی%'
  and public.shop_public_reviews('99999999-0000-0000-0000-000000000001')::text not like '%user_id%');
select rt.check('a manager can reject it',
  rt.try_as('11111111-1111-1111-1111-111111111111', format($q$select public.admin_shop_moderate_review(%L, 'rejected')$q$, (select id from public.shop_reviews))) = '');
select rt.check('...and rejecting hides it again',
  (public.shop_public_reviews('99999999-0000-0000-0000-000000000001')->>'count')::int = 0);
select rt.check('the admin list works for a manager only and refuses an unknown status',
  rt.try_as('11111111-1111-1111-1111-111111111111', $q$select * from public.admin_shop_list_reviews('all')$q$) = ''
  and rt.try_as('22222222-2222-2222-2222-222222222222', $q$select * from public.admin_shop_list_reviews('all')$q$) like '%not_allowed%'
  and rt.try_as('11111111-1111-1111-1111-111111111111', $q$select * from public.admin_shop_list_reviews('bogus')$q$) like '%invalid_status%'
  and rt.try_as('11111111-1111-1111-1111-111111111111', $q$select public.admin_shop_moderate_review(gen_random_uuid(), 'approved')$q$) like '%review_not_found%');
select rt.check('a signed-in customer cannot read the table directly',
  rt.try_as('aaaaaaaa-0000-0000-0000-00000000000a', $q$select * from public.shop_reviews$q$) like '%permission denied%');

-- Summary.
select ok, count(*) from rt.results group by ok order by ok;
do $$ begin
  if exists (select 1 from rt.results where not ok) then
    raise exception 'shop reviews test: % check(s) FAILED', (select count(*) from rt.results where not ok);
  end if;
  raise notice 'ALL % CHECKS PASSED', (select count(*) from rt.results);
end $$;

rollback;

-- Security / behaviour test for 20261207120000_shop_catalog.sql and 20261207130000_shop_archive_and_limits.sql
--
-- Run it on a LOCAL throwaway database or on a separate Supabase TEST project that has ALL migrations in
-- supabase/migrations applied. NEVER run it on production.
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/shop_catalog_test.sql
--
-- One transaction that ends with ROLLBACK: the fake users, categories, products and photos never survive. Each check
-- prints "PASS : ..." or "FAIL : ...", and the script raises an error at the end if any check failed.
-- Must be run by a role that can insert into auth.users and SET ROLE (postgres / the SQL editor).
-- Requires the roles anon / authenticated, auth.uid() and storage.buckets: present on Supabase; on a plain local
-- Postgres supabase/tests/local-shim.sql creates them (bash supabase/tests/run-local.sh runs everything).

begin;

create schema if not exists st;
create table st.results (name text, ok boolean, detail text);
grant usage on schema st to public;
grant insert on st.results to public;

create function st.check(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into st.results values (p_name, coalesce(p_ok, false), p_detail);
  raise notice '% : %', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_name || coalesce(' [' || p_detail || ']', '');
end $$;
grant execute on function st.check(text, boolean, text) to public;

-- Runs p_sql as the given user and returns the error message ('' when it succeeded).
create function st.try_as(p_user uuid, p_sql text) returns text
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

-- Fake users.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'manager@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'operator@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'customer@test.local');
insert into public.staff_profiles (user_id, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'مدیر تست', 'manager'),
  ('22222222-2222-2222-2222-222222222222', 'اپراتور تست', 'operator');

create temp table ids (name text primary key, id uuid);
grant all on ids to public;

-- 1. Structure and grants.
select st.check('RLS on the three catalogue tables',
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public'
    and tablename in ('shop_categories', 'shop_products', 'shop_product_images'))
  and (select count(*) from pg_tables where schemaname = 'public'
    and tablename in ('shop_categories', 'shop_products', 'shop_product_images')) = 3);
select st.check('no catalogue table grants to anon/authenticated',
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('shop_categories', 'shop_products', 'shop_product_images')
      and grantee in ('anon', 'authenticated')) = 0);
select st.check('anon cannot execute admin_shop functions',
  not has_function_privilege('anon', 'public.admin_shop_list_categories()', 'execute')
  and not has_function_privilege('anon', 'public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[])', 'execute'));
select st.check('bucket product-images is public, 2MB, webp/jpeg',
  exists (select 1 from storage.buckets where id = 'product-images' and public and file_size_limit = 2097152
          and allowed_mime_types @> array['image/webp', 'image/jpeg'] and cardinality(allowed_mime_types) = 2));

-- 2. Direct table access is closed.
select st.check('customer cannot read shop_products directly',
  st.try_as('33333333-3333-3333-3333-333333333333', 'select count(*) from public.shop_products') like '%permission denied%');
select st.check('anon cannot read shop_products directly',
  st.try_as(null, 'select count(*) from public.shop_products') like '%permission denied%');

-- 3. Role checks inside the functions.
select st.check('customer (no staff profile) cannot list categories',
  st.try_as('33333333-3333-3333-3333-333333333333', 'select * from public.admin_shop_list_categories()') like '%not_authorized%');
select st.check('operator can list categories',
  st.try_as('22222222-2222-2222-2222-222222222222', 'select * from public.admin_shop_list_categories()') = '');
select st.check('operator cannot create a category',
  st.try_as('22222222-2222-2222-2222-222222222222',
    $q$select public.admin_shop_save_category(null, 'parts', 'قطعات', null, 0, true)$q$) like '%not_allowed%');

-- 4. Manager happy path.
select st.check('manager creates a category',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$insert into ids select 'cat', public.admin_shop_save_category(null, 'washing-parts', 'قطعات لباسشویی', 'توضیح', 1, true)$q$) = '');
select st.check('duplicate category slug is rejected (23505)',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_category(null, 'washing-parts', 'دیگر', null, 2, true)$q$) like '%duplicate key%');
select st.check('invalid slug is rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_category(null, 'Bad Slug', 'نام', null, 0, true)$q$) like '%invalid_slug%');

select st.check('manager creates a product',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$insert into ids select 'prod', public.admin_shop_save_product(null, 'door-gasket', 'LG-DG-8', 'لاستیک درب', 'کوتاه', 'بلند',
       (select id from ids where name = 'cat'), 450000, 3, false, array['washing-machine'], array['ال‌جی'])$q$) = '');
select st.check('new product saved hidden with values',
  exists (select 1 from public.shop_products where slug = 'door-gasket' and not is_active and price_toman = 450000 and stock = 3
          and created_by = '11111111-1111-1111-1111-111111111111'));
select st.check('zero price rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'p2', null, 'نام', null, null, null, 0, 0, false, '{}', '{}')$q$) like '%invalid_price%');
select st.check('negative stock rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'p2', null, 'نام', null, null, null, 10, -1, false, '{}', '{}')$q$) like '%invalid_stock%');
select st.check('bad appliance id rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'p2', null, 'نام', null, null, null, 10, 1, false, array['Bad Id'], '{}')$q$) like '%invalid_appliances%');
select st.check('duplicate SKU rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'p3', 'LG-DG-8', 'نام', null, null, null, 10, 1, false, '{}', '{}')$q$) like '%duplicate key%sku%');
select st.check('operator cannot edit a product',
  st.try_as('22222222-2222-2222-2222-222222222222',
    $q$select public.admin_shop_save_product((select id from ids where name = 'prod'), 'door-gasket', null, 'هک', null, null, null, 1, 1, true, '{}', '{}')$q$) like '%not_allowed%');

-- 5. Photos.
select st.check('photo path for ANOTHER product is rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_add_image((select id from ids where name = 'prod'),
       'products/00000000-0000-0000-0000-000000000000/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.webp', null, 800, 800)$q$) like '%invalid_path%');
select st.check('photo with traversal path is rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_add_image(%L, %L, null, 800, 800)$q$,
      (select id from ids where name = 'prod'), 'products/' || (select id from ids where name = 'prod') || '/../x.webp')) like '%invalid_path%');

do $$
declare i integer;
begin
  for i in 1..8 loop
    perform st.check('add photo ' || i,
      st.try_as('11111111-1111-1111-1111-111111111111',
        format($q$insert into ids select %L, public.admin_shop_add_image(%L, %L, %L, 1200, 900)$q$,
          'img' || i, (select id from ids where name = 'prod'),
          'products/' || (select id from ids where name = 'prod') || '/' || gen_random_uuid() || case when i = 8 then '.jpg' else '.webp' end,
          'عکس ' || i)) = '');
  end loop;
end $$;
select st.check('9th photo rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_add_image(%L, %L, null, 800, 800)$q$,
      (select id from ids where name = 'prod'), 'products/' || (select id from ids where name = 'prod') || '/' || gen_random_uuid() || '.webp')) like '%too_many_images%');
select st.check('photos numbered 0..7',
  (select array_agg(sort_order order by sort_order) from public.shop_product_images
    where product_id = (select id from ids where name = 'prod')) = array[0,1,2,3,4,5,6,7]);

select st.check('reorder with a missing id rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_reorder_images(%L, %L::uuid[])$q$,
      (select id from ids where name = 'prod'),
      (select array_agg(id) from ids where name in ('img1', 'img2'))::text)) like '%invalid_order%');
select st.check('reorder with a duplicate id rejected',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_reorder_images(%L, %L::uuid[])$q$,
      (select id from ids where name = 'prod'),
      (select array_agg(id) from (select id from ids where name like 'img%' and name <> 'img8' union all select id from ids where name = 'img1') x)::text)) like '%invalid_order%');
select st.check('full reverse reorder works',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_reorder_images(%L, %L::uuid[])$q$,
      (select id from ids where name = 'prod'),
      (select array_agg(id order by name desc) from ids where name like 'img%')::text)) = '');
select st.check('img8 is now the cover (sort_order 0)',
  (select sort_order from public.shop_product_images where id = (select id from ids where name = 'img8')) = 0);

-- Action and verification are separate statements: inside one expression Postgres may evaluate the verifying
-- sub-select (an init plan) BEFORE the action runs.
select st.check('update alt',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_update_image(%L, 'نمای جلو')$q$, (select id from ids where name = 'img1'))) = '');
select st.check('alt saved',
  (select alt from public.shop_product_images where id = (select id from ids where name = 'img1')) = 'نمای جلو');
select st.check('delete photo returns its path',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$do $d$ begin if public.admin_shop_delete_image(%L) not like 'products/%%' then raise exception 'bad'; end if; end $d$$q$,
      (select id from ids where name = 'img2'))) = '');

-- 6. Category deletion guard and product deletion.
select st.check('non-empty category cannot be deleted',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_delete_category(%L)$q$, (select id from ids where name = 'cat'))) like '%category_not_empty%');
select st.check('get_product returns 7 images',
  st.try_as('22222222-2222-2222-2222-222222222222',
    format($q$do $d$ begin if jsonb_array_length(public.admin_shop_get_product(%L)->'images') <> 7 then raise exception 'bad'; end if; end $d$$q$,
      (select id from ids where name = 'prod'))) = '');
select st.check('list_products finds by SKU and reports total',
  st.try_as('22222222-2222-2222-2222-222222222222',
    $q$do $d$ begin if (select total_count from public.admin_shop_list_products('lg-dg', null, 'all', 10, 0) limit 1) <> 1 then raise exception 'bad'; end if; end $d$$q$) = '');
-- 7. Archive instead of delete (20261207130000).
select st.check('signed-in users can no longer execute the permanent delete',
  not has_function_privilege('authenticated', 'public.admin_shop_delete_product(uuid)', 'execute'));
select st.check('manager cannot call the permanent delete',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_delete_product(%L)$q$, (select id from ids where name = 'prod'))) like '%permission denied%');
select st.check('operator cannot archive',
  st.try_as('22222222-2222-2222-2222-222222222222',
    format($q$select public.admin_shop_archive_product(%L)$q$, (select id from ids where name = 'prod'))) like '%not_allowed%');
select st.check('make product visible, then archive it',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_save_product(%L, 'door-gasket', 'LG-DG-8', 'لاستیک درب', null, null,
       (select id from ids where name = 'cat'), 450000, 3, true, '{}', '{}')$q$, (select id from ids where name = 'prod'))) = ''
  );
select st.check('archive',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_archive_product(%L)$q$, (select id from ids where name = 'prod'))) = '');
select st.check('archived product is hidden and keeps its photos',
  exists (select 1 from public.shop_products where id = (select id from ids where name = 'prod') and archived_at is not null and not is_active)
  and (select count(*) from public.shop_product_images where product_id = (select id from ids where name = 'prod')) = 7);
select st.check('archived product cannot be made visible',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_save_product(%L, 'door-gasket', null, 'لاستیک درب', null, null, null, 450000, 3, true, '{}', '{}')$q$,
      (select id from ids where name = 'prod'))) like '%product_archived%');
select st.check('list v2: archived filter finds it, all hides it',
  st.try_as('22222222-2222-2222-2222-222222222222',
    $q$do $d$ begin
         if (select count(*) from public.admin_shop_list_products_v2(null, null, 'archived', 10, 0)) <> 1 then raise exception 'bad1'; end if;
         if (select count(*) from public.admin_shop_list_products_v2(null, null, 'all', 10, 0)) <> 0 then raise exception 'bad2'; end if;
       end $d$$q$) = '');
select st.check('category with an archived product still cannot be deleted',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_delete_category(%L)$q$, (select id from ids where name = 'cat'))) like '%category_not_empty%');
select st.check('restore',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_restore_product(%L)$q$, (select id from ids where name = 'prod'))) = '');
select st.check('restored product comes back hidden',
  exists (select 1 from public.shop_products where id = (select id from ids where name = 'prod') and archived_at is null and not is_active));

-- 8. Limit of 50 live products.
do $$
declare i integer;
begin
  for i in 2..50 loop
    perform st.try_as('11111111-1111-1111-1111-111111111111',
      format($q$select public.admin_shop_save_product(null, %L, null, %L, null, null, null, 1000, 1, false, '{}', '{}')$q$,
        'bulk-' || i, 'کالا ' || i));
  end loop;
end $$;
select st.check('50 live products exist', (select count(*) from public.shop_products where archived_at is null) = 50);
select st.check('51st product is refused',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'one-too-many', null, 'اضافه', null, null, null, 1000, 1, false, '{}', '{}')$q$) like '%product_limit%');
select st.check('archive one frees a slot',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_archive_product(%L)$q$, (select id from public.shop_products where slug = 'bulk-2'))) = '');
select st.check('the freed slot can be used',
  st.try_as('11111111-1111-1111-1111-111111111111',
    $q$select public.admin_shop_save_product(null, 'fills-slot', null, 'پرکننده', null, null, null, 1000, 1, false, '{}', '{}')$q$) = ''
  );
select st.check('restore refused at the limit',
  st.try_as('11111111-1111-1111-1111-111111111111',
    format($q$select public.admin_shop_restore_product(%L)$q$, (select id from public.shop_products where slug = 'bulk-2'))) like '%product_limit%');

-- Summary.
select ok, count(*) from st.results group by ok order by ok;
do $$ begin
  if exists (select 1 from st.results where not ok) then
    raise exception 'shop catalog test: % check(s) FAILED', (select count(*) from st.results where not ok);
  end if;
  raise notice 'ALL % CHECKS PASSED', (select count(*) from st.results);
end $$;

rollback;

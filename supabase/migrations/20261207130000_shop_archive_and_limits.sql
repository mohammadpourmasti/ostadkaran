-- DRAFT FOR REVIEW - NOT APPLIED. Transactional; safe to re-run. Additive on top of 20261207120000_shop_catalog.
--
-- PURPOSE (shop phase 1 hardening, before customers and orders exist)
--   * Products are ARCHIVED instead of permanently deleted, so later order lines can keep pointing at them:
--       - new column shop_products.archived_at (null = live);
--       - admin_shop_archive_product(id) / admin_shop_restore_product(id) (manager);
--       - admin_shop_delete_product is no longer executable by anyone through the API (it stays in the database,
--         unused; a permanent delete now needs a deliberate grant by the owner).
--   * The initial shop is limited to 50 non-archived products (create and restore refuse the 51st).
--   * An archived product cannot be made visible until it is restored; restoring leaves it hidden.
--   * admin_shop_list_products_v2 returns archived_at and has an 'archived' filter ('all' hides archived ones).
--   * admin_shop_get_product also returns archived_at.
--
-- PREREQUISITES
--   * 20261207120000_shop_catalog applied.
--
-- PERMISSIONS
--   * New functions: SECURITY DEFINER, empty search_path, EXECUTE for 'authenticated' only (role checks inside).
--   * admin_shop_delete_product: EXECUTE revoked from authenticated.
--
-- HOW TO TEST
--   supabase/tests/shop_catalog_test.sql (run after all migrations; covers archive, restore and the 50 limit).
--
-- ROLLBACK (manual)
--   grant execute on function public.admin_shop_delete_product(uuid) to authenticated;
--   drop function public.admin_shop_list_products_v2(text, uuid, text, integer, integer);
--   drop function public.admin_shop_restore_product(uuid);
--   drop function public.admin_shop_archive_product(uuid);
--   alter table public.shop_products drop column archived_at;
--   then re-run 20261207120000_shop_catalog.sql to restore the original admin_shop_save_product / get_product.

begin;

do $$
begin
  if to_regclass('public.shop_products') is null
     or to_regprocedure('public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[])') is null then
    raise exception 'Apply 20261207120000_shop_catalog first. Aborting without changes.';
  end if;
end
$$;

-- 1. Archive marker.
alter table public.shop_products add column if not exists archived_at timestamptz;
create index if not exists shop_products_live_idx on public.shop_products (archived_at) where archived_at is null;

-- Shared limit for the initial shop.
create or replace function public.shop_live_product_limit()
returns integer
language sql
immutable
set search_path to ''
as $function$ select 50 $function$;

-- 2. Save: limit on create, archived products stay hidden.
create or replace function public.admin_shop_save_product(
  p_id uuid,
  p_slug text,
  p_sku text,
  p_name text,
  p_short_description text,
  p_description text,
  p_category_id uuid,
  p_price_toman bigint,
  p_stock integer,
  p_is_active boolean,
  p_appliances text[],
  p_brands text[]
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_slug text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_slug, '')));
  v_sku text := nullif(pg_catalog.btrim(coalesce(p_sku, '')), '');
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_short text := nullif(pg_catalog.btrim(coalesce(p_short_description, '')), '');
  v_description text := nullif(pg_catalog.btrim(coalesce(p_description, '')), '');
  v_appliances text[] := coalesce(p_appliances, '{}');
  v_brands text[] := coalesce(p_brands, '{}');
  v_archived timestamptz;
begin
  perform public.admin_require_manager();

  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or pg_catalog.char_length(v_slug) not between 2 and 80 then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if v_sku is not null and v_sku !~ '^[A-Za-z0-9._-]{1,40}$' then
    raise exception 'invalid_sku' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_name) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if (v_short is not null and pg_catalog.char_length(v_short) > 300)
     or (v_description is not null and pg_catalog.char_length(v_description) > 5000) then
    raise exception 'invalid_description' using errcode = '22023';
  end if;
  if p_price_toman is null or p_price_toman not between 1 and 10000000000 then
    raise exception 'invalid_price' using errcode = '22023';
  end if;
  if p_stock is null or p_stock not between 0 and 100000 then
    raise exception 'invalid_stock' using errcode = '22023';
  end if;
  if pg_catalog.cardinality(v_appliances) > 8
     or exists (select 1 from pg_catalog.unnest(v_appliances) a where a !~ '^[a-z][a-z-]{1,39}$') then
    raise exception 'invalid_appliances' using errcode = '22023';
  end if;
  if pg_catalog.cardinality(v_brands) > 12
     or exists (select 1 from pg_catalog.unnest(v_brands) b
                 where pg_catalog.char_length(pg_catalog.btrim(b)) not between 1 and 40) then
    raise exception 'invalid_brands' using errcode = '22023';
  end if;
  if p_category_id is not null
     and not exists (select 1 from public.shop_categories c where c.id = p_category_id) then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;

  if p_id is null then
    -- Serialise creates so two managers cannot both pass the limit check.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop_live_product_limit'));
    if (select count(*) from public.shop_products p where p.archived_at is null) >= public.shop_live_product_limit() then
      raise exception 'product_limit' using errcode = '22023';
    end if;

    insert into public.shop_products (slug, sku, name, short_description, description, category_id, price_toman,
                                      stock, is_active, appliances, brands, created_by, updated_by)
    values (v_slug, v_sku, v_name, v_short, v_description, p_category_id, p_price_toman,
            p_stock, coalesce(p_is_active, false), v_appliances, v_brands, (select auth.uid()), (select auth.uid()))
    returning id into v_id;
  else
    select p.archived_at into v_archived from public.shop_products p where p.id = p_id for update;
    if not found then
      raise exception 'product_not_found' using errcode = 'P0002';
    end if;
    if v_archived is not null and coalesce(p_is_active, false) then
      raise exception 'product_archived' using errcode = '22023';
    end if;

    update public.shop_products
       set slug = v_slug,
           sku = v_sku,
           name = v_name,
           short_description = v_short,
           description = v_description,
           category_id = p_category_id,
           price_toman = p_price_toman,
           stock = p_stock,
           is_active = coalesce(p_is_active, false),
           appliances = v_appliances,
           brands = v_brands,
           updated_by = (select auth.uid())
     where id = p_id
    returning id into v_id;
  end if;

  return v_id;
end
$function$;

-- 3. Archive / restore.
create or replace function public.admin_shop_archive_product(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();

  update public.shop_products
     set archived_at = coalesce(archived_at, pg_catalog.now()),
         is_active = false,
         updated_by = (select auth.uid())
   where id = p_id;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
end
$function$;

create or replace function public.admin_shop_restore_product(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_archived timestamptz;
begin
  perform public.admin_require_manager();
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop_live_product_limit'));

  select p.archived_at into v_archived from public.shop_products p where p.id = p_id for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;
  if v_archived is null then
    return;
  end if;
  if (select count(*) from public.shop_products p where p.archived_at is null) >= public.shop_live_product_limit() then
    raise exception 'product_limit' using errcode = '22023';
  end if;

  -- Restored products come back hidden; the manager turns visibility on deliberately.
  update public.shop_products
     set archived_at = null, is_active = false, updated_by = (select auth.uid())
   where id = p_id;
end
$function$;

-- 4. Reads with the archive marker.
create or replace function public.admin_shop_list_products_v2(
  p_search text default null,
  p_category uuid default null,
  p_status text default 'all',
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  slug text,
  sku text,
  name text,
  category_name text,
  price_toman bigint,
  stock integer,
  is_active boolean,
  archived_at timestamptz,
  cover_path text,
  image_count integer,
  updated_at timestamptz,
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
  perform public.admin_require_staff();

  if v_status not in ('all', 'active', 'inactive', 'out_of_stock', 'archived') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  return query
    select p.id, p.slug, p.sku, p.name, c.name, p.price_toman, p.stock, p.is_active, p.archived_at,
           (select i.storage_path from public.shop_product_images i
             where i.product_id = p.id order by i.sort_order, i.created_at limit 1),
           (select count(*)::integer from public.shop_product_images i where i.product_id = p.id),
           p.updated_at,
           count(*) over ()
      from public.shop_products p
      left join public.shop_categories c on c.id = p.category_id
     where (v_search is null
            or p.name ilike '%' || v_search || '%'
            or p.sku ilike '%' || v_search || '%'
            or p.slug ilike '%' || v_search || '%')
       and (p_category is null or p.category_id = p_category)
       and case v_status
             when 'archived' then p.archived_at is not null
             when 'active' then p.archived_at is null and p.is_active
             when 'inactive' then p.archived_at is null and not p.is_active
             when 'out_of_stock' then p.archived_at is null and p.stock = 0
             else p.archived_at is null
           end
     order by p.updated_at desc
     limit v_limit offset v_offset;
end
$function$;

create or replace function public.admin_shop_get_product(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  perform public.admin_require_staff();

  select pg_catalog.jsonb_build_object(
           'id', p.id,
           'slug', p.slug,
           'sku', p.sku,
           'name', p.name,
           'short_description', p.short_description,
           'description', p.description,
           'category_id', p.category_id,
           'price_toman', p.price_toman,
           'stock', p.stock,
           'is_active', p.is_active,
           'archived_at', p.archived_at,
           'appliances', p.appliances,
           'brands', p.brands,
           'created_at', p.created_at,
           'updated_at', p.updated_at,
           'images', coalesce((
             select pg_catalog.jsonb_agg(
                      pg_catalog.jsonb_build_object(
                        'id', i.id, 'storage_path', i.storage_path, 'alt', i.alt,
                        'width', i.width, 'height', i.height, 'sort_order', i.sort_order)
                      order by i.sort_order, i.created_at)
               from public.shop_product_images i
              where i.product_id = p.id), '[]'::jsonb))
    into v_result
    from public.shop_products p
   where p.id = p_id;

  return v_result;
end
$function$;

-- 5. Grants.
revoke all on function public.shop_live_product_limit() from public, anon, authenticated;
revoke all on function public.admin_shop_archive_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_restore_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_list_products_v2(text, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_get_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[]) from public, anon, authenticated;
-- Permanent delete is no longer available to signed-in users (archive instead).
revoke all on function public.admin_shop_delete_product(uuid) from public, anon, authenticated;

grant execute on function public.admin_shop_archive_product(uuid) to authenticated;
grant execute on function public.admin_shop_restore_product(uuid) to authenticated;
grant execute on function public.admin_shop_list_products_v2(text, uuid, text, integer, integer) to authenticated;
grant execute on function public.admin_shop_get_product(uuid) to authenticated;
grant execute on function public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[]) to authenticated;

commit;

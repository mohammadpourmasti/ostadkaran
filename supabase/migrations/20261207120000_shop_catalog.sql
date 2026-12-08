-- DRAFT FOR REVIEW - NOT APPLIED. Transactional; safe to re-run.
--
-- PURPOSE
--   Shop, phase 1: the product catalogue managed from the admin dashboard.
--     * shop_categories      - product categories (e.g. washing-machine parts, consumables).
--     * shop_products        - products: name, slug, SKU, price (toman), stock, visibility, appliance/brand fit.
--     * shop_product_images  - up to 8 photos per product, stored in the Storage bucket "product-images".
--     * Storage bucket "product-images": public READ (photos are shown on the public site), WebP or JPEG only, 2 MB max.
--   Carts, customers, orders, discounts and payments are later phases and are NOT created here.
--
-- RULES (enforced in the database functions, not only in the UI)
--   * Only an ACTIVE manager may create, edit or delete categories, products and photos. Operators may read the
--     admin lists (admin_shop_list_*, admin_shop_get_product) but change nothing.
--   * A category that still has products cannot be deleted (move or delete the products first).
--   * Photo paths must be "products/<product id>/<uuid>.webp|.jpg", so a photo can only be attached to its own
--     product. Photos are resized in the browser first; JPEG is the fallback for browsers that cannot encode WebP.
--   * The public site reads through the server (secret key) and only shows active products whose category, if any,
--     is active. anon / authenticated get no direct access to these tables.
--
-- PREREQUISITES
--   * 20261101100000 .. 20261101160000 applied (staff_profiles, admin_require_staff(), admin_require_manager()).
--   * Supabase Storage enabled (schema storage exists).
--
-- PERMISSIONS
--   * New tables: RLS enabled, no policies, all privileges revoked from anon/authenticated.
--   * Functions: SECURITY DEFINER, empty search_path, EXECUTE for 'authenticated' only (role checks inside).
--   * Storage: no storage.objects policies are added. Uploads use a signed upload URL that the server creates with
--     the secret key after checking the manager's session; deletes are done by the server as well. The bucket is
--     public, so anyone can READ a photo by its URL (intended: they are shown on the shop pages).
--
-- HOW TO TEST (read-only checks after applying; try the actions on a TEST project first)
--   select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename like 'shop\_%';  -- all t
--   select count(*) from information_schema.role_table_grants where table_schema = 'public'
--     and table_name in ('shop_categories', 'shop_products', 'shop_product_images')
--     and grantee in ('anon', 'authenticated');                                                             -- 0
--   select has_function_privilege('anon', 'public.admin_shop_list_categories()', 'execute');              -- false
--   select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'product-images';
--   As a signed-in operator: select public.admin_shop_save_category(null, 'test', 'تست', null, 0, true);   -- not_allowed
--
-- RISKS
--   * If a table with the same name already exists with a different shape this migration STOPS with an error.
--   * If a bucket named "product-images" already exists it is switched to public, WebP/JPEG only, 2 MB max.
--   * Deleting a product deletes its photo rows; the server then deletes the files. If that file delete fails the
--     file stays in the bucket (harmless, only storage space) and is logged.
--
-- ROLLBACK (manual, only if ever needed after applying; this deletes the catalogue)
--   drop function public.admin_shop_delete_image(uuid);
--   drop function public.admin_shop_reorder_images(uuid, uuid[]);
--   drop function public.admin_shop_update_image(uuid, text);
--   drop function public.admin_shop_add_image(uuid, text, text, integer, integer);
--   drop function public.admin_shop_delete_product(uuid);
--   drop function public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[]);
--   drop function public.admin_shop_get_product(uuid);
--   drop function public.admin_shop_list_products(text, uuid, text, integer, integer);
--   drop function public.admin_shop_delete_category(uuid);
--   drop function public.admin_shop_save_category(uuid, text, text, text, integer, boolean);
--   drop function public.admin_shop_list_categories();
--   drop table public.shop_product_images;
--   drop table public.shop_products;
--   drop table public.shop_categories;
--   drop function public.shop_touch_updated_at();
--   -- Empty the bucket in the dashboard first, then: delete from storage.buckets where id = 'product-images';

begin;

-- 1. Prerequisites and incompatible-shape detection.
do $$
declare
  v_table text;
  v_expected integer;
  v_matching integer;
begin
  if to_regprocedure('public.admin_require_staff()') is null
     or to_regprocedure('public.admin_require_manager()') is null then
    raise exception 'Apply 20261101100000 .. 20261101160000 first. Aborting without changes.';
  end if;

  if to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage (storage.buckets) is not available. Aborting without changes.';
  end if;

  -- Re-running this file after 20261207130000 would put back the permanent delete and the unlimited save function.
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'shop_products' and column_name = 'archived_at') then
    raise exception '20261207130000_shop_archive_and_limits is already applied; this earlier migration must not be re-run. Aborting without changes.';
  end if;

  foreach v_table in array array['shop_categories', 'shop_products', 'shop_product_images'] loop
    if to_regclass('public.' || v_table) is not null then
      -- At least the columns this migration creates (later additive migrations, e.g. archived_at, may add more).
      v_expected := case v_table when 'shop_categories' then 9 when 'shop_products' then 16 else 9 end;
      select count(*) into v_matching
        from information_schema.columns
       where table_schema = 'public' and table_name = v_table;
      if v_matching < v_expected then
        raise exception 'public.% already exists with an unexpected shape. Aborting without changes.', v_table;
      end if;
    end if;
  end loop;
end
$$;

-- 2. Tables.
create table if not exists public.shop_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 80),
  name text not null
    check (char_length(btrim(name)) between 2 and 80),
  description text
    check (description is null or char_length(description) <= 1000),
  sort_order integer not null default 0
    check (sort_order between 0 and 9999),
  is_active boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 80),
  sku text unique
    check (sku is null or sku ~ '^[A-Za-z0-9._-]{1,40}$'),
  name text not null
    check (char_length(btrim(name)) between 2 and 120),
  short_description text
    check (short_description is null or char_length(short_description) <= 300),
  description text
    check (description is null or char_length(description) <= 5000),
  category_id uuid references public.shop_categories (id) on delete restrict,
  -- Whole toman. Discounts are a later phase and will not change this column's meaning (list price).
  price_toman bigint not null
    check (price_toman between 1 and 10000000000),
  stock integer not null default 0
    check (stock between 0 and 100000),
  -- New products start hidden, so a half-filled product never appears on the site.
  is_active boolean not null default false,
  -- Appliance ids from the site (data/appliances.ts) and brand names (data/brands.ts) this part fits.
  appliances text[] not null default '{}'
    check (cardinality(appliances) <= 8),
  brands text[] not null default '{}'
    check (cardinality(brands) <= 12),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shop_products_category_idx on public.shop_products (category_id);
create index if not exists shop_products_active_idx on public.shop_products (is_active);

create table if not exists public.shop_product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products (id) on delete cascade,
  storage_path text not null unique
    check (storage_path ~ '^products/[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'),
  alt text
    check (alt is null or char_length(alt) <= 160),
  width integer not null check (width between 1 and 4000),
  height integer not null check (height between 1 and 4000),
  sort_order integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists shop_product_images_product_idx on public.shop_product_images (product_id, sort_order);

-- 3. Keep updated_at honest.
create or replace function public.shop_touch_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$function$;

drop trigger if exists shop_categories_touch_updated_at on public.shop_categories;
create trigger shop_categories_touch_updated_at
  before update on public.shop_categories
  for each row execute function public.shop_touch_updated_at();

drop trigger if exists shop_products_touch_updated_at on public.shop_products;
create trigger shop_products_touch_updated_at
  before update on public.shop_products
  for each row execute function public.shop_touch_updated_at();

-- 4. RLS on, no policies, no direct grants: the server reads with the secret key, staff go through functions.
alter table public.shop_categories enable row level security;
alter table public.shop_products enable row level security;
alter table public.shop_product_images enable row level security;

revoke all on table public.shop_categories from anon, authenticated;
revoke all on table public.shop_products from anon, authenticated;
revoke all on table public.shop_product_images from anon, authenticated;

-- 5. Storage bucket for product photos (public read; uploads only through server-issued signed URLs).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 6. Categories.
create or replace function public.admin_shop_list_categories()
returns table (
  id uuid,
  slug text,
  name text,
  description text,
  sort_order integer,
  is_active boolean,
  product_count bigint,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_staff();

  return query
    select c.id, c.slug, c.name, c.description, c.sort_order, c.is_active,
           (select count(*) from public.shop_products p where p.category_id = c.id),
           c.updated_at
      from public.shop_categories c
     order by c.sort_order, c.name;
end
$function$;

create or replace function public.admin_shop_save_category(
  p_id uuid,
  p_slug text,
  p_name text,
  p_description text,
  p_sort_order integer,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_slug text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_slug, '')));
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_description text := nullif(pg_catalog.btrim(coalesce(p_description, '')), '');
begin
  perform public.admin_require_manager();

  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or pg_catalog.char_length(v_slug) not between 2 and 80 then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_name) not between 2 and 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if v_description is not null and pg_catalog.char_length(v_description) > 1000 then
    raise exception 'invalid_description' using errcode = '22023';
  end if;
  if p_sort_order is null or p_sort_order not between 0 and 9999 then
    raise exception 'invalid_sort_order' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.shop_categories (slug, name, description, sort_order, is_active, updated_by)
    values (v_slug, v_name, v_description, p_sort_order, coalesce(p_is_active, true), (select auth.uid()))
    returning id into v_id;
  else
    update public.shop_categories
       set slug = v_slug,
           name = v_name,
           description = v_description,
           sort_order = p_sort_order,
           is_active = coalesce(p_is_active, true),
           updated_by = (select auth.uid())
     where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'category_not_found' using errcode = 'P0002';
    end if;
  end if;

  return v_id;
end
$function$;

create or replace function public.admin_shop_delete_category(p_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();

  if exists (select 1 from public.shop_products p where p.category_id = p_id) then
    raise exception 'category_not_empty' using errcode = '23503';
  end if;

  delete from public.shop_categories where id = p_id;
  if not found then
    raise exception 'category_not_found' using errcode = 'P0002';
  end if;
end
$function$;

-- 7. Products.
create or replace function public.admin_shop_list_products(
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
begin
  perform public.admin_require_staff();

  if coalesce(p_status, 'all') not in ('all', 'active', 'inactive', 'out_of_stock') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  return query
    select p.id, p.slug, p.sku, p.name, c.name, p.price_toman, p.stock, p.is_active,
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
       and (coalesce(p_status, 'all') = 'all'
            or (p_status = 'active' and p.is_active)
            or (p_status = 'inactive' and not p.is_active)
            or (p_status = 'out_of_stock' and p.stock = 0))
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
    insert into public.shop_products (slug, sku, name, short_description, description, category_id, price_toman,
                                      stock, is_active, appliances, brands, created_by, updated_by)
    values (v_slug, v_sku, v_name, v_short, v_description, p_category_id, p_price_toman,
            p_stock, coalesce(p_is_active, false), v_appliances, v_brands, (select auth.uid()), (select auth.uid()))
    returning id into v_id;
  else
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

    if v_id is null then
      raise exception 'product_not_found' using errcode = 'P0002';
    end if;
  end if;

  return v_id;
end
$function$;

-- Returns the storage paths of the deleted photos so the server can remove the files.
create or replace function public.admin_shop_delete_product(p_id uuid)
returns text[]
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_paths text[];
begin
  perform public.admin_require_manager();

  -- Same lock as admin_shop_add_image, so a photo attached at this moment is either in v_paths or rejected.
  perform 1 from public.shop_products p where p.id = p_id for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;

  select coalesce(pg_catalog.array_agg(i.storage_path), '{}')
    into v_paths
    from public.shop_product_images i
   where i.product_id = p_id;

  delete from public.shop_products where id = p_id;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;

  return v_paths;
end
$function$;

-- 8. Photos.
create or replace function public.admin_shop_add_image(
  p_product_id uuid,
  p_storage_path text,
  p_alt text,
  p_width integer,
  p_height integer
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_alt text := nullif(pg_catalog.btrim(coalesce(p_alt, '')), '');
  v_next integer;
begin
  perform public.admin_require_manager();

  -- Serialise photo changes per product so the 8-photo limit and sort order cannot race.
  perform 1 from public.shop_products p where p.id = p_product_id for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;

  if p_storage_path is null
     or p_storage_path !~ ('^products/' || p_product_id::text || '/[0-9a-f-]{36}\.(webp|jpg)$') then
    raise exception 'invalid_path' using errcode = '22023';
  end if;
  if v_alt is not null and pg_catalog.char_length(v_alt) > 160 then
    raise exception 'invalid_alt' using errcode = '22023';
  end if;
  if p_width is null or p_height is null or p_width not between 1 and 4000 or p_height not between 1 and 4000 then
    raise exception 'invalid_size' using errcode = '22023';
  end if;

  if (select count(*) from public.shop_product_images i where i.product_id = p_product_id) >= 8 then
    raise exception 'too_many_images' using errcode = '22023';
  end if;

  select coalesce(max(i.sort_order) + 1, 0)
    into v_next
    from public.shop_product_images i
   where i.product_id = p_product_id;

  insert into public.shop_product_images (product_id, storage_path, alt, width, height, sort_order, created_by)
  values (p_product_id, p_storage_path, v_alt, p_width, p_height, v_next, (select auth.uid()))
  returning id into v_id;

  update public.shop_products set updated_by = (select auth.uid()) where id = p_product_id;

  return v_id;
end
$function$;

create or replace function public.admin_shop_update_image(p_image_id uuid, p_alt text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_alt text := nullif(pg_catalog.btrim(coalesce(p_alt, '')), '');
begin
  perform public.admin_require_manager();

  if v_alt is not null and pg_catalog.char_length(v_alt) > 160 then
    raise exception 'invalid_alt' using errcode = '22023';
  end if;

  update public.shop_product_images set alt = v_alt where id = p_image_id;
  if not found then
    raise exception 'image_not_found' using errcode = 'P0002';
  end if;
end
$function$;

-- p_image_ids must list every photo of the product exactly once, in the new order (first = cover photo).
create or replace function public.admin_shop_reorder_images(p_product_id uuid, p_image_ids uuid[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_existing uuid[];
begin
  perform public.admin_require_manager();

  perform 1 from public.shop_products p where p.id = p_product_id for update;
  if not found then
    raise exception 'product_not_found' using errcode = 'P0002';
  end if;

  select coalesce(pg_catalog.array_agg(i.id order by i.id), '{}')
    into v_existing
    from public.shop_product_images i
   where i.product_id = p_product_id;

  if p_image_ids is null
     or pg_catalog.cardinality(p_image_ids) <> pg_catalog.cardinality(v_existing)
     or (select coalesce(pg_catalog.array_agg(x order by x), '{}') from (select distinct pg_catalog.unnest(p_image_ids) as x) d)
        <> v_existing then
    raise exception 'invalid_order' using errcode = '22023';
  end if;

  update public.shop_product_images i
     set sort_order = o.ord - 1
    from pg_catalog.unnest(p_image_ids) with ordinality as o(image_id, ord)
   where i.id = o.image_id;
end
$function$;

-- Returns the deleted photo's storage path so the server can remove the file.
create or replace function public.admin_shop_delete_image(p_image_id uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_path text;
begin
  perform public.admin_require_manager();

  delete from public.shop_product_images where id = p_image_id
  returning storage_path into v_path;

  if v_path is null then
    raise exception 'image_not_found' using errcode = 'P0002';
  end if;

  return v_path;
end
$function$;

-- 9. Grants: functions only, to signed-in users; the role checks inside decide.
revoke all on function public.shop_touch_updated_at() from public, anon, authenticated;
revoke all on function public.admin_shop_list_categories() from public, anon, authenticated;
revoke all on function public.admin_shop_save_category(uuid, text, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.admin_shop_delete_category(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_list_products(text, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_get_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[]) from public, anon, authenticated;
revoke all on function public.admin_shop_delete_product(uuid) from public, anon, authenticated;
revoke all on function public.admin_shop_add_image(uuid, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_update_image(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_shop_reorder_images(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.admin_shop_delete_image(uuid) from public, anon, authenticated;

grant execute on function public.admin_shop_list_categories() to authenticated;
grant execute on function public.admin_shop_save_category(uuid, text, text, text, integer, boolean) to authenticated;
grant execute on function public.admin_shop_delete_category(uuid) to authenticated;
grant execute on function public.admin_shop_list_products(text, uuid, text, integer, integer) to authenticated;
grant execute on function public.admin_shop_get_product(uuid) to authenticated;
grant execute on function public.admin_shop_save_product(uuid, text, text, text, text, text, uuid, bigint, integer, boolean, text[], text[]) to authenticated;
grant execute on function public.admin_shop_delete_product(uuid) to authenticated;
grant execute on function public.admin_shop_add_image(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.admin_shop_update_image(uuid, text) to authenticated;
grant execute on function public.admin_shop_reorder_images(uuid, uuid[]) to authenticated;
grant execute on function public.admin_shop_delete_image(uuid) to authenticated;

commit;

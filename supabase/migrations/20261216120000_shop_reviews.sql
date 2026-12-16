-- DRAFT FOR REVIEW - NOT APPLIED. Transactional; safe to re-run. Additive on top of 20261209120000_shop_orders_discounts.
--
-- PURPOSE (shop: customer reviews)
--   * shop_reviews - one review per customer per product: a 1-5 rating and a written comment.
--   * customer_review_state / customer_submit_review - a customer sees whether they may review a product and sends a review.
--   * shop_public_reviews - the approved reviews and their average for the storefront (server key only).
--   * admin_shop_list_reviews / admin_shop_moderate_review - managers approve or reject (managers only).
--
-- RULES (enforced in the database)
--   * Only a signed-in customer whose order containing the product is DELIVERED may review it (verified buyer).
--   * One review per customer per product. It is sent as 'pending' and is not public until a manager approves it.
--   * The public sees the rating, the comment, the date and only the customer's first name (or "خریدار"). Never a phone
--     number, full name or user id.
--   * Staff accounts can never review (customer_require refuses them).
--
-- PREREQUISITES
--   * 20261207140000 and 20261209120000 applied.
--
-- PERMISSIONS
--   * shop_reviews: RLS enabled, no policies, every privilege revoked from anon/authenticated.
--   * customer_* are executable by 'authenticated' only; admin_shop_* by 'authenticated' with a manager check inside;
--     shop_public_reviews by service_role only.
--
-- HOW TO TEST
--   supabase/tests/shop_reviews_test.sql (local throwaway DB or a TEST project; never production).
--
-- ROLLBACK (manual; deletes all reviews)
--   drop function public.customer_review_state(uuid), public.customer_submit_review(uuid, integer, text),
--   public.shop_public_reviews(uuid, integer), public.admin_shop_list_reviews(text, integer, integer),
--   public.admin_shop_moderate_review(uuid, text); drop table public.shop_reviews;

begin;

do $$
begin
  if to_regprocedure('public.customer_require()') is null
     or to_regclass('public.shop_orders') is null
     or to_regprocedure('public.admin_require_manager()') is null then
    raise exception 'Apply 20261207140000 and 20261209120000 first. Aborting without changes.';
  end if;
end
$$;

create table if not exists public.shop_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  body text not null check (char_length(btrim(body)) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  moderated_at timestamptz,
  moderated_by uuid references auth.users (id) on delete set null,
  unique (product_id, user_id)
);
create index if not exists shop_reviews_public_idx on public.shop_reviews (product_id, created_at desc) where status = 'approved';
create index if not exists shop_reviews_status_idx on public.shop_reviews (status, created_at desc);
create index if not exists shop_reviews_user_idx on public.shop_reviews (user_id);

alter table public.shop_reviews enable row level security;
revoke all on table public.shop_reviews from anon, authenticated;

-- 'ok' (may review), 'already_reviewed', 'not_purchased'. A customer who has a review also gets it back.
create or replace function public.customer_review_state(p_product_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_review public.shop_reviews%rowtype;
begin
  select * into v_review from public.shop_reviews r where r.product_id = p_product_id and r.user_id = v_uid;
  if found then
    return pg_catalog.jsonb_build_object('state', 'already_reviewed', 'status', v_review.status, 'rating', v_review.rating, 'body', v_review.body);
  end if;
  if exists (
    select 1
      from public.shop_orders o
      join public.shop_order_items i on i.order_id = o.id
     where o.user_id = v_uid and o.status = 'delivered' and i.product_id = p_product_id
  ) then
    return pg_catalog.jsonb_build_object('state', 'ok');
  end if;
  return pg_catalog.jsonb_build_object('state', 'not_purchased');
end
$function$;

create or replace function public.customer_submit_review(p_product_id uuid, p_rating integer, p_body text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := public.customer_require();
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'invalid_rating' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_body) not between 10 and 1000 then
    raise exception 'invalid_body' using errcode = '22023';
  end if;
  if not exists (
    select 1
      from public.shop_orders o
      join public.shop_order_items i on i.order_id = o.id
     where o.user_id = v_uid and o.status = 'delivered' and i.product_id = p_product_id
  ) then
    raise exception 'not_purchased' using errcode = '42501';
  end if;
  begin
    insert into public.shop_reviews (product_id, user_id, rating, body) values (p_product_id, v_uid, p_rating, v_body);
  exception when unique_violation then
    raise exception 'already_reviewed' using errcode = '23505';
  end;
end
$function$;

-- Approved reviews of one product plus the numbers for the whole product (not only the page returned).
create or replace function public.shop_public_reviews(p_product_id uuid, p_limit integer default 20)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select pg_catalog.jsonb_build_object(
    'count', (select pg_catalog.count(*) from public.shop_reviews r where r.product_id = p_product_id and r.status = 'approved'),
    'average', (select pg_catalog.round(pg_catalog.avg(r.rating)::numeric, 1) from public.shop_reviews r where r.product_id = p_product_id and r.status = 'approved'),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'rating', t.rating, 'body', t.body, 'created_at', t.created_at, 'author', t.author) order by t.created_at desc)
        from (
          select r.rating, r.body, r.created_at,
                 coalesce(nullif(pg_catalog.split_part(pg_catalog.btrim(c.full_name), ' ', 1), ''), 'خریدار') as author
            from public.shop_reviews r
            left join public.customer_profiles c on c.user_id = r.user_id
           where r.product_id = p_product_id and r.status = 'approved'
           order by r.created_at desc
           limit greatest(1, least(coalesce(p_limit, 20), 50))
        ) t
    ), '[]'::jsonb)
  );
$function$;

create or replace function public.admin_shop_list_reviews(p_status text default 'pending', p_limit integer default 50, p_offset integer default 0)
returns table (
  id uuid,
  product_id uuid,
  product_name text,
  product_slug text,
  rating smallint,
  body text,
  status text,
  author text,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_manager();
  if p_status not in ('all', 'pending', 'approved', 'rejected') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  return query
    select r.id, r.product_id, p.name, p.slug, r.rating, r.body, r.status,
           coalesce(nullif(pg_catalog.btrim(c.full_name), ''), 'بدون نام'),
           r.created_at,
           pg_catalog.count(*) over ()
      from public.shop_reviews r
      join public.shop_products p on p.id = r.product_id
      left join public.customer_profiles c on c.user_id = r.user_id
     where p_status = 'all' or r.status = p_status
     order by r.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, coalesce(p_offset, 0));
end
$function$;

create or replace function public.admin_shop_moderate_review(p_id uuid, p_status text)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_slug text;
begin
  perform public.admin_require_manager();
  if p_status not in ('approved', 'rejected', 'pending') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.shop_reviews r
     set status = p_status, moderated_at = pg_catalog.now(), moderated_by = (select auth.uid())
   where r.id = p_id;
  if not found then
    raise exception 'review_not_found' using errcode = 'P0002';
  end if;
  select p.slug into v_slug from public.shop_reviews r join public.shop_products p on p.id = r.product_id where r.id = p_id;
  return v_slug;
end
$function$;

revoke all on function public.customer_review_state(uuid) from public, anon, authenticated;
revoke all on function public.customer_submit_review(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.shop_public_reviews(uuid, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_list_reviews(text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_shop_moderate_review(uuid, text) from public, anon, authenticated;

grant execute on function public.customer_review_state(uuid) to authenticated;
grant execute on function public.customer_submit_review(uuid, integer, text) to authenticated;
grant execute on function public.shop_public_reviews(uuid, integer) to service_role;
grant execute on function public.admin_shop_list_reviews(text, integer, integer) to authenticated;
grant execute on function public.admin_shop_moderate_review(uuid, text) to authenticated;

commit;

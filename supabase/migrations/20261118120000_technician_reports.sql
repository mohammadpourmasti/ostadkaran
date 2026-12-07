-- DRAFT FOR REVIEW - NOT APPLIED TO PRODUCTION. Transactional; safe to re-run (idempotent).
-- Apply to a TEST project first (see supabase/admin-dashboard-setup.md, "Technician reports").
--
-- PURPOSE
--   Technician field reports, WITHOUT touching public.repair_requests (no new column, statuses unchanged) and without
--   changing any existing table or any admin_* function:
--     * repair_request_reports - append-only reports written by the technician currently assigned to a request.
--   Technicians get their own function family (tech_*). Every admin_* function keeps refusing technicians because
--   admin_require_staff() only admits active managers and operators.
--
-- RULES (enforced in the database, not only in the UI)
--   * Only an ACTIVE staff profile with role 'technician' may call tech_* functions (tech_require_technician()).
--   * No tech_* function takes a technician id: everything is scoped to auth.uid(), so one technician cannot even ask
--     for another technician's data.
--   * A report can be written only for a request that (a) exists, (b) is currently assigned to the caller, (c) is not
--     completed or cancelled. A foreign or unknown request returns the SAME error ('request_not_found') so ids cannot
--     be probed; the closed check comes after the ownership check for the same reason.
--   * Concurrency: submitting a report locks the repair_requests row FOR UPDATE, the same lock that
--     admin_assign_technician and admin_change_request_status take. A report and a reassignment / status change are
--     therefore serialised: either the report lands while the caller is still the assignee of an open request, or it
--     is refused.
--   * Contact details: the customer's name and phone are returned only while the caller is the CURRENT assignee of an
--     OPEN request. After reassignment, completion or cancellation they are cut off. A former technician keeps
--     read access to the reports he wrote himself.
--   * The customer's free text (repair_requests.problem and its preview) follows the same rule as name and phone: it is
--     returned only while the caller is the CURRENT assignee of an OPEN request, otherwise NULL.
--   * Reports are append-only for ordinary access: no role the application uses can change or remove a report, and a
--     trigger refuses UPDATE, DELETE and TRUNCATE statements. A correction is a new 'supplement' report that points at
--     one of the caller's own original ('report') reports of the same request (composite foreign key). This is NOT a
--     defence against the table owner or a superuser: they can disable or drop the trigger, change the table or bypass
--     user triggers (session_replication_role = replica).
--   * History: a technician's 'history' lists requests he was assigned to (current assignment, assignment events) or
--     wrote reports on. For a request that is no longer his open assignment he sees only appliance, brand, status and
--     dates; name, phone and the free-text problem are NULL.
--   * Text fields that are only whitespace (spaces, tab, newline, NBSP, zero-width and line separators) are not content:
--     they are rejected by tech_submit_report and by the table CHECKs (helper repair_report_text()).
--   * client_token makes a retry idempotent only within the same technician AND the same request
--     (unique (technician_id, request_id, client_token)). A retry returns the stored report id even if the request was
--     reassigned or closed afterwards (it only ever returns the caller's own report id).
--   * Lock order in tech_submit_report: (1) unlocked checks of the caller's own assignment, (2) lock the
--     repair_requests row FOR UPDATE, (3) re-check the assignment under the lock. admin_assign_technician and
--     admin_change_request_status lock the same single row first, so no two functions take locks in opposite order.
--   * Reports never change the request status; 'recommendation' is only a suggestion to staff.
--   * Other technicians' names / ids / contact data are never returned to a technician.
--
-- PREREQUISITES
--   20261101100000 .. 20261101140000 applied (staff_profiles, notes, admin functions, assignments).
--
-- PERMISSIONS
--   * Table: RLS enabled, NO policies, all privileges revoked from anon/authenticated. Only the SECURITY DEFINER
--     functions below touch it.
--   * Functions: SECURITY DEFINER, empty search_path, role check first, EXECUTE for 'authenticated' only.
--
-- ROLLBACK (manual; see the limits in supabase/admin-dashboard-setup.md. Dropping deletes every stored report.)
--   drop function public.admin_list_request_reports(uuid);
--   drop function public.tech_submit_report(uuid, uuid, text, uuid, text, text, text, text, jsonb, integer, text);
--   drop function public.tech_list_my_request_reports(uuid);
--   drop function public.tech_get_my_request(uuid);
--   drop function public.tech_list_my_requests(text, integer, integer);
--   drop function public.tech_require_technician();
--   drop table public.repair_request_reports;
--   drop function public.repair_request_reports_block_change();
--   drop function public.repair_report_text(text);

begin;

-- 1. Refuse to continue if the prerequisites are missing or have an unexpected shape.
do $$
declare
  v_matching integer;
begin
  if to_regclass('public.repair_requests') is null
     or to_regclass('public.staff_profiles') is null
     or to_regclass('public.repair_request_assignments') is null
     or to_regclass('public.repair_request_assignment_events') is null
     or to_regprocedure('public.admin_require_staff()') is null then
    raise exception 'Apply 20261101100000 .. 20261101140000 first. Aborting without changes.';
  end if;

  select count(*) into v_matching
    from information_schema.columns
   where table_schema = 'public' and table_name = 'repair_requests'
     and (column_name, data_type) in (('id', 'uuid'), ('status', 'text'), ('name', 'text'), ('phone', 'text'),
                                      ('appliance', 'text'), ('brand', 'text'), ('problem', 'text'),
                                      ('created_at', 'timestamp with time zone'));
  if v_matching <> 8 then
    raise exception 'public.repair_requests does not have the expected columns. Aborting without changes.';
  end if;

  select count(*) into v_matching
    from information_schema.columns
   where table_schema = 'public' and table_name = 'repair_request_assignments'
     and (column_name, data_type) in (('request_id', 'uuid'), ('technician_id', 'uuid'),
                                      ('assigned_at', 'timestamp with time zone'));
  if v_matching <> 3 then
    raise exception 'public.repair_request_assignments does not have the expected columns. Aborting without changes.';
  end if;

  select count(*) into v_matching
    from information_schema.columns
   where table_schema = 'public' and table_name = 'repair_request_assignment_events'
     and (column_name, data_type) in (('id', 'uuid'), ('request_id', 'uuid'), ('to_technician_id', 'uuid'),
                                      ('created_at', 'timestamp with time zone'));
  if v_matching <> 4 then
    raise exception 'public.repair_request_assignment_events does not have the expected columns. Aborting without changes.';
  end if;

  select count(*) into v_matching
    from information_schema.columns
   where table_schema = 'public' and table_name = 'staff_profiles'
     and (column_name, data_type) in (('user_id', 'uuid'), ('full_name', 'text'), ('role', 'text'),
                                      ('is_active', 'boolean'));
  if v_matching <> 4 then
    raise exception 'public.staff_profiles does not have the expected columns. Aborting without changes.';
  end if;

  if to_regclass('public.repair_request_reports') is not null then
    select count(*) into v_matching
      from information_schema.columns
     where table_schema = 'public' and table_name = 'repair_request_reports'
       and (column_name, data_type) in (('id', 'uuid'), ('request_id', 'uuid'), ('technician_id', 'uuid'),
                                        ('assignment_event_id', 'uuid'), ('report_no', 'integer'),
                                        ('kind', 'text'), ('parent_report_id', 'uuid'), ('parent_kind', 'text'),
                                        ('client_token', 'uuid'), ('contact_result', 'text'),
                                        ('customer_description', 'text'), ('diagnosis', 'text'),
                                        ('actions_taken', 'text'), ('parts_needed', 'jsonb'),
                                        ('time_spent_minutes', 'integer'), ('recommendation', 'text'),
                                        ('request_status_at_report', 'text'),
                                        ('created_at', 'timestamp with time zone'));
    if v_matching <> 18 then
      raise exception 'public.repair_request_reports already exists with an unexpected shape. Aborting without changes.';
    end if;
  end if;
end
$$;

-- 1b. If public.repair_request_reports already exists it must have EXACTLY the structure this migration creates:
--     columns, NOT NULLs, the generated column, primary/unique keys, foreign keys (targets, ON DELETE RESTRICT, MATCH
--     SIMPLE) and the CHECK constraints. It must have no policies, no foreign triggers and no grants to roles other
--     than the owner, postgres, service_role, supabase_admin, anon and authenticated (anon/authenticated are revoked and
--     RLS is enabled further down; a PUBLIC or custom-role grant would survive that, so it aborts here instead).
--     Any difference aborts the whole migration with an explanation; nothing is changed.
create or replace function pg_temp.rr_cols(p_rel regclass, p_attnums smallint[])
returns text
language sql
stable
as $function$
  select pg_catalog.string_agg(a.attname::text, ',' order by k.ord)
    from pg_catalog.unnest(p_attnums) with ordinality as k(attnum, ord)
    join pg_catalog.pg_attribute a on a.attrelid = p_rel and a.attnum = k.attnum
$function$;

do $$
declare
  v_rel regclass := to_regclass('public.repair_request_reports');
  v_n integer;
  v_item record;
  v_bad text;
begin
  if v_rel is null then
    return;
  end if;

  select count(*) into v_n
    from pg_catalog.pg_attribute a
   where a.attrelid = v_rel and a.attnum > 0 and not a.attisdropped;
  if v_n <> 18 then
    raise exception 'repair_request_reports has % columns, expected 18. Aborting without changes.', v_n;
  end if;

  select count(*) into v_n
    from pg_catalog.pg_attribute a
   where a.attrelid = v_rel and a.attnotnull
     and a.attname in ('id', 'request_id', 'technician_id', 'report_no', 'kind', 'client_token', 'parts_needed',
                       'request_status_at_report', 'created_at');
  if v_n <> 9 then
    raise exception 'repair_request_reports: expected NOT NULL columns are missing. Aborting without changes.';
  end if;

  if not exists (select 1 from pg_catalog.pg_attribute a
                  where a.attrelid = v_rel and a.attname = 'parent_kind' and a.attgenerated = 's') then
    raise exception 'repair_request_reports.parent_kind is not a stored generated column. Aborting without changes.';
  end if;

  -- Primary / unique keys.
  for v_item in
    select * from (values
      ('p', 'id'),
      ('u', 'request_id,report_no'),
      ('u', 'technician_id,request_id,client_token'),
      ('u', 'id,request_id,technician_id,kind')
    ) as t(contype, cols)
  loop
    if not exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = v_rel and c.contype = v_item.contype::"char"
                      and pg_temp.rr_cols(v_rel, c.conkey) = v_item.cols) then
      raise exception 'repair_request_reports lacks the %-key on (%). Aborting without changes.', v_item.contype, v_item.cols;
    end if;
  end loop;

  -- Foreign keys: columns, target table and columns, ON DELETE RESTRICT, MATCH SIMPLE.
  for v_item in
    select * from (values
      ('request_id', 'public.repair_requests', 'id'),
      ('technician_id', 'public.staff_profiles', 'user_id'),
      ('assignment_event_id', 'public.repair_request_assignment_events', 'id'),
      ('parent_report_id,request_id,technician_id,parent_kind', 'public.repair_request_reports',
       'id,request_id,technician_id,kind')
    ) as t(cols, target, target_cols)
  loop
    if not exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = v_rel and c.contype = 'f'
                      and pg_temp.rr_cols(v_rel, c.conkey) = v_item.cols
                      and c.confrelid = to_regclass(v_item.target)
                      and pg_temp.rr_cols(c.confrelid, c.confkey) = v_item.target_cols
                      and c.confdeltype = 'r' and c.confmatchtype = 's') then
      raise exception 'repair_request_reports lacks the foreign key (%) -> % (%) ON DELETE RESTRICT. Aborting without changes.',
        v_item.cols, v_item.target, v_item.target_cols;
    end if;
  end loop;

  -- CHECK constraints: the two named table-level checks and one marker per column-level check.
  for v_item in
    select * from (values
      ('repair_request_reports_kind_parent', 'parent_report_id IS NOT NULL'),
      ('repair_request_reports_has_content', 'contact_result IS NOT NULL'),
      (null, 'wrong_number'),
      (null, 'customer_unreachable'),
      (null, 'cancelled'),
      (null, 'report_no'),
      (null, 'time_spent_minutes'),
      (null, 'jsonb_typeof(parts_needed)'),
      (null, 'repair_report_text(customer_description)'),
      (null, 'repair_report_text(diagnosis)'),
      (null, 'repair_report_text(actions_taken)')
    ) as t(conname, marker)
  loop
    if not exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = v_rel and c.contype = 'c'
                      and (v_item.conname is null or c.conname = v_item.conname)
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%' || v_item.marker || '%') then
      raise exception 'repair_request_reports lacks the expected CHECK containing "%". Aborting without changes.', v_item.marker;
    end if;
  end loop;

  -- No policies (they would widen access and this migration does not remove them).
  if exists (select 1 from pg_catalog.pg_policy p where p.polrelid = v_rel) then
    raise exception 'repair_request_reports has row level security policies. Aborting without changes.';
  end if;

  -- No triggers other than the two this migration (re)creates.
  select pg_catalog.string_agg(t.tgname::text, ', ') into v_bad
    from pg_catalog.pg_trigger t
   where t.tgrelid = v_rel and not t.tgisinternal
     and t.tgname not in ('repair_request_reports_no_update_delete', 'repair_request_reports_no_truncate');
  if v_bad is not null then
    raise exception 'repair_request_reports has unexpected triggers (%). Aborting without changes.', v_bad;
  end if;

  -- No grants to PUBLIC or to roles other than the owner and the Supabase service roles (anon/authenticated are revoked below).
  select pg_catalog.string_agg(coalesce(r.rolname::text, 'PUBLIC'), ', ') into v_bad
    from pg_catalog.pg_class c
    cross join lateral pg_catalog.aclexplode(c.relacl) x
    left join pg_catalog.pg_roles r on r.oid = x.grantee
   where c.oid = v_rel and x.grantee <> c.relowner
     and coalesce(r.rolname::text, 'PUBLIC') not in ('postgres', 'supabase_admin', 'service_role', 'anon', 'authenticated');
  if v_bad is not null then
    raise exception 'repair_request_reports has grants to unexpected roles (%). Aborting without changes.', v_bad;
  end if;
end
$$;

-- 2a. Text helper: trims whitespace and invisible characters at both ends and returns NULL when nothing visible is
--     left. Besides [[:space:]] (locale dependent) the class lists explicitly: NEL, NBSP, soft hyphen, Arabic letter mark
--     U+061C, Hangul fillers, Ogham space, Mongolian vowel separator U+180E, U+2000-U+200F (spaces, zero-width space /
--     non-joiner / joiner, LRM, RLM), U+2028-U+202F (line/paragraph separators, bidi embeddings, narrow NBSP),
--     U+205F-U+2064 (medium space, WORD JOINER U+2060, invisible operators), U+2066-U+2069 (bidi isolates), braille
--     blank, ideographic space, U+3164, BOM and halfwidth Hangul filler. A zero-width non-joiner INSIDE a Persian word is
--     kept (only the ends are trimmed). Used by the CHECK constraints and by tech_submit_report.
create or replace function public.repair_report_text(p_value text)
returns text
language sql
immutable
parallel safe
set search_path to ''
as $function$
  select nullif(
    pg_catalog.regexp_replace(
      p_value,
      '^[[:space:]\u0085\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u2066-\u2069\u2800\u3000\u3164\ufeff\uffa0]+|[[:space:]\u0085\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u2066-\u2069\u2800\u3000\u3164\ufeff\uffa0]+$',
      '', 'g'),
    '')
$function$;

revoke all on function public.repair_report_text(text) from public, anon, authenticated;

-- 2b. The reports table (append-only).
create table if not exists public.repair_request_reports (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.repair_requests (id) on delete restrict,
  technician_id uuid not null references public.staff_profiles (user_id) on delete restrict,
  -- The assignment event that made this technician responsible (null only for assignments made by hand in SQL).
  assignment_event_id uuid references public.repair_request_assignment_events (id) on delete restrict,
  report_no integer not null check (report_no >= 1),
  kind text not null check (kind in ('report', 'supplement')),
  parent_report_id uuid,
  -- 'report' when this row is a supplement, so the composite foreign key below can only ever match an ORIGINAL report.
  parent_kind text generated always as (case when kind = 'supplement' then 'report' end) stored,
  client_token uuid not null,
  contact_result text
    check (contact_result is null or contact_result in
      ('reached', 'no_answer', 'busy', 'wrong_number', 'rescheduled', 'refused')),
  customer_description text
    check (customer_description is null
           or (public.repair_report_text(customer_description) is not null
               and char_length(customer_description) <= 1000)),
  diagnosis text
    check (diagnosis is null
           or (public.repair_report_text(diagnosis) is not null and char_length(diagnosis) <= 2000)),
  actions_taken text
    check (actions_taken is null
           or (public.repair_report_text(actions_taken) is not null and char_length(actions_taken) <= 2000)),
  parts_needed jsonb not null default '[]'::jsonb
    check (jsonb_typeof(parts_needed) = 'array' and jsonb_array_length(parts_needed) <= 20),
  time_spent_minutes integer
    check (time_spent_minutes is null or time_spent_minutes between 0 and 1440),
  recommendation text
    check (recommendation is null or recommendation in
      ('continue_visit', 'needs_part', 'needs_quote', 'completed_on_site', 'cannot_repair',
       'customer_unreachable', 'other')),
  request_status_at_report text not null
    check (request_status_at_report in ('new', 'contacted', 'in_progress', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),

  constraint repair_request_reports_report_no_key unique (request_id, report_no),
  -- Idempotency scope: same technician AND same request.
  constraint repair_request_reports_token_key unique (technician_id, request_id, client_token),
  constraint repair_request_reports_parent_target_key unique (id, request_id, technician_id, kind),
  constraint repair_request_reports_kind_parent check (
    (kind = 'report' and parent_report_id is null) or (kind = 'supplement' and parent_report_id is not null)),
  -- A supplement must point at an ORIGINAL report of the SAME request written by the SAME technician.
  constraint repair_request_reports_parent_fk foreign key (parent_report_id, request_id, technician_id, parent_kind)
    references public.repair_request_reports (id, request_id, technician_id, kind) on delete restrict,
  constraint repair_request_reports_has_content check (
    contact_result is not null or diagnosis is not null or actions_taken is not null
    or jsonb_array_length(parts_needed) > 0)
);

create index if not exists repair_request_reports_technician_idx
  on public.repair_request_reports (technician_id, created_at desc);

-- 3. Append-only guard: refuses ordinary UPDATE, DELETE and TRUNCATE statements (also TRUNCATE ... CASCADE reaching this
--    table), whichever role issues them, service_role included. It does NOT stop the table owner or a superuser, who can
--    disable or drop the trigger (ALTER TABLE ... DISABLE TRIGGER, DROP TABLE) or bypass it with
--    session_replication_role = replica.
create or replace function public.repair_request_reports_block_change()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  raise exception 'reports_append_only' using errcode = '42501';
end
$function$;

drop trigger if exists repair_request_reports_no_update_delete on public.repair_request_reports;
create trigger repair_request_reports_no_update_delete
  before update or delete on public.repair_request_reports
  for each row execute function public.repair_request_reports_block_change();

drop trigger if exists repair_request_reports_no_truncate on public.repair_request_reports;
create trigger repair_request_reports_no_truncate
  before truncate on public.repair_request_reports
  for each statement execute function public.repair_request_reports_block_change();

alter table public.repair_request_reports enable row level security;
revoke all on table public.repair_request_reports from anon, authenticated;

-- 4. Technician gate: ACTIVE staff profile with role 'technician'. Not callable by clients directly.
create or replace function public.tech_require_technician()
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_found uuid;
begin
  select sp.user_id
    into v_found
    from public.staff_profiles sp
   where sp.user_id = v_uid
     and sp.is_active
     and sp.role = 'technician';

  if v_found is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return v_found;
end
$function$;

-- 5. My requests: the caller's open assignments (scope 'open') or his history (scope 'history').
--    History = every request he is or was assigned to (current assignment or an assignment event naming him) or wrote
--    a report on, EXCEPT his current open assignments. Never returns a phone number. The customer name and the problem
--    preview are returned only for an OPEN request assigned to the caller; otherwise they are NULL, so a former
--    technician only learns appliance, brand, status and dates.
create or replace function public.tech_list_my_requests(
  p_scope text default 'open',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  created_at timestamptz,
  assigned_at timestamptz,
  appliance text,
  brand text,
  status text,
  customer_name text,
  problem_preview text,
  report_count bigint,
  last_report_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  v_uid := public.tech_require_technician();

  if p_scope is null or p_scope not in ('open', 'history') then
    raise exception 'invalid_scope' using errcode = '22023';
  end if;

  return query
    select r.id,
           r.created_at,
           coalesce(a.assigned_at, ev.last_assigned_at),
           r.appliance,
           r.brand,
           r.status,
           case when a.technician_id is not null and r.status not in ('completed', 'cancelled')
                then r.name end,
           case when a.technician_id is not null and r.status not in ('completed', 'cancelled')
                then pg_catalog.left(pg_catalog.regexp_replace(r.problem, '\s+', ' ', 'g'), 120) end,
           (select pg_catalog.count(*) from public.repair_request_reports x
             where x.request_id = r.id and x.technician_id = v_uid),
           (select pg_catalog.max(x.created_at) from public.repair_request_reports x
             where x.request_id = r.id and x.technician_id = v_uid),
           pg_catalog.count(*) over ()
      from (select a0.request_id from public.repair_request_assignments a0 where a0.technician_id = v_uid
            union
            select e0.request_id from public.repair_request_assignment_events e0 where e0.to_technician_id = v_uid
            union
            select x0.request_id from public.repair_request_reports x0 where x0.technician_id = v_uid) c
      join public.repair_requests r on r.id = c.request_id
      left join public.repair_request_assignments a
        on a.request_id = r.id and a.technician_id = v_uid
      left join lateral (
        select pg_catalog.max(e.created_at) as last_assigned_at
          from public.repair_request_assignment_events e
         where e.request_id = r.id and e.to_technician_id = v_uid
      ) ev on true
     where case
             when p_scope = 'open' then
               a.technician_id is not null and r.status not in ('completed', 'cancelled')
             else
               not (a.technician_id is not null and r.status not in ('completed', 'cancelled'))
           end
     order by coalesce(a.assigned_at, ev.last_assigned_at, r.created_at) desc, r.id
     limit v_limit offset v_offset;
end
$function$;

-- 6. One request the caller may see: its CURRENT assignee, a technician who was assigned to it earlier (assignment
--    event), or one who wrote a report on it. Anything else returns ZERO rows (same as an unknown id). Name, phone and
--    the customer's problem text only for the current assignee of an open request; everyone else sees them as null.
create or replace function public.tech_get_my_request(p_request_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  name text,
  phone text,
  appliance text,
  brand text,
  status text,
  problem text,
  assigned_at timestamptz,
  is_current_assignee boolean,
  can_report boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid;
begin
  v_uid := public.tech_require_technician();

  return query
    select r.id,
           r.created_at,
           case when a.technician_id is not null and r.status not in ('completed', 'cancelled') then r.name end,
           case when a.technician_id is not null and r.status not in ('completed', 'cancelled') then r.phone end,
           r.appliance,
           r.brand,
           r.status,
           case when a.technician_id is not null and r.status not in ('completed', 'cancelled') then r.problem end,
           coalesce(a.assigned_at, ev.last_assigned_at),
           (a.technician_id is not null),
           (a.technician_id is not null and r.status not in ('completed', 'cancelled'))
      from public.repair_requests r
      left join public.repair_request_assignments a
        on a.request_id = r.id and a.technician_id = v_uid
      left join lateral (
        select pg_catalog.max(e.created_at) as last_assigned_at
          from public.repair_request_assignment_events e
         where e.request_id = r.id and e.to_technician_id = v_uid
      ) ev on true
     where r.id = p_request_id
       and (a.technician_id is not null
            or ev.last_assigned_at is not null
            or exists (select 1 from public.repair_request_reports x
                        where x.request_id = r.id and x.technician_id = v_uid));
end
$function$;

-- 7. Reports of one request. The current assignee sees all reports of the request (continuity); a former technician
--    only his own (none if he never wrote one). No author names or ids are returned, only an is_mine flag.
create or replace function public.tech_list_my_request_reports(p_request_id uuid)
returns table (
  id uuid,
  report_no integer,
  kind text,
  parent_report_id uuid,
  created_at timestamptz,
  is_mine boolean,
  contact_result text,
  customer_description text,
  diagnosis text,
  actions_taken text,
  parts_needed jsonb,
  time_spent_minutes integer,
  recommendation text
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid;
  v_current boolean;
begin
  v_uid := public.tech_require_technician();

  select exists (
    select 1 from public.repair_request_assignments a
     where a.request_id = p_request_id and a.technician_id = v_uid
  ) into v_current;

  return query
    select x.id, x.report_no, x.kind, x.parent_report_id, x.created_at,
           (x.technician_id = v_uid),
           x.contact_result, x.customer_description, x.diagnosis, x.actions_taken,
           x.parts_needed, x.time_spent_minutes, x.recommendation
      from public.repair_request_reports x
     where x.request_id = p_request_id
       and (v_current or x.technician_id = v_uid)
     order by x.report_no;
end
$function$;

-- 8. Submit a report (or a supplement to one of the caller's own reports).
create or replace function public.tech_submit_report(
  p_request_id uuid,
  p_client_token uuid,
  p_kind text,
  p_parent_report_id uuid default null,
  p_contact_result text default null,
  p_customer_description text default null,
  p_diagnosis text default null,
  p_actions_taken text default null,
  p_parts_needed jsonb default '[]'::jsonb,
  p_time_spent_minutes integer default null,
  p_recommendation text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid;
  v_status text;
  v_assigned uuid;
  v_existing uuid;
  v_event uuid;
  v_no integer;
  v_id uuid;
  v_contact text := public.repair_report_text(p_contact_result);
  v_customer text := public.repair_report_text(p_customer_description);
  v_diagnosis text := public.repair_report_text(p_diagnosis);
  v_actions text := public.repair_report_text(p_actions_taken);
  v_recommendation text := public.repair_report_text(p_recommendation);
  v_parts jsonb := '[]'::jsonb;
  v_item jsonb;
  v_name text;
  v_note text;
  v_qty integer;
begin
  v_uid := public.tech_require_technician();

  if p_request_id is null or p_client_token is null then
    raise exception 'invalid_report' using errcode = '22023';
  end if;

  -- (1) Unlocked checks, so a caller can neither lock nor probe a request that is not his.
  --     a) Idempotent retry: same technician + same request + same token returns the stored report id, even if the
  --        request was reassigned or closed since (it is the caller's own report).
  select x.id into v_existing
    from public.repair_request_reports x
   where x.technician_id = v_uid and x.request_id = p_request_id and x.client_token = p_client_token;
  if found then
    return v_existing;
  end if;

  --     b) Ownership: a foreign, unassigned or unknown request all look the same.
  select a.technician_id into v_assigned
    from public.repair_request_assignments a
   where a.request_id = p_request_id;

  if v_assigned is distinct from v_uid then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  -- (2) Same single-row lock, taken first, as admin_assign_technician and admin_change_request_status: serialises this
  --     report with any reassignment or status change of the same request. No other lock is held at this point, so the
  --     lock order cannot invert against those functions.
  select r.status into v_status
    from public.repair_requests r
   where r.id = p_request_id
     for update;

  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  -- (3) Re-check under the lock: the assignment may have changed (or the same token may have been stored by a
  --     concurrent call) between the unlocked checks and the lock.
  select x.id into v_existing
    from public.repair_request_reports x
   where x.technician_id = v_uid and x.request_id = p_request_id and x.client_token = p_client_token;
  if found then
    return v_existing;
  end if;

  select a.technician_id into v_assigned
    from public.repair_request_assignments a
   where a.request_id = p_request_id;

  if v_assigned is distinct from v_uid then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  if v_status in ('completed', 'cancelled') then
    raise exception 'request_closed' using errcode = '22023';
  end if;

  -- Kind and parent.
  if p_kind is null or p_kind not in ('report', 'supplement') then
    raise exception 'invalid_report' using errcode = '22023';
  end if;
  if (p_kind = 'report' and p_parent_report_id is not null)
     or (p_kind = 'supplement' and p_parent_report_id is null) then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;
  if p_kind = 'supplement' and not exists (
    select 1 from public.repair_request_reports x
     where x.id = p_parent_report_id and x.request_id = p_request_id
       and x.technician_id = v_uid and x.kind = 'report'
  ) then
    raise exception 'invalid_parent' using errcode = '22023';
  end if;

  -- Field validation (the table CHECKs repeat these as a second line of defence).
  if v_contact is not null and v_contact not in
       ('reached', 'no_answer', 'busy', 'wrong_number', 'rescheduled', 'refused') then
    raise exception 'invalid_report' using errcode = '22023';
  end if;
  if v_recommendation is not null and v_recommendation not in
       ('continue_visit', 'needs_part', 'needs_quote', 'completed_on_site', 'cannot_repair',
        'customer_unreachable', 'other') then
    raise exception 'invalid_report' using errcode = '22023';
  end if;
  if (v_customer is not null and pg_catalog.char_length(v_customer) > 1000)
     or (v_diagnosis is not null and pg_catalog.char_length(v_diagnosis) > 2000)
     or (v_actions is not null and pg_catalog.char_length(v_actions) > 2000)
     or (p_time_spent_minutes is not null and (p_time_spent_minutes < 0 or p_time_spent_minutes > 1440)) then
    raise exception 'invalid_report' using errcode = '22023';
  end if;

  -- Parts: array of at most 20 objects {name (1..100), qty (1..99), note? (1..200)}; nothing else is stored.
  if p_parts_needed is not null and p_parts_needed <> '[]'::jsonb then
    if pg_catalog.jsonb_typeof(p_parts_needed) <> 'array' or pg_catalog.jsonb_array_length(p_parts_needed) > 20 then
      raise exception 'invalid_report' using errcode = '22023';
    end if;
    for v_item in select value from pg_catalog.jsonb_array_elements(p_parts_needed) loop
      if pg_catalog.jsonb_typeof(v_item) <> 'object'
         or pg_catalog.jsonb_typeof(v_item -> 'name') is distinct from 'string'
         or pg_catalog.jsonb_typeof(v_item -> 'qty') is distinct from 'number'
         or exists (select 1 from pg_catalog.jsonb_object_keys(v_item) k where k not in ('name', 'qty', 'note')) then
        raise exception 'invalid_report' using errcode = '22023';
      end if;
      v_name := public.repair_report_text(v_item ->> 'name');
      if v_name is null or pg_catalog.char_length(v_name) > 100 or (v_item ->> 'qty') !~ '^[0-9]{1,2}$' then
        raise exception 'invalid_report' using errcode = '22023';
      end if;
      v_qty := (v_item ->> 'qty')::integer;
      if v_qty not between 1 and 99 then
        raise exception 'invalid_report' using errcode = '22023';
      end if;
      v_note := null;
      if v_item ? 'note' then
        if pg_catalog.jsonb_typeof(v_item -> 'note') is distinct from 'string' then
          raise exception 'invalid_report' using errcode = '22023';
        end if;
        v_note := public.repair_report_text(v_item ->> 'note');
        if v_note is not null and pg_catalog.char_length(v_note) > 200 then
          raise exception 'invalid_report' using errcode = '22023';
        end if;
      end if;
      v_parts := v_parts || pg_catalog.jsonb_build_array(
        case when v_note is null
             then pg_catalog.jsonb_build_object('name', v_name, 'qty', v_qty)
             else pg_catalog.jsonb_build_object('name', v_name, 'qty', v_qty, 'note', v_note) end);
    end loop;
  end if;

  if v_contact is null and v_diagnosis is null and v_actions is null
     and pg_catalog.jsonb_array_length(v_parts) = 0 then
    raise exception 'invalid_report' using errcode = '22023';
  end if;

  -- Flood guard: at most 20 reports per technician per request per 24 hours.
  if (select pg_catalog.count(*) from public.repair_request_reports x
       where x.technician_id = v_uid and x.request_id = p_request_id
         and x.created_at > pg_catalog.now() - interval '24 hours') >= 20 then
    raise exception 'rate_limited' using errcode = '22023';
  end if;

  select e.id into v_event
    from public.repair_request_assignment_events e
   where e.request_id = p_request_id and e.to_technician_id = v_uid
   order by e.created_at desc, e.id
   limit 1;

  -- Safe without a race: the request row is locked above.
  select coalesce(pg_catalog.max(x.report_no), 0) + 1 into v_no
    from public.repair_request_reports x
   where x.request_id = p_request_id;

  insert into public.repair_request_reports (
    request_id, technician_id, assignment_event_id, report_no, kind, parent_report_id, client_token,
    contact_result, customer_description, diagnosis, actions_taken, parts_needed,
    time_spent_minutes, recommendation, request_status_at_report
  ) values (
    p_request_id, v_uid, v_event, v_no, p_kind, p_parent_report_id, p_client_token,
    v_contact, v_customer, v_diagnosis, v_actions, v_parts,
    p_time_spent_minutes, v_recommendation, v_status
  )
  returning id into v_id;

  return v_id;
end
$function$;

-- 9. Read access for managers and operators (new function; no admin_* function is changed).
create or replace function public.admin_list_request_reports(p_request_id uuid)
returns table (
  id uuid,
  report_no integer,
  kind text,
  parent_report_id uuid,
  created_at timestamptz,
  technician_id uuid,
  technician_name text,
  assignment_event_id uuid,
  request_status_at_report text,
  contact_result text,
  customer_description text,
  diagnosis text,
  actions_taken text,
  parts_needed jsonb,
  time_spent_minutes integer,
  recommendation text
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.admin_require_staff();

  return query
    select x.id, x.report_no, x.kind, x.parent_report_id, x.created_at, x.technician_id, t.full_name,
           x.assignment_event_id, x.request_status_at_report, x.contact_result, x.customer_description,
           x.diagnosis, x.actions_taken, x.parts_needed, x.time_spent_minutes, x.recommendation
      from public.repair_request_reports x
      left join public.staff_profiles t on t.user_id = x.technician_id
     where x.request_id = p_request_id
     order by x.report_no;
end
$function$;

-- 10. Permissions: authenticated only; the role check inside each function does the real work.
revoke all on function public.tech_require_technician() from public, anon, authenticated;
revoke all on function public.tech_list_my_requests(text, integer, integer) from public, anon, authenticated;
revoke all on function public.tech_get_my_request(uuid) from public, anon, authenticated;
revoke all on function public.tech_list_my_request_reports(uuid) from public, anon, authenticated;
revoke all on function public.tech_submit_report(uuid, uuid, text, uuid, text, text, text, text, jsonb, integer, text) from public, anon, authenticated;
revoke all on function public.admin_list_request_reports(uuid) from public, anon, authenticated;
revoke all on function public.repair_request_reports_block_change() from public, anon, authenticated;

grant execute on function public.tech_list_my_requests(text, integer, integer) to authenticated;
grant execute on function public.tech_get_my_request(uuid) to authenticated;
grant execute on function public.tech_list_my_request_reports(uuid) to authenticated;
grant execute on function public.tech_submit_report(uuid, uuid, text, uuid, text, text, text, text, jsonb, integer, text) to authenticated;
grant execute on function public.admin_list_request_reports(uuid) to authenticated;

commit;

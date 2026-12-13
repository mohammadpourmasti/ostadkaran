-- PRODUCTION READ-ONLY CHECK. Only SELECTs; changes nothing. Safe to run in the Supabase SQL editor.
-- Run the whole file (or each block) and send back ALL result rows.
-- Expected (per supabase/admin-dashboard-setup.md): migrations 01-11 applied, migration 12 (technician_reports) NOT applied.

-- A. Tables: existence, RLS, row counts. Expect 9 rows present (all but repair_request_reports); reports = MISSING.
select t.name as table_name,
       case when c.oid is null then 'MISSING' else 'present' end as state,
       coalesce(c.relrowsecurity::text, '-') as rls_enabled,
       case t.name
         when 'repair_requests' then (select count(*) from public.repair_requests)::text
         when 'staff_profiles' then (select count(*) from public.staff_profiles)::text
         when 'error_codes' then (select count(*) from public.error_codes)::text
         else '' end as rows_info
from (values ('repair_requests'),('error_codes'),('staff_profiles'),('repair_request_notes'),
             ('repair_request_assignments'),('repair_request_assignment_events'),
             ('technician_profiles'),('technician_specialties'),('sms_outbox'),
             ('repair_request_reports')) t(name)
left join pg_class c on c.oid = to_regclass('public.' || t.name)
order by (c.oid is null), t.name;

-- B. Functions: expect the first 24 present and the last 8 (tech_*, admin_list_request_reports, repair_report_text,
--    repair_request_reports_block_change) MISSING. security_definer true for admin_*; false for insert_repair_request_limited
--    and staff_profiles_touch_updated_at. anon_exec must be false for every admin_* function.
select f.name as function_name,
       case when p.oid is null then 'MISSING' else 'present' end as state,
       p.prosecdef as security_definer,
       p.proconfig as config,
       case when p.oid is null then null else has_function_privilege('anon', p.oid, 'execute') end as anon_exec,
       case when p.oid is null then null else has_function_privilege('authenticated', p.oid, 'execute') end as auth_exec,
       case when p.oid is null then null else has_function_privilege('service_role', p.oid, 'execute') end as service_exec
from (values ('admin_add_request_note'),('admin_assign_technician'),('admin_change_request_status'),
             ('admin_create_technician'),('admin_get_repair_request'),('admin_get_request_assignment'),
             ('admin_get_technician'),('admin_list_assignment_events'),('admin_list_repair_requests'),
             ('admin_list_repair_requests_v2'),('admin_list_request_notes'),('admin_list_technician_staff'),
             ('admin_list_technicians'),('admin_list_technicians_v2'),('admin_recent_activity'),
             ('admin_repair_request_report'),('admin_repair_request_stats'),('admin_report_export_rows'),
             ('admin_require_manager'),('admin_require_staff'),('admin_set_technician_active'),
             ('admin_update_technician'),('insert_repair_request_limited'),('staff_profiles_touch_updated_at'),
             ('tech_require_technician'),('tech_list_my_requests'),('tech_get_my_request'),
             ('tech_list_my_request_reports'),('tech_submit_report'),('admin_list_request_reports'),
             ('repair_report_text'),('repair_request_reports_block_change')) f(name)
left join pg_proc p on p.pronamespace = 'public'::regnamespace and p.proname = f.name
order by (p.oid is null), f.name;

-- C. Unexpected extra public functions (expect 0 rows).
select p.oid::regprocedure as unexpected_function
from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  and (p.proname like 'admin\_%' or p.proname like 'tech\_%' or p.proname like 'repair\_%' or p.proname like 'staff\_%'
       or p.proname like 'insert\_repair%')
  and p.proname not in ('admin_add_request_note','admin_assign_technician','admin_change_request_status',
      'admin_create_technician','admin_get_repair_request','admin_get_request_assignment','admin_get_technician',
      'admin_list_assignment_events','admin_list_repair_requests','admin_list_repair_requests_v2',
      'admin_list_request_notes','admin_list_technician_staff','admin_list_technicians','admin_list_technicians_v2',
      'admin_recent_activity','admin_repair_request_report','admin_repair_request_stats','admin_report_export_rows',
      'admin_require_manager','admin_require_staff','admin_set_technician_active','admin_update_technician',
      'insert_repair_request_limited','staff_profiles_touch_updated_at');

-- D. Anon/authenticated table grants on admin tables (expect: staff_profiles authenticated SELECT columns only; nothing else).
select table_name, grantee, privilege_type, count(*) as n
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon','authenticated','PUBLIC')
  and table_name in ('repair_requests','staff_profiles','repair_request_notes','repair_request_assignments',
                     'repair_request_assignment_events','technician_profiles','technician_specialties','sms_outbox',
                     'repair_request_reports','error_codes')
group by 1,2,3 order by 1,2,3;

-- E. Migration 12 prerequisites, exactly as its own pre-check tests them. One row per check; expect ok = true on all 6.
select check_name, found, expected, (found = expected) as ok
from (
  select 'table repair_requests: 8 required columns' as check_name, count(*)::int as found, 8 as expected
  from information_schema.columns
  where table_schema = 'public' and table_name = 'repair_requests'
    and (column_name, data_type) in (('id','uuid'),('status','text'),('name','text'),('phone','text'),
        ('appliance','text'),('brand','text'),('problem','text'),('created_at','timestamp with time zone'))
  union all
  select 'table repair_request_assignments: 3 required columns', count(*)::int, 3
  from information_schema.columns
  where table_schema = 'public' and table_name = 'repair_request_assignments'
    and (column_name, data_type) in (('request_id','uuid'),('technician_id','uuid'),('assigned_at','timestamp with time zone'))
  union all
  select 'table repair_request_assignment_events: 4 required columns', count(*)::int, 4
  from information_schema.columns
  where table_schema = 'public' and table_name = 'repair_request_assignment_events'
    and (column_name, data_type) in (('id','uuid'),('request_id','uuid'),('to_technician_id','uuid'),('created_at','timestamp with time zone'))
  union all
  select 'table staff_profiles: 4 required columns', count(*)::int, 4
  from information_schema.columns
  where table_schema = 'public' and table_name = 'staff_profiles'
    and (column_name, data_type) in (('user_id','uuid'),('full_name','text'),('role','text'),('is_active','boolean'))
  union all
  select 'function admin_require_staff() exists', (to_regprocedure('public.admin_require_staff()') is not null)::int, 1
  union all
  select 'table repair_request_reports absent (fresh install)', (to_regclass('public.repair_request_reports') is null)::int, 1
) c
order by 1;

-- E2. Actual columns of the 4 prerequisite tables (for manual comparison if any check above is false).
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in ('repair_requests','repair_request_assignments','repair_request_assignment_events','staff_profiles')
order by table_name, ordinal_position;

-- F. Staff and data snapshot (record these numbers; they must be identical after any later change).
select (select count(*) from public.repair_requests) as repair_requests,
       (select max(created_at) from public.repair_requests) as newest_request,
       (select count(*) from public.staff_profiles where role = 'manager' and is_active) as active_managers,
       (select count(*) from public.staff_profiles where role = 'technician' and is_active) as active_technicians,
       (select count(*) from public.repair_request_assignments) as assignments,
       (select count(*) from public.repair_request_notes) as notes,
       (select count(*) from public.sms_outbox) as sms_outbox;

-- G. Triggers on public tables (expect staff_profiles_touch_updated_at and the notes/assignment guards; no *_reports triggers).
select c.relname as table_name, t.tgname, t.tgenabled
from pg_trigger t join pg_class c on c.oid = t.tgrelid
where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
order by 1, 2;

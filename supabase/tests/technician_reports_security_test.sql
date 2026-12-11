-- Security / behaviour test for 20261118120000_technician_reports.sql
--
-- Run it on a LOCAL throwaway database or on a separate Supabase TEST project that has ALL migrations in
-- supabase/migrations applied. NEVER run it on production.
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/technician_reports_security_test.sql
--
-- The whole script runs in ONE transaction that ends with ROLLBACK, so the fake users, requests, assignments and
-- reports (and the helper schema "tt") never survive, even though reports are append-only. A failed check raises an
-- error, which also aborts (and therefore rolls back) the transaction. Output: one NOTICE "PASS : ..." / "FAIL : ..."
-- per check, a summary table, and a final "no residue" line.
--   Consequences of the single transaction: now() is constant (all rows get the same created_at) and the script must
--   be run by a role that can insert into auth.users and SET ROLE (postgres / the SQL editor).
-- Requires the roles anon / authenticated / service_role and auth.uid() (a local shim: supabase/tests/local-shim.sql).

begin;

create schema if not exists tt;
drop table if exists tt.results;
create table tt.results (name text, ok boolean, detail text);
grant usage on schema tt to public;

create or replace function tt.check(p_name text, p_ok boolean, p_detail text default null) returns void
language plpgsql security definer as $$ begin
  insert into tt.results values (p_name, coalesce(p_ok, false), p_detail);
  raise notice '% : %', case when coalesce(p_ok, false) then 'PASS' else 'FAIL' end, p_name || coalesce(' [' || p_detail || ']', '');
end $$;

create or replace function tt.as_user(p_uid uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  execute 'reset role';
  execute 'set role authenticated';
end $$;

create or replace function tt.as_anon() returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', '', false);
  execute 'reset role';
  execute 'set role anon';
end $$;

create or replace function tt.as_super() returns void language plpgsql as $$ begin
  execute 'reset role';
end $$;

-- Runs p_sql and expects an error whose message contains p_expected (several accepted texts: separate with '|').
create or replace function tt.expect_error(p_name text, p_sql text, p_expected text) returns void
language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    perform tt.check(p_name, false, 'no error raised');
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform tt.check(p_name, exists (select 1 from unnest(string_to_array(p_expected, '|')) w where position(w in v_msg) > 0),
                     'got: ' || left(v_msg, 80));
  end;
end $$;

create or replace function tt.scalar(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v; end $$;

-- ---------------------------------------------------------------- T0: referenced objects exist
-- Every table and function this script touches, checked against supabase/migrations (see the list in the migration
-- headers): a missing one means a migration was not applied to this database.
do $$
declare v_missing text;
begin
  select string_agg(n, ', ') into v_missing from (
    select n from unnest(array[
      'public.repair_requests', 'public.staff_profiles', 'public.repair_request_notes',
      'public.repair_request_assignments', 'public.repair_request_assignment_events',
      'public.technician_profiles', 'public.technician_specialties', 'public.repair_request_reports',
      'auth.users']) n where to_regclass(n) is null
    union all
    select n from unnest(array[
      'public.admin_require_staff()', 'public.admin_assign_technician(uuid,uuid,text)',
      'public.admin_change_request_status(uuid,text,text,text)', 'public.admin_list_technicians(boolean)',
      'public.admin_get_technician(uuid)', 'public.admin_list_request_reports(uuid)',
      'public.tech_require_technician()', 'public.tech_list_my_requests(text,integer,integer)',
      'public.tech_get_my_request(uuid)', 'public.tech_list_my_request_reports(uuid)',
      'public.tech_submit_report(uuid,uuid,text,uuid,text,text,text,text,jsonb,integer,text)',
      'public.repair_report_text(text)', 'public.repair_request_reports_block_change()',
      'auth.uid()']) n where to_regprocedure(n) is null
  ) m;
  perform tt.check('T0 every table and function referenced by this test exists (migrations applied)',
                   v_missing is null, v_missing);
  if v_missing is not null then raise exception 'MISSING OBJECTS: %', v_missing; end if;
end $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
do $$
declare
  u_mgr uuid := '00000000-0000-0000-0000-0000000000a1';
  u_op uuid := '00000000-0000-0000-0000-0000000000a2';
  u_a uuid := '00000000-0000-0000-0000-0000000000b1';
  u_b uuid := '00000000-0000-0000-0000-0000000000b2';
  u_x uuid := '00000000-0000-0000-0000-0000000000b3';
begin
  perform tt.as_super();
  insert into auth.users (id, email) values
    (u_mgr, 'mgr@test.invalid'), (u_op, 'op@test.invalid'), (u_a, 'a@test.invalid'), (u_b, 'b@test.invalid'), (u_x, 'x@test.invalid');
  insert into public.staff_profiles (user_id, full_name, role, is_active) values
    (u_mgr, 'Manager', 'manager', true), (u_op, 'Operator', 'operator', true),
    (u_a, 'Tech A', 'technician', true), (u_b, 'Tech B', 'technician', true),
    (u_x, 'Tech X', 'technician', true);
  insert into public.repair_requests (id, name, phone, appliance, problem, brand, status) values
    ('10000000-0000-0000-0000-000000000001', 'Customer One', '09120000001', 'washing-machine', 'water does not drain at all', 'Bosch', 'new'),
    ('10000000-0000-0000-0000-000000000002', 'Customer Two', '09120000002', 'refrigerator', 'fridge is not cooling at all', 'LG', 'new'),
    ('10000000-0000-0000-0000-000000000003', 'Customer Three', '09120000003', 'dishwasher', 'dishwasher stops mid cycle', null, 'new'),
    ('10000000-0000-0000-0000-000000000004', 'Customer Four', '09120000004', 'washing-machine', 'door lock error keeps showing', null, 'new'),
    ('10000000-0000-0000-0000-000000000005', 'Customer Five', '09120000005', 'television', 'screen flickers all the time', null, 'new'),
    ('10000000-0000-0000-0000-000000000006', 'Customer Six', '09120000006', 'stove', 'burner does not light at all', null, 'new'),
    ('10000000-0000-0000-0000-000000000007', 'Customer Seven', '09120000007', 'stove', 'gas smell near the oven door', 'Snowa', 'new'),
    ('10000000-0000-0000-0000-000000000008', 'Customer Eight', '09120000008', 'television', 'no picture only sound is heard', null, 'new');
end $$;

-- Assignments go through the real admin function (as manager) so events are written exactly like production.
select tt.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b2');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000b1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000b1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000b2');
-- r7: A first, then X (A is a FORMER assignee without any report). r8: X first, then nobody.
select public.admin_assign_technician('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000b1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000b3');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000b3');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000008', null);
select public.admin_change_request_status('10000000-0000-0000-0000-000000000004', 'new', 'completed', null);
select public.admin_change_request_status('10000000-0000-0000-0000-000000000006', 'new', 'cancelled', 'test');
select tt.as_super();

create temp table before_state as
  select (select string_agg(id::text || status, ',' order by id) from public.repair_requests) as statuses,
         (select string_agg(request_id::text || technician_id::text, ',' order by request_id) from public.repair_request_assignments) as assigns,
         (select count(*) from public.repair_request_notes) as notes;

-- ---------------------------------------------------------------- A: technician A, own request (r1)
select tt.as_user('00000000-0000-0000-0000-0000000000b1');

select tt.check('A1 open list shows only own open requests (r1, r5)',
  (select count(*) = 2 and bool_and(id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005'))
     from public.tech_list_my_requests('open')));
select tt.check('A2 list never exposes a phone column',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.proname = 'tech_list_my_requests'
                 and pg_get_function_result(p.oid) ilike '%phone%'));
select tt.check('A3 detail of own open request has name + phone + can_report',
  (select name = 'Customer One' and phone = '09120000001' and can_report and is_current_assignee
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')));
select tt.check('A3b current assignee of an open request sees the problem text and the preview',
  (select problem = 'water does not drain at all' from public.tech_get_my_request('10000000-0000-0000-0000-000000000001'))
  and (select problem_preview = 'water does not drain at all' from public.tech_list_my_requests('open')
        where id = '10000000-0000-0000-0000-000000000001'));
select tt.check('A4 detail of ANOTHER technician''s request returns zero rows',
  not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000002')));
select tt.check('A5 detail of an unknown id returns zero rows (same as foreign)',
  not exists (select 1 from public.tech_get_my_request('99999999-0000-0000-0000-000000000000')));
select tt.check('A6 detail of an unassigned request returns zero rows',
  not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000003')));

-- submit + idempotency
select set_config('tt.rep1', public.tech_submit_report('10000000-0000-0000-0000-000000000001',
  'c0000000-0000-0000-0000-000000000001', 'report', null, 'reached', 'drain noise', 'pump blocked', 'cleaned filter',
  '[{"name":"pump","qty":1,"note":"OEM"}]', 45, 'needs_part')::text, false);
select tt.check('B1 report stored', (select count(*) = 1 from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.check('B2 same token replays the same id (idempotent)',
  public.tech_submit_report('10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'report',
    null, 'reached', 'drain noise', 'pump blocked') = current_setting('tt.rep1')::uuid);
select tt.check('B3 replay did not add a row',
  (select count(*) = 1 from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.check('B4 same token on ANOTHER request creates a separate report (token scoped to technician+request)',
  public.tech_submit_report('10000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-000000000001', 'report',
    null, 'no_answer') <> current_setting('tt.rep1')::uuid);

-- ownership / closed
select tt.expect_error('C1 report on another technician''s request -> request_not_found',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000009','report',null,'reached')$q$, 'request_not_found');
select tt.expect_error('C2 report on an unknown request -> request_not_found (same error)',
  $q$select public.tech_submit_report('99999999-0000-0000-0000-000000000000','c0000000-0000-0000-0000-000000000009','report',null,'reached')$q$, 'request_not_found');
select tt.expect_error('C3 report on an unassigned request -> request_not_found',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000009','report',null,'reached')$q$, 'request_not_found');
select tt.expect_error('C4 report on own COMPLETED request -> request_closed',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000009','report',null,'reached')$q$, 'request_closed');
select tt.expect_error('C5 report on another technician''s CANCELLED request -> request_not_found (closed state not leaked)',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000006','c0000000-0000-0000-0000-000000000009','report',null,'reached')$q$, 'request_not_found');

-- supplements
select set_config('tt.sup1', public.tech_submit_report('10000000-0000-0000-0000-000000000001',
  'c0000000-0000-0000-0000-000000000002', 'supplement', current_setting('tt.rep1')::uuid, null, null, 'also worn belt')::text, false);
select tt.check('D1 supplement to own original report stored with report_no 2',
  (select report_no = 2 and kind = 'supplement' and parent_report_id = current_setting('tt.rep1')::uuid
     from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001') where id = current_setting('tt.sup1')::uuid));
select tt.expect_error('D2 supplement to a supplement -> invalid_parent',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003','supplement',%L,null,null,'x')$q$, current_setting('tt.sup1')), 'invalid_parent');
select tt.expect_error('D3 supplement without parent -> invalid_parent',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003','supplement',null,null,null,'x')$q$, 'invalid_parent');
select tt.expect_error('D4 report with a parent -> invalid_parent',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003','report',%L,'reached')$q$, current_setting('tt.rep1')), 'invalid_parent');
select tt.expect_error('D5 supplement parent from ANOTHER request -> invalid_parent',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-000000000003','supplement',%L,null,null,'x')$q$, current_setting('tt.rep1')), 'invalid_parent');

-- validation
select tt.expect_error('E1 empty content -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e1','report',null,null,'only customer words')$q$, 'invalid_report');
select tt.expect_error('E2 bad contact_result -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e2','report',null,'weird')$q$, 'invalid_report');
select tt.expect_error('E3 negative time -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e3','report',null,'reached',null,null,null,'[]',-1)$q$, 'invalid_report');
select tt.expect_error('E4 time > 1440 -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e4','report',null,'reached',null,null,null,'[]',1441)$q$, 'invalid_report');
select tt.expect_error('E5 parts qty 0 -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e5','report',null,'reached',null,null,null,'[{"name":"x","qty":0}]')$q$, 'invalid_report');
select tt.expect_error('E6 parts with an extra key -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e6','report',null,'reached',null,null,null,'[{"name":"x","qty":1,"price":5}]')$q$, 'invalid_report');
select tt.expect_error('E7 parts not an array -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e7','report',null,'reached',null,null,null,'{"name":"x"}')$q$, 'invalid_report');
select tt.expect_error('E8 21 parts -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e8','report',null,'reached',null,null,null,(select jsonb_agg(jsonb_build_object('name','p'||g,'qty',1)) from generate_series(1,21) g))$q$, 'invalid_report');
select tt.expect_error('E9 diagnosis > 2000 chars -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000e9','report',null,null,null,repeat('x',2001))$q$, 'invalid_report');

select tt.expect_error('E10 diagnosis of only newline/tab/space -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f1','report',null,null,null,E'\n\t  ')$q$, 'invalid_report');
select tt.expect_error('E11 actions_taken of only CR/LF/VT/FF -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f2','report',null,null,null,null,E'\r\n\v\f')$q$, 'invalid_report');
select tt.expect_error('E12 diagnosis of only NBSP / zero-width space / BOM -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f3','report',null,null,null,E'\u00a0\u200b\ufeff')$q$, 'invalid_report');
select tt.expect_error('E13 contact_result of only whitespace and nothing else -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f4','report',null,E'\t')$q$, 'invalid_report');
select tt.expect_error('E14 customer_description alone (even with real text) is not enough content -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f5','report',null,null,'customer says it leaks')$q$, 'invalid_report');
select tt.expect_error('E15 whitespace-only part name -> invalid_report',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f6','report',null,'reached',null,null,null,'[{"name":"   \t","qty":1}]')$q$, 'invalid_report');
select tt.expect_error('E16 supplement with whitespace-only content -> invalid_report',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000f7','supplement',%L,null,null,E'\n ')$q$, current_setting('tt.rep1')), 'invalid_report');
select set_config('tt.e17', public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000f8','report',null,'reached',E' \n ',E'\t trimmed diagnosis \n',E'\n')::text, false);
select tt.check('E17 whitespace-only optional fields are stored as NULL, real text is trimmed',
  (select diagnosis = 'trimmed diagnosis' and customer_description is null and actions_taken is null
     from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005') where id = current_setting('tt.e17')::uuid));
select set_config('tt.e18', public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000f9','report',null,null,null,null,null,'[{"name":"  valve ","qty":2,"note":" OEM\n"}]')::text, false);
select tt.check('E18 part name and note are trimmed',
  (select parts_needed = '[{"name":"valve","qty":2,"note":"OEM"}]'::jsonb
     from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005') where id = current_setting('tt.e18')::uuid));

do $$
declare
  v_cp integer;
  v_msg text;
  v_bad integer := 0;
  v_list text := '';
begin
  -- Every code point the helper must treat as "no content" (whitespace + invisible characters).
  foreach v_cp in array array[9, 10, 11, 12, 13, 32, 133, 160, 173, 847, 1564, 4447, 4448, 5760, 6158,
      8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8203, 8204, 8205, 8206, 8207,
      8232, 8233, 8234, 8235, 8236, 8237, 8238, 8239, 8287, 8288, 8289, 8290, 8291, 8292,
      8294, 8295, 8296, 8297, 10240, 12288, 12644, 65279, 65440] loop
    begin
      perform public.tech_submit_report('10000000-0000-0000-0000-000000000001', gen_random_uuid(), 'report', null,
                                        null, null, repeat(chr(v_cp), 3));
      v_bad := v_bad + 1; v_list := v_list || v_cp || ' ';
    exception when others then
      get stacked diagnostics v_msg = message_text;
      if position('invalid_report' in v_msg) = 0 then v_bad := v_bad + 1; v_list := v_list || v_cp || '(' || v_msg || ') '; end if;
    end;
  end loop;
  perform tt.check('E19 diagnosis made only of ONE invisible/whitespace code point (57 code points incl. U+2060, U+200C, U+061C, U+3164) -> invalid_report',
                   v_bad = 0, nullif(v_list, ''));
end $$;
select set_config('tt.e20', public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000fb','report',null,null,null,
  chr(8288) || chr(1564) || chr(12644) || chr(8203) || 'pump blocked' || chr(8288) || chr(8203))::text, false);
select tt.check('E20b stored value is exactly the visible text',
  (select diagnosis = 'pump blocked' from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005')
    where id = current_setting('tt.e20')::uuid));
select set_config('tt.e21', public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000fc','report',null,null,null,
  chr(8204) || U&'\0645\06CC' || chr(8204) || U&'\0631\0648\062F' || chr(8204))::text, false);
select tt.check('E21 a ZWNJ INSIDE a Persian word is kept; only the ZWNJ at the ends is trimmed',
  (select diagnosis = U&'\0645\06CC' || chr(8204) || U&'\0631\0648\062F'
     from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005') where id = current_setting('tt.e21')::uuid));

-- ---------------------------------------------------------------- F: technician B cannot see A's data
select tt.as_user('00000000-0000-0000-0000-0000000000b2');
select tt.check('F1 B sees no reports of A''s request',
  not exists (select 1 from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.check('F2 B cannot read A''s request',
  not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')));
select tt.check('F3 B''s open list contains only B''s requests',
  (select count(*) = 1 and bool_and(id = '10000000-0000-0000-0000-000000000002') from public.tech_list_my_requests('open')));
select tt.expect_error('F4 B cannot attach a supplement to A''s report',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-0000000000f4','supplement',%L,null,null,'x')$q$, current_setting('tt.rep1')), 'invalid_parent');
select tt.check('F5 report-list columns carry no technician id or name',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.proname = 'tech_list_my_request_reports'
                 and (pg_get_function_result(p.oid) ilike '%technician%' or pg_get_function_result(p.oid) ilike '%name%')));

-- ---------------------------------------------------------------- G: reassignment r1 A -> B (as manager)
select tt.as_user('00000000-0000-0000-0000-0000000000a1');
select public.admin_assign_technician('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b2');

select tt.as_user('00000000-0000-0000-0000-0000000000b1');
select tt.check('G1 former technician no longer gets name/phone, cannot report',
  (select name is null and phone is null and not can_report and not is_current_assignee
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')));
select tt.check('G1b former technician no longer gets the free-text problem (NULL) but still sees appliance/status',
  (select problem is null and appliance = 'washing-machine' and status = 'new'
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')));
select tt.check('G1c former technician: history preview of that request is NULL',
  (select count(*) = 1 and bool_and(problem_preview is null) from public.tech_list_my_requests('history')
    where id = '10000000-0000-0000-0000-000000000001'));
select tt.check('G1d former technician cannot find the request in his open list',
  not exists (select 1 from public.tech_list_my_requests('open') where id = '10000000-0000-0000-0000-000000000001'));
select tt.check('G1e retry with the same client_token AFTER reassignment returns the stored report id (idempotent)',
  public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','report',null,'reached','x','y')
    = current_setting('tt.rep1')::uuid);
select tt.check('G1f that retry did not add a report',
  (select count(*) = 2 from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.check('P1 history lists a request A was assigned to earlier without ever writing a report (r7), customer data NULL',
  (select count(*) = 1 and bool_and(customer_name is null and problem_preview is null and report_count = 0
                                    and assigned_at is not null and appliance = 'stove' and brand = 'Snowa')
     from public.tech_list_my_requests('history') where id = '10000000-0000-0000-0000-000000000007'));
select tt.check('P2 r7 is not in A''s open list and r8 (never A''s) is in neither list',
  not exists (select 1 from public.tech_list_my_requests('open') where id in ('10000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000008'))
  and not exists (select 1 from public.tech_list_my_requests('history') where id = '10000000-0000-0000-0000-000000000008'));
select tt.check('P3 detail of r7 for the former technician: no name, phone or problem; cannot report',
  (select name is null and phone is null and problem is null and not can_report and not is_current_assignee
          and appliance = 'stove' and status = 'new' and assigned_at is not null
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000007')));
select tt.check('P4 former technician without reports sees no reports of r7 (including the current assignee''s)',
  not exists (select 1 from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000007')));
select tt.expect_error('P5 former technician cannot report on r7',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000007','c0000000-0000-0000-0000-0000000000d7','report',null,'reached')$q$, 'request_not_found');
select tt.check('P6 detail of r8 (assigned to X only) stays invisible to A',
  not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000008')));
select tt.expect_error('P7 invalid scope -> invalid_scope', $q$select * from public.tech_list_my_requests('everything')$q$, 'invalid_scope');
select tt.check('P8 limit 1 returns one row, total_count counts all history rows, a huge offset returns none',
  (select count(*) = 1 and max(total_count) >= 3 from public.tech_list_my_requests('history', 1, 0))
  and not exists (select 1 from public.tech_list_my_requests('history', 5, 1000))
  and (select max(total_count) = count(*) from public.tech_list_my_requests('history', 100, 0)));
select tt.check('G2 former technician keeps his own reports (2)',
  (select count(*) = 2 and bool_and(is_mine) from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.expect_error('G3 former technician cannot add a report any more',
  $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000a3','report',null,'reached')$q$, 'request_not_found');
select tt.expect_error('G4 former technician cannot add a supplement to his own old report either',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000a4','supplement',%L,null,null,'late')$q$, current_setting('tt.rep1')), 'request_not_found');
select tt.check('G5 history scope lists it without a customer name',
  (select count(*) = 1 and bool_and(customer_name is null) from public.tech_list_my_requests('history')
    where id = '10000000-0000-0000-0000-000000000001'));
select tt.check('G6 history also lists the completed own request r4',
  exists (select 1 from public.tech_list_my_requests('history') where id = '10000000-0000-0000-0000-000000000004'));
select tt.check('G7 completed own request: phone, name AND problem text cut off',
  (select name is null and phone is null and problem is null and not can_report
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000004')));
select tt.check('G7b completed own request: history preview is NULL',
  (select problem_preview is null and customer_name is null from public.tech_list_my_requests('history')
    where id = '10000000-0000-0000-0000-000000000004'));

select tt.as_user('00000000-0000-0000-0000-0000000000b2');
select tt.check('G8 new assignee sees prior reports (is_mine = false), the phone and the problem text',
  (select count(*) = 2 and not bool_or(is_mine) from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001'))
  and (select phone = '09120000001' and problem = 'water does not drain at all'
         from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')));
select tt.expect_error('G9 new assignee cannot attach a supplement to the previous technician''s report',
  format($q$select public.tech_submit_report('10000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-0000000000b9','supplement',%L,null,null,'x')$q$, current_setting('tt.rep1')), 'invalid_parent');
select tt.check('G10 new assignee can write his own report',
  public.tech_submit_report('10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000b8', 'report', null, 'reached', null, 'confirmed') is not null);

select tt.as_user('00000000-0000-0000-0000-0000000000b3');
select tt.check('P9 X: current r7 shows customer data and the problem; r8 (assigned then removed) is history only with NULLs',
  (select name = 'Customer Seven' and phone = '09120000007' and problem = 'gas smell near the oven door' and can_report
     from public.tech_get_my_request('10000000-0000-0000-0000-000000000007'))
  and (select name is null and phone is null and problem is null and not can_report and not is_current_assignee
         from public.tech_get_my_request('10000000-0000-0000-0000-000000000008'))
  and exists (select 1 from public.tech_list_my_requests('open') where id = '10000000-0000-0000-0000-000000000007' and customer_name is not null)
  and exists (select 1 from public.tech_list_my_requests('history') where id = '10000000-0000-0000-0000-000000000008' and customer_name is null and problem_preview is null)
  and not exists (select 1 from public.tech_list_my_requests('open') where id = '10000000-0000-0000-0000-000000000008'));
select tt.check('P10 X never sees A''s requests in any list',
  not exists (select 1 from public.tech_list_my_requests('history') where id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005'))
  and not exists (select 1 from public.tech_list_my_requests('open') where id in ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005')));

select tt.as_user('00000000-0000-0000-0000-0000000000b2');
select tt.check('P11 B (never assigned to r7/r8) cannot see them in lists or by id',
  not exists (select 1 from public.tech_list_my_requests('history') where id in ('10000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000008'))
  and not exists (select 1 from public.tech_list_my_requests('open') where id in ('10000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000008'))
  and not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000007'))
  and not exists (select 1 from public.tech_get_my_request('10000000-0000-0000-0000-000000000008')));

-- ---------------------------------------------------------------- H: account state and role separation
select tt.as_super();
update public.staff_profiles set is_active = false where user_id = '00000000-0000-0000-0000-0000000000b1';
select tt.as_user('00000000-0000-0000-0000-0000000000b1');
select tt.expect_error('H1 inactive technician: tech_list_my_requests refused', $q$select * from public.tech_list_my_requests('open')$q$, 'not_authorized');
select tt.expect_error('H2 inactive technician: tech_get_my_request refused', $q$select * from public.tech_get_my_request('10000000-0000-0000-0000-000000000005')$q$, 'not_authorized');
select tt.expect_error('H3 inactive technician: tech_submit_report refused', $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000c3','report',null,'reached')$q$, 'not_authorized');
select tt.expect_error('H4 inactive technician: tech_list_my_request_reports refused', $q$select * from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000001')$q$, 'not_authorized');
select tt.as_super();
update public.staff_profiles set is_active = true where user_id = '00000000-0000-0000-0000-0000000000b1';

select tt.as_user('00000000-0000-0000-0000-0000000000a1');
select tt.expect_error('H5 manager cannot call tech_list_my_requests', $q$select * from public.tech_list_my_requests('open')$q$, 'not_authorized');
select tt.expect_error('H6 manager cannot call tech_submit_report', $q$select public.tech_submit_report('10000000-0000-0000-0000-000000000005','c0000000-0000-0000-0000-0000000000c6','report',null,'reached')$q$, 'not_authorized');
select tt.as_user('00000000-0000-0000-0000-0000000000a2');
select tt.expect_error('H7 operator cannot call tech_get_my_request', $q$select * from public.tech_get_my_request('10000000-0000-0000-0000-000000000001')$q$, 'not_authorized');

select tt.as_user('00000000-0000-0000-0000-0000000000b1');
select tt.expect_error('H8 technician cannot call admin_list_request_reports', $q$select * from public.admin_list_request_reports('10000000-0000-0000-0000-000000000001')$q$, 'not_authorized');
select tt.expect_error('H9 technician cannot call admin_list_repair_requests_v2', $q$select * from public.admin_list_repair_requests_v2()$q$, 'not_authorized');
select tt.expect_error('H10 technician cannot call admin_list_technicians', $q$select * from public.admin_list_technicians(true)$q$, 'not_authorized');
select tt.expect_error('H11 technician cannot call admin_assign_technician', $q$select public.admin_assign_technician('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000b1')$q$, 'not_authorized');
select tt.expect_error('H12 technician cannot call admin_change_request_status', $q$select public.admin_change_request_status('10000000-0000-0000-0000-000000000005','new','cancelled','x')$q$, 'not_authorized');
select tt.expect_error('H13 technician cannot read other technicians via admin_get_technician', $q$select * from public.admin_get_technician('00000000-0000-0000-0000-0000000000b2')$q$, 'not_authorized');
select tt.expect_error('H14 technician cannot call tech_require_technician directly', $q$select public.tech_require_technician()$q$, 'permission denied');

select tt.as_user('00000000-0000-0000-0000-0000000000a1');
select tt.check('H15 manager reads all reports with technician names',
  (select count(*) = 3 and bool_or(technician_name = 'Tech A') and bool_or(technician_name = 'Tech B')
     from public.admin_list_request_reports('10000000-0000-0000-0000-000000000001')));
select tt.as_user('00000000-0000-0000-0000-0000000000a2');
select tt.check('H16 operator reads reports', (select count(*) = 3 from public.admin_list_request_reports('10000000-0000-0000-0000-000000000001')));

-- ---------------------------------------------------------------- I: direct table access and append-only
select tt.as_user('00000000-0000-0000-0000-0000000000b1');
select tt.expect_error('I1 authenticated cannot SELECT the table', $q$select * from public.repair_request_reports$q$, 'permission denied');
select tt.expect_error('I2 authenticated cannot INSERT', $q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, client_token, contact_result, request_status_at_report) values ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000b1',9,'report',gen_random_uuid(),'reached','new')$q$, 'permission denied');
select tt.expect_error('I3 authenticated cannot UPDATE', $q$update public.repair_request_reports set diagnosis = 'x'$q$, 'permission denied');
select tt.expect_error('I4 authenticated cannot DELETE', $q$delete from public.repair_request_reports$q$, 'permission denied');
-- technician_profiles / technician_specialties are created by 20261101160000 (T0 proves they exist) and revoked from
-- anon/authenticated there, so the expected failure is "permission denied", not "does not exist".
select tt.expect_error('I5 technician cannot read technician_profiles', $q$select * from public.technician_profiles$q$, 'permission denied');
select tt.expect_error('I5b technician cannot read technician_specialties', $q$select * from public.technician_specialties$q$, 'permission denied');
select tt.expect_error('I6 technician cannot read assignments', $q$select * from public.repair_request_assignments$q$, 'permission denied');
select tt.expect_error('I7 technician cannot read repair_requests', $q$select * from public.repair_requests$q$, 'permission denied');
select tt.as_anon();
select tt.expect_error('I8 anon cannot SELECT the table', $q$select * from public.repair_request_reports$q$, 'permission denied');
select tt.expect_error('I9 anon cannot call tech_list_my_requests', $q$select * from public.tech_list_my_requests('open')$q$, 'permission denied');
select tt.expect_error('I10 anon cannot call admin_list_request_reports', $q$select * from public.admin_list_request_reports('10000000-0000-0000-0000-000000000001')$q$, 'permission denied');

select tt.as_super();
select tt.expect_error('J1 superuser UPDATE blocked by trigger', $q$update public.repair_request_reports set diagnosis = 'x'$q$, 'reports_append_only');
select tt.expect_error('J2 superuser DELETE blocked by trigger', $q$delete from public.repair_request_reports$q$, 'reports_append_only');
select tt.expect_error('J3 TRUNCATE blocked by trigger', $q$truncate public.repair_request_reports$q$, 'reports_append_only');
select tt.as_super();
-- service_role: in the local shim it has no table grants (-> permission denied); on real Supabase default privileges
-- give it access, so the TRIGGER must be what refuses. Either message is accepted here; the real-Supabase behaviour is
-- not verified by this local run.
set role service_role;
select tt.expect_error('J4 service_role UPDATE refused (permission denied or trigger)', $q$update public.repair_request_reports set diagnosis = 'x'$q$, 'permission denied|reports_append_only');
select tt.expect_error('J5 service_role DELETE refused (permission denied or trigger)', $q$delete from public.repair_request_reports$q$, 'permission denied|reports_append_only');
select tt.expect_error('J6 service_role TRUNCATE refused (permission denied or trigger)', $q$truncate public.repair_request_reports$q$, 'permission denied|reports_append_only');
reset role;

-- TRUNCATE ... CASCADE. PostgreSQL fires the BEFORE TRUNCATE triggers of every table a TRUNCATE reaches, including
-- tables reached only through CASCADE. This is proved on scratch tables that use the SAME trigger function (the real
-- tables are not truncated on purpose: TRUNCATE ... CASCADE on public.repair_requests would reach every dependent table).
-- The trigger on the real table is checked in the catalog (N8) and by the direct TRUNCATE in J3.
create table tt.scratch_parent (id integer primary key);
create table tt.scratch_child (id integer primary key, parent_id integer references tt.scratch_parent (id) on delete restrict);
insert into tt.scratch_parent values (1);
insert into tt.scratch_child values (1, 1);
create trigger scratch_no_truncate before truncate on tt.scratch_child
  for each statement execute function public.repair_request_reports_block_change();
select tt.expect_error('J7 TRUNCATE parent CASCADE is refused because the BEFORE TRUNCATE trigger of the cascaded child fires',
  $q$truncate tt.scratch_parent cascade$q$, 'reports_append_only');
select tt.check('J8 scratch rows still intact after the refused cascade',
  (select count(*) = 1 from tt.scratch_parent) and (select count(*) = 1 from tt.scratch_child));
select tt.expect_error('J9 TRUNCATE parent without CASCADE is refused by the foreign key (restrict semantics)',
  $q$truncate tt.scratch_parent$q$, 'cannot truncate a table referenced in a foreign key');

-- Documented LIMITATION (informational, not a protection): a superuser can switch user triggers off for the session.
-- On Supabase the postgres role may not be allowed to; either outcome is recorded, neither fails the run.
do $$
declare v_result text := 'trigger bypassed';
begin
  begin
    set local session_replication_role = replica;
    update public.repair_request_reports set diagnosis = diagnosis
     where id = (select id from public.repair_request_reports order by report_no limit 1);
    raise exception 'rollback_marker';
  exception when others then
    if sqlerrm <> 'rollback_marker' then v_result := 'not possible here: ' || left(sqlerrm, 70); end if;
  end;
  perform tt.check('INFO session_replication_role = replica vs the append-only trigger (documented limitation)', true, v_result);
end $$;

-- composite FK: supplement parent must be an original report of the same request and technician (DB level)
select tt.expect_error('K1 FK rejects a supplement whose parent belongs to another technician',
  format($q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, parent_report_id, client_token, diagnosis, request_status_at_report)
     values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2',90,'supplement',%L,gen_random_uuid(),'x','new')$q$, current_setting('tt.rep1')), 'violates foreign key');
select tt.expect_error('K2 FK rejects a supplement pointing at a supplement',
  format($q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, parent_report_id, client_token, diagnosis, request_status_at_report)
     values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1',91,'supplement',%L,gen_random_uuid(),'x','new')$q$, current_setting('tt.sup1')), 'violates foreign key');
select tt.expect_error('K4 table CHECK rejects a diagnosis made only of U+2060 (word joiner) even when inserted directly',
  $q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, client_token, contact_result, diagnosis, request_status_at_report)
     values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1',93,'report',gen_random_uuid(),'reached',chr(8288),'new')$q$, 'violates check constraint');
select tt.expect_error('K5 table CHECK rejects a diagnosis of only newline/tab',
  $q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, client_token, contact_result, diagnosis, request_status_at_report)
     values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1',94,'report',gen_random_uuid(),'reached',E'\n\t','new')$q$, 'violates check constraint');
select tt.expect_error('K3 CHECK rejects kind=report with a parent',
  format($q$insert into public.repair_request_reports (request_id, technician_id, report_no, kind, parent_report_id, client_token, diagnosis, request_status_at_report)
     values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1',92,'report',%L,gen_random_uuid(),'x','new')$q$, current_setting('tt.rep1')), 'repair_request_reports_kind_parent');

-- ---------------------------------------------------------------- L: rate limit (r5, technician A)
select tt.as_user('00000000-0000-0000-0000-0000000000b1');
do $$
declare i int; v_err text;
begin
  -- r5 already holds some reports of technician A (B4, E17, E18); fill up to exactly the limit of 20.
  for i in 1..(20 - (select count(*)::int from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005') where is_mine)) loop
    perform public.tech_submit_report('10000000-0000-0000-0000-000000000005', gen_random_uuid(), 'report', null, 'no_answer');
  end loop;
  begin
    perform public.tech_submit_report('10000000-0000-0000-0000-000000000005', gen_random_uuid(), 'report', null, 'no_answer');
    perform tt.check('L1 21st report within 24h refused', false, 'no error');
  exception when others then
    get stacked diagnostics v_err = message_text;
    perform tt.check('L1 21st report within 24h refused (rate_limited)', position('rate_limited' in v_err) > 0, v_err);
  end;
end $$;
select tt.check('L2 report_no values are unique and sequential on r5',
  (select count(*) = 20 and max(report_no) = 20 and count(distinct report_no) = 20
     from public.tech_list_my_request_reports('10000000-0000-0000-0000-000000000005')));

-- ---------------------------------------------------------------- M: nothing else changed
select tt.as_super();
select tt.check('M2 request statuses identical to the snapshot taken before any report (r1 reassigned only)',
  (select statuses from before_state) = (select string_agg(id::text || status, ',' order by id) from public.repair_requests));
select tt.check('M3 internal notes table untouched by reports',
  (select notes from before_state) = (select count(*) from public.repair_request_notes));
select tt.check('M4 only the manager''s reassignment of r1 changed assignments',
  (select count(*) = 1 from public.repair_request_assignments a
    where a.request_id = '10000000-0000-0000-0000-000000000001' and a.technician_id = '00000000-0000-0000-0000-0000000000b2'));
select tt.check('M5 report links to the assignment event that made the technician responsible',
  (select count(*) = 3 from public.repair_request_reports r join public.repair_request_assignment_events e on e.id = r.assignment_event_id
    where r.request_id = '10000000-0000-0000-0000-000000000001' and e.to_technician_id = r.technician_id));

-- ---------------------------------------------------------------- N: grants and RLS (catalog)
select tt.check('N1 RLS enabled on repair_request_reports',
  (select relrowsecurity from pg_class where oid = 'public.repair_request_reports'::regclass));
select tt.check('N2 no table grants to anon/authenticated',
  (select count(*) = 0 from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'repair_request_reports' and grantee in ('anon', 'authenticated', 'PUBLIC')));
select tt.check('N3 no RLS policies on the table (all access via functions)',
  (select count(*) = 0 from pg_policies where tablename = 'repair_request_reports'));
select tt.check('N4 anon / PUBLIC cannot execute any new function',
  (select bool_and(not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'tech\_%' or p.proname = 'admin_list_request_reports')));
select tt.check('N5 authenticated can execute the 5 client functions',
  (select count(*) = 5 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('tech_list_my_requests', 'tech_get_my_request', 'tech_list_my_request_reports', 'tech_submit_report', 'admin_list_request_reports')
      and has_function_privilege('authenticated', p.oid, 'execute')));
select tt.check('N6 tech_require_technician is not executable by authenticated',
  not has_function_privilege('authenticated', 'public.tech_require_technician()', 'execute'));
select tt.check('N7 all new functions are SECURITY DEFINER with an empty search_path',
  (select bool_and(p.prosecdef and array_to_string(p.proconfig, ',') = 'search_path=""') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'tech\_%' or p.proname = 'admin_list_request_reports')));

select tt.check('N8 append-only triggers exist, are enabled (origin) and have the expected type (row BEFORE UPDATE/DELETE, statement BEFORE TRUNCATE)',
  (select count(*) = 2 from pg_trigger t
    where t.tgrelid = 'public.repair_request_reports'::regclass and not t.tgisinternal and t.tgenabled = 'O'
      and ((t.tgname = 'repair_request_reports_no_update_delete' and t.tgtype = 27)
        or (t.tgname = 'repair_request_reports_no_truncate' and t.tgtype = 34))));

-- ---------------------------------------------------------------- summary
select name as failed_check, detail from tt.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed, count(*) as total from tt.results;
do $$ begin
  if exists (select 1 from tt.results where not ok) then raise exception 'SECURITY TEST FAILED'; end if;
end $$;

reset role;
rollback;

-- After ROLLBACK nothing of the test may remain (this runs outside the rolled-back transaction).
select case when to_regnamespace('tt') is null
              and not exists (select 1 from auth.users where email like '%@test.invalid')
              and not exists (select 1 from public.repair_requests where id::text like '10000000-0000-0000-0000-00000000000_')
              and (select count(*) from public.repair_request_reports where request_id::text like '10000000-%') = 0
            then 'PASS : no test data left behind (rolled back)'
            else 'FAIL : test data survived the rollback' end as residue_check;

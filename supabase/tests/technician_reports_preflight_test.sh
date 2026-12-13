#!/usr/bin/env bash
# Preflight test for supabase/migrations/20261118120000_technician_reports.sql.
# Re-runs the migration against copies of a database whose repair_request_reports table was deliberately damaged, and
# checks that it ABORTS ("Aborting without changes") for structural problems and succeeds (and repairs the security
# settings) for the two cases it can fix itself. LOCAL THROWAWAY DATABASES ONLY (Docker container ostk-sqltest, created by
# supabase/tests/run-local.sh). Never point this at Supabase.
set -uo pipefail
export MSYS_NO_PATHCONV=1
C=ostk-sqltest
MIG=/tmp/m/20261118120000_technician_reports.sql
T=public.repair_request_reports
fail=0

psql_db() { docker exec "$C" psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -tA -c "$2" 2>&1; }

run_case() { # name, expect (abort|ok), mutation sql, [verify sql returning t]
  local name="$1" expect="$2" mutation="$3" verify="${4:-}"
  docker exec "$C" psql -U postgres -q -c "drop database if exists pf" -c "create database pf template postgres" >/dev/null 2>&1
  if ! out=$(psql_db pf "$mutation"); then echo "SETUP FAILED for '$name': $out"; fail=1; return; fi
  out=$(docker exec "$C" psql -U postgres -d pf -q -v ON_ERROR_STOP=1 -f "$MIG" 2>&1); code=$?
  if [ "$expect" = abort ]; then
    if [ $code -ne 0 ] && echo "$out" | grep -q "Aborting without changes"; then echo "PASS : $name -> aborted ($(echo "$out" | grep -o 'ERROR:.*' | head -1 | cut -c1-90))";
    else echo "FAIL : $name -> expected an abort, got exit=$code: $(echo "$out" | tail -1)"; fail=1; fi
  else
    if [ $code -eq 0 ]; then
      if [ -n "$verify" ] && [ "$(psql_db pf "$verify")" != "t" ]; then echo "FAIL : $name -> migration ran but the verification query was not true"; fail=1;
      else echo "PASS : $name -> migration ran${verify:+ and repaired the setting}"; fi
    else echo "FAIL : $name -> expected success, got: $(echo "$out" | grep -o 'ERROR:.*' | head -1)"; fail=1; fi
  fi
}

docker exec "$C" psql -U postgres -tAc "select to_regclass('$T') is not null" | grep -q t || { echo "run supabase/tests/run-local.sh first"; exit 2; }

run_case "control: untouched table, migration re-run"            ok    "select 1"
run_case "unique (technician_id, request_id, client_token) missing" abort "alter table $T drop constraint repair_request_reports_token_key"
run_case "unique (request_id, report_no) missing"                abort "alter table $T drop constraint repair_request_reports_report_no_key"
run_case "unique (id, request_id, technician_id, kind) + parent FK missing" abort "alter table $T drop constraint repair_request_reports_parent_target_key cascade"
run_case "composite parent foreign key missing"                  abort "alter table $T drop constraint repair_request_reports_parent_fk"
run_case "CHECK kind_parent missing"                             abort "alter table $T drop constraint repair_request_reports_kind_parent"
run_case "CHECK has_content missing"                             abort "alter table $T drop constraint repair_request_reports_has_content"
run_case "client_token allows NULL"                              abort "alter table $T alter column client_token drop not null"
run_case "request FK is ON DELETE CASCADE"                       abort "alter table $T drop constraint repair_request_reports_request_id_fkey, add constraint repair_request_reports_request_id_fkey foreign key (request_id) references public.repair_requests (id) on delete cascade"
run_case "technician FK is ON DELETE CASCADE"                    abort "alter table $T drop constraint repair_request_reports_technician_id_fkey, add constraint repair_request_reports_technician_id_fkey foreign key (technician_id) references public.staff_profiles (user_id) on delete cascade"
run_case "parent_kind is no longer a generated column"           abort "alter table $T alter column parent_kind drop expression"
run_case "old-style diagnosis CHECK (btrim only)"                abort "alter table $T drop constraint repair_request_reports_diagnosis_check, add constraint repair_request_reports_diagnosis_check check (diagnosis is null or char_length(btrim(diagnosis)) between 1 and 2000)"
run_case "extra column"                                          abort "alter table $T add column extra text"
run_case "a row level security policy exists"                    abort "create policy leak on $T for select using (true)"
run_case "a foreign trigger exists"                              abort "create function public.pf_noop() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$; create trigger pf_extra before insert on $T for each row execute function public.pf_noop()"
run_case "table is readable by PUBLIC"                           abort "grant select on $T to public"
run_case "assignment_events.to_technician_id missing (prerequisite)" abort "alter table public.repair_request_assignment_events rename column to_technician_id to to_tech"

# Settings the migration repairs itself (revoke from anon/authenticated, enable RLS):
run_case "authenticated was granted SELECT -> revoked again"     ok    "grant select on $T to authenticated" "select not has_table_privilege('authenticated', '$T', 'select')"
run_case "RLS was disabled -> enabled again"                     ok    "alter table $T disable row level security" "select relrowsecurity from pg_class where oid = '$T'::regclass"
run_case "dropped append-only trigger -> recreated"              ok    "drop trigger repair_request_reports_no_update_delete on $T" "select count(*) = 2 from pg_trigger where tgrelid = '$T'::regclass and not tgisinternal"

docker exec "$C" psql -U postgres -q -c "drop database if exists pf" >/dev/null 2>&1
[ $fail -eq 0 ] && echo "ALL PREFLIGHT CASES AS EXPECTED" || { echo "PREFLIGHT TEST FAILED"; exit 1; }

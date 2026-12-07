#!/usr/bin/env bash
# Concurrency check for tech_submit_report vs admin_assign_technician / admin_change_request_status.
# LOCAL THROWAWAY DATABASE ONLY (Docker container ostk-sqltest from supabase/tests/run-local.sh). Unlike the security
# test it needs REAL committed data and parallel sessions, so it leaves rows behind: the container is disposable and
# this script must never be pointed at Supabase. It creates its own fixtures (the security test rolls its data back).
set -uo pipefail
export MSYS_NO_PATHCONV=1
C=ostk-sqltest
A=00000000-0000-0000-0000-0000000000b1; B=00000000-0000-0000-0000-0000000000b2; M=00000000-0000-0000-0000-0000000000a1
X=00000000-0000-0000-0000-0000000000b3
q() { docker exec "$C" psql -U postgres -tA -c "$1" 2>&1; }
ms() { date +%s%3N; }
as() { echo "select set_config('request.jwt.claim.sub','$1',false); set role authenticated;"; }

q "insert into auth.users (id,email) values ('$M','mgr@test.invalid'),('$A','a@test.invalid'),('$B','b@test.invalid'),('$X','x@test.invalid') on conflict do nothing;
    insert into public.staff_profiles (user_id,full_name,role,is_active) values ('$M','Manager','manager',true),('$A','Tech A','technician',true),('$B','Tech B','technician',true),('$X','Tech X','technician',true) on conflict do nothing" >/dev/null
new_req() { # $1 id suffix
  q "insert into public.repair_requests (id,name,phone,appliance,problem,status) values ('20000000-0000-0000-0000-00000000000$1','Conc $1','0913000000$1','stove','concurrency test request $1','new')" >/dev/null
  q "$(as $M) select public.admin_assign_technician('20000000-0000-0000-0000-00000000000$1','$A')" >/dev/null
}
R() { echo "20000000-0000-0000-0000-00000000000$1"; }

echo "== 1. assignment changes BETWEEN the unlocked check and the lock: A passes the unlocked check (reassignment not yet committed), waits for the lock, then the re-check refuses"
new_req 1
( q "begin; $(as $M) select public.admin_assign_technician('$(R 1)','$B'); select pg_sleep(4); commit;" >/dev/null ) &
sleep 1.2; t0=$(ms)
out=$(q "$(as $A) select public.tech_submit_report('$(R 1)','d0000000-0000-0000-0000-000000000001','report',null,'reached')")
t1=$(ms); wait
echo "waited $((t1-t0)) ms; result: $(echo "$out" | grep -o 'request_not_found' | head -1)"
echo "reports stored for A on request 1: $(q "select count(*) from public.repair_request_reports where request_id='$(R 1)'")"

echo "== 2. report holds the lock; manager's reassignment must wait and then succeed AFTER the report"
new_req 2
( q "begin; $(as $A) select public.tech_submit_report('$(R 2)','d0000000-0000-0000-0000-000000000002','report',null,'reached'); select pg_sleep(4); commit;" >/dev/null ) &
sleep 1.2; t0=$(ms)
q "$(as $M) select public.admin_assign_technician('$(R 2)','$B')" >/dev/null
t1=$(ms); wait
echo "waited $((t1-t0)) ms"
echo "report rows: $(q "select count(*) from public.repair_request_reports where request_id='$(R 2)' and technician_id='$A'") ; assignee now B: $(q "select technician_id='$B' from public.repair_request_assignments where request_id='$(R 2)'")"

echo "== 3. completion holds the lock; technician A's report must wait and be refused (request_closed)"
new_req 3
( q "begin; $(as $M) select public.admin_change_request_status('$(R 3)','new','completed',null); select pg_sleep(4); commit;" >/dev/null ) &
sleep 1.2; t0=$(ms)
out=$(q "$(as $A) select public.tech_submit_report('$(R 3)','d0000000-0000-0000-0000-000000000003','report',null,'reached')")
t1=$(ms); wait
echo "waited $((t1-t0)) ms; result: $(echo "$out" | grep -o 'request_closed' | head -1)"

echo "== 4. two simultaneous submits with the SAME token create exactly one report"
new_req 4
for i in 1 2 3 4 5; do ( q "$(as $A) select public.tech_submit_report('$(R 4)','d0000000-0000-0000-0000-000000000004','report',null,'reached')" >/dev/null ) & done; wait
echo "rows: $(q "select count(*) from public.repair_request_reports where request_id='$(R 4)'")"

echo "== 5. five simultaneous submits with DIFFERENT tokens get distinct sequential report_no"
new_req 5
for i in 1 2 3 4 5; do ( q "$(as $A) select public.tech_submit_report('$(R 5)','d0000000-0000-0000-0000-00000000005$i','report',null,'reached')" >/dev/null ) & done; wait
echo "report_no: $(q "select string_agg(report_no::text, ',' order by report_no) from public.repair_request_reports where request_id='$(R 5)'")"

echo "== 6. a technician who does NOT own the request is refused at once and never waits for the row lock"
new_req 6
( q "begin; $(as $M) select public.admin_change_request_status('$(R 6)','new','contacted',null); select pg_sleep(4); commit;" >/dev/null ) &
sleep 1.2; t0=$(ms)
out=$(q "$(as $X) select public.tech_submit_report('$(R 6)','d0000000-0000-0000-0000-000000000006','report',null,'reached')")
t1=$(ms)
echo "foreign technician answered in $((t1-t0)) ms (must be well under 4000); result: $(echo "$out" | grep -o 'request_not_found' | head -1)"
wait

echo "== 7. retry with the same token after the request was reassigned returns the old report id"
new_req 7
id1=$(q "$(as $A) select public.tech_submit_report('$(R 7)','d0000000-0000-0000-0000-000000000007','report',null,'reached')" | tail -1)
q "$(as $M) select public.admin_assign_technician('$(R 7)','$B')" >/dev/null
id2=$(q "$(as $A) select public.tech_submit_report('$(R 7)','d0000000-0000-0000-0000-000000000007','report',null,'reached')" | tail -1)
echo "first=$id1 retry=$id2 same: $([ "$id1" = "$id2" ] && echo yes || echo NO)"

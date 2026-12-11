# Admin dashboard: Supabase setup

> **Status (verified against the live database):** all 11 migrations in `supabase/migrations/` are applied, including the
> optional `sms_outbox` (empty; SMS is disabled). All 24 function bodies match these files (md5 of `prosrc`), and
> columns, constraints, indexes, RLS, policies and the trigger match. The migrations were applied by hand
> (SQL editor), so the Supabase CLI history table `supabase_migrations.schema_migrations` does not exist.
> Do not re-run them: the brand and error-code migrations are not idempotent. The `DRAFT / NOT APPLIED` headers
> inside the applied files are historical and were left untouched. The text below is the original guide, kept for a
> fresh database.

The dashboard code lives under `app/admin`. It needs three migrations and one first account. None of this was
applied by the assistant; review each file, then apply them yourself (Supabase SQL editor or `supabase db push`),
preferably on a test project first.

## Order

1. `20261101100000_admin_staff_profiles.sql` - staff profiles (manager / operator / technician).
2. `20261101110000_admin_repair_request_notes.sql` - append-only notes and status history.
3. `20261101120000_admin_repair_request_functions.sql` - the only functions the panel calls
   (role check, filtered list, stats, notes, atomic status change).

4. `20261101140000_admin_technician_assignments.sql` - technician assignment (current assignment + history) and the
   request list with a technician filter.
5. `20261101150000_admin_repair_request_report.sql` - filtered reports and the CSV export rows (needs 1-4).

6. `20261101160000_admin_technician_profiles.sql` - technician management from the dashboard (phone, specialties,
   activate/deactivate) and the specialty-aware technician picker. Needs 1-5.
7. `20261101170000_sms_outbox.sql` - OPTIONAL. Delivery log for the future SMS layer; nothing writes to it while SMS is off.

Each migration stops with an explicit error if an existing object has a different shape (for example if
`repair_requests.id` is not `uuid`), and each can be re-run.

## First manager account

1. Supabase Dashboard -> Authentication -> Users -> "Add user" (email + password, auto-confirm).
   Public sign-up must stay disabled (Authentication -> Providers/Settings).
2. Copy the new user's UUID, then run once in the SQL editor (replace the placeholders):

```sql
insert into public.staff_profiles (user_id, full_name, role, is_active)
values ('<USER-UUID>', '<full name>', 'manager', true);
```

An Auth user WITHOUT a row here, with `is_active = false`, or with role `technician`, is refused by the dashboard.

## Environment (.env.local - never commit)

```
NEXT_PUBLIC_SUPABASE_URL=...                    # already used by the site
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...        # NEW: publishable (anon) key, safe for the browser
SUPABASE_SECRET_KEY=...                         # already used by the repair form; the dashboard does NOT use it
```

## New dependency

`npm install @supabase/ssr` (session cookies for the server). It was not installed by the assistant.

## Quick checks after applying (read-only)

```sql
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and proname like 'admin\_%';

select has_function_privilege('anon', 'public.admin_repair_request_stats()', 'execute');          -- false
select has_function_privilege('authenticated', 'public.admin_repair_request_stats()', 'execute'); -- true

select count(*) from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'repair_request_notes' and grantee in ('anon', 'authenticated'); -- 0
```

## Technician accounts

Managers create technicians in the dashboard (`/admin/staff`). The server creates the Auth account with the Auth Admin
API (secret key, server only) and the profile through `admin_create_technician`; if the profile step fails the Auth
account is deleted again. This needs `SUPABASE_SECRET_KEY` in `.env.local`, and public sign-up must stay disabled.
Technicians can still be created by hand (below); such rows work everywhere and can be completed from the staff page.

A technician is a normal Supabase Auth user plus a staff profile with role `technician`. Technicians are only
*assignable* in version 1: they cannot sign in to the dashboard and the database refuses every `admin_*` call from them.

```sql
insert into public.staff_profiles (user_id, full_name, role, is_active)
values ('<TECHNICIAN-USER-UUID>', '<full name>', 'technician', true);
```

To retire a technician set `is_active = false` (do not delete: assignments and history reference the profile).
Only active technicians appear in the assignment picker; inactive ones still show in reports and filters.

## Assignment rules (enforced by the database)

- manager: assign, change and remove. operator: assign and change (cannot remove). technician: nothing.
- a completed or cancelled request is closed: its technician can no longer be changed.
- every change writes a history row (previous technician, new technician, who, when, optional note).

## Technician reports (migration 20261118120000, NOT applied to production)

`20261118120000_technician_reports.sql` adds `repair_request_reports` (append-only) and the `tech_*` functions that a
future `/tech` portal will call. It changes no existing table, status or `admin_*` function (verified locally by comparing
function bodies, ACLs, columns, grants, policies, RLS and triggers before and after: 175 facts, identical).
The migration has never been applied outside local throwaway databases, so it was edited in place. If you ever applied an
EARLIER draft of it to a test project, drop that project's `repair_request_reports` first. If the table already exists, the
migration now verifies its structure (columns, NOT NULLs, generated column, primary/unique keys, foreign keys with target and
`ON DELETE RESTRICT`, CHECK constraints, no policies, no foreign triggers, no grants to PUBLIC or unknown roles) and ABORTS
with "Aborting without changes" on any difference; it only repairs what it can repair safely (RLS on, revoke from
`anon`/`authenticated`, recreate its two triggers). Covered by `supabase/tests/technician_reports_preflight_test.sh`.

Functions: `tech_list_my_requests(scope, limit, offset)`, `tech_get_my_request(id)`, `tech_list_my_request_reports(id)`,
`tech_submit_report(...)` (technician, scoped to `auth.uid()`; no technician id is ever a parameter), and
`admin_list_request_reports(id)` (manager/operator read access). `tech_require_technician()` and
`repair_report_text(text)` are internal helpers.

Rules enforced in the database:
- a report needs an ACTIVE technician who is the CURRENT assignee of an OPEN request; a foreign, unassigned or unknown
  request gives the same `request_not_found`, and the closed check comes after the ownership check;
- customer name, phone, the free-text problem (`problem`, `problem_preview`) are returned only to the current assignee of
  an OPEN request. After reassignment, completion or cancellation they are NULL. A former technician keeps read access to
  his own reports but cannot add reports or supplements;
- history: `tech_list_my_requests('history')` lists every request the technician is or was assigned to (current assignment or
  an `repair_request_assignment_events` row naming him as `to_technician_id`) or wrote a report on, except his current open
  assignments. For such a request `tech_get_my_request` returns only appliance, brand, status, dates and the technician's
  own `assigned_at`; name, phone and problem are NULL, `can_report` is false, and only his own reports (none if he never wrote
  one) are visible. A technician who was never assigned and never reported sees nothing, not even by id;
- text fields that contain only whitespace or invisible characters are not content: rejected by `tech_submit_report` and by
  the table CHECKs; surrounding whitespace/invisible characters are trimmed before storing (`repair_report_text()`:
  `[[:space:]]` plus an explicit list that includes NBSP, soft hyphen, U+061C, U+180E, U+2000-U+200F (zero-width space,
  ZWNJ, ZWJ, LRM, RLM), U+2028-U+202F, U+205F-U+2064 (word joiner U+2060 and invisible operators), U+2066-U+2069, U+2800,
  U+3000, U+3164, BOM, U+FFA0). A ZWNJ inside a Persian word is kept; only the ends are trimmed. Visible look-alikes are
  not detected (this is whitespace handling, not general text sanitising);
- a supplement must point at an ORIGINAL report of the same request written by the same technician (composite foreign key
  plus a function check); no author names or ids are returned to technicians; request statuses are never changed.

### Lock order and concurrency
`tech_submit_report` works in three steps: (1) unlocked checks of the caller's own data (idempotent retry, then current
assignment); (2) `select ... for update` on the single `repair_requests` row, the same first and only lock that
`admin_assign_technician` and `admin_change_request_status` take; (3) the same checks again under the lock. A caller who
does not own the request is refused at step 1 and never takes or waits for the row lock. If the assignment changes or the
request is closed between steps 1 and 3 the report is refused. No function holds two different locks in opposite order
(a 12-session mixed stress run showed no deadlock and contiguous `report_no`).

### Idempotency
Reusing the same `client_token` for the same technician AND the same request returns the id of the report stored the first
time, even if the request was reassigned or closed since (it is only ever the caller's own report id). The new payload is
ignored in that case. The same token on another request, or from another technician, is a different key.

### Append-only: what the guard does and does not do
Triggers on `repair_request_reports` refuse ordinary UPDATE, DELETE (row-level) and TRUNCATE (statement-level) statements,
and `authenticated`/`anon` have no table privileges at all, so application code and the API roles cannot change or remove a
report. This is protection against ordinary SQL mutations and mistakes, NOT against the table owner or a superuser: they can
disable or drop the trigger (`alter table ... disable trigger`, `drop trigger`), change or drop the table, or bypass user
triggers with `session_replication_role = replica`. It is therefore not a guarantee against database administrators.
Verified locally (PostgreSQL 18, superuser): UPDATE, DELETE and a direct TRUNCATE are refused; a `TRUNCATE ... CASCADE`
that reaches a table carrying the same trigger is refused (proved on scratch tables, because truncating the real
`repair_requests` with CASCADE would reach every dependent table); the trigger rows exist, are enabled and have the expected
type; and `session_replication_role = replica` DOES bypass the trigger (recorded by an `INFO` line in the test). NOT verified
on real Supabase: what `service_role` and the real `postgres` role can do (default privileges differ from the local shim,
so the test accepts either "permission denied" or the trigger error for `service_role`).

### Apply (TEST project first)
1. Confirm the target is a TEST project (never the production project) and that 20261101100000-20261101140000 are applied.
2. Run the migration file in the SQL editor (transactional and idempotent; it stops with an error if a prerequisite is
   missing).
3. Run `supabase/tests/technician_reports_security_test.sql`. It runs inside ONE transaction that ends with `ROLLBACK`
   (fake users, requests, assignments and reports, the scratch tables and the helper schema `tt` never survive) and prints
   `PASS : ...` / `FAIL : ...` per check, a summary, and a final `no test data left behind` line. Expect `failed = 0`.
   It first checks (T0) that every table/function it references exists, and its fixture inserts have no `ON CONFLICT`, so a
   pre-existing id aborts the run instead of being reused. It does not touch real data: all rows it creates use fixed fake
   ids and `@test.invalid` emails.
   It inserts into `auth.users (id, email)` with `@test.invalid` addresses and needs a role that can do that and `SET ROLE`
   (the SQL editor's `postgres`). Whether that insert works on the real `auth.users` of your Supabase version is NOT verified;
   if it fails the whole script aborts and rolls back harmlessly, and you must adapt only the fixture block.
   Check also `select pg_get_functiondef('auth.uid'::regproc);` (the test sets `request.jwt.claim.sub`).
4. Only after review, apply the migration to production in the SQL editor. Do NOT run the test there.

### Local test without Supabase
`bash supabase/tests/run-local.sh` starts a throwaway Docker Postgres, applies all migrations on a small shim
(`supabase/tests/local-shim.sql`) and runs the security test (131 checks, including 1 informational line).
`supabase/tests/technician_reports_preflight_test.sh` re-runs the migration against deliberately damaged copies of the
table (20 cases). `supabase/tests/technician_reports_concurrency.sh` checks the lock behaviour with real parallel sessions;
it needs committed data, so both scripts only ever run on that disposable container (the concurrency one leaves rows there).

### Rollback limits
The commented `drop` statements in the migration remove the functions, the helper and the table, which DELETES every stored
report (the append-only trigger does not stop `drop table`). Take a backup/export first if reports exist. Dropping does not
touch requests, assignments, notes or staff profiles. Because reports reference assignment events, requests and staff
profiles with `on delete restrict`, those rows cannot be deleted while reports exist; deactivate technicians instead of
deleting their Auth accounts (deleting the account cascades to `staff_profiles` and is refused while reports exist).

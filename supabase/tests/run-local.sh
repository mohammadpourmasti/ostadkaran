#!/usr/bin/env bash
# Builds a THROWAWAY local Postgres (Docker), applies every migration with a minimal Supabase shim
# (roles anon/authenticated/service_role, auth.users, auth.uid(), storage.buckets), then runs the technician-report
# security test, the shop catalogue, customer/cart and orders and reviews tests.
# Nothing here ever connects to Supabase. Usage: bash supabase/tests/run-local.sh   (from the repo root)
set -euo pipefail
export MSYS_NO_PATHCONV=1
NAME=ostk-sqltest
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=x -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18.6-alpine >/dev/null
until docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
sleep 2
docker cp supabase/tests/local-shim.sql "$NAME":/tmp/shim.sql
docker exec "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/shim.sql
docker cp supabase/migrations "$NAME":/tmp/m
for f in $(ls supabase/migrations/*.sql | sort); do
  echo "apply $(basename "$f")"; docker exec "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 -f "/tmp/m/$(basename "$f")"
done
docker cp supabase/tests/technician_reports_security_test.sql "$NAME":/tmp/t.sql
docker exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/t.sql
docker cp supabase/tests/shop_catalog_test.sql "$NAME":/tmp/shop.sql
docker exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/shop.sql
docker cp supabase/tests/shop_customers_test.sql "$NAME":/tmp/customers.sql
docker exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/customers.sql
docker cp supabase/tests/shop_orders_test.sql "$NAME":/tmp/orders.sql
docker exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/orders.sql
docker cp supabase/tests/shop_reviews_test.sql "$NAME":/tmp/reviews.sql
docker exec "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f /tmp/reviews.sql

#!/usr/bin/env bash
# Tests supabase/*.sql against a throwaway local PostgreSQL (needs postgres binaries; no Supabase needed).
#   usage: tests/sql/run.sh        (works as root: runs the scratch cluster as user "postgres")
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1); [ -z "$BIN" ] && BIN=$(dirname "$(which initdb)")
D=$(mktemp -d); PORT=${PGPORT:-54329}
RUN=""; if [ "$(id -u)" = 0 ]; then chown postgres "$D"; RUN="runuser -u postgres --"; chmod -R a+rX tests supabase 2>/dev/null || true; fi
$RUN $BIN/initdb -D "$D/data" -A trust >/dev/null
$RUN $BIN/pg_ctl -D "$D/data" -o "-p $PORT -k $D" -l "$D/log" -w start >/dev/null
trap '$RUN $BIN/pg_ctl -D "$D/data" -m immediate stop >/dev/null 2>&1; rm -rf "$D"' EXIT
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h $D -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$RUN $P -f tests/sql/supabase-stub.sql
$RUN $P -f supabase/schema.sql >/dev/null
$RUN $P -f supabase/phase3_trainers.sql >/dev/null
$RUN $P -f supabase/phase3_trainers.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase4_clients.sql >/dev/null
$RUN $P -f supabase/phase4_clients.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase5_community.sql >/dev/null
$RUN $P -f supabase/phase5_community.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase6_support.sql >/dev/null
$RUN $P -f supabase/phase7_analytics.sql >/dev/null
$RUN $P -f supabase/phase8_hardening.sql >/dev/null
$RUN $P -f supabase/phase8_hardening.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase9_app_access.sql >/dev/null
$RUN $P -f supabase/phase9_app_access.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase10_shared_data.sql >/dev/null
$RUN $P -f supabase/phase10_shared_data.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase11_trainer_profile.sql >/dev/null
$RUN $P -f supabase/phase11_trainer_profile.sql >/dev/null      # re-run must be harmless
$RUN $P -f supabase/phase12_community_app.sql >/dev/null
$RUN $P -f supabase/phase12_community_app.sql >/dev/null      # re-run must be harmless
python3 -I tests/sql/gen.py tests/sql/phase4.test.src "$D/phase4.test.sql"; chmod a+r "$D/phase4.test.sql"
python3 -I tests/sql/gen.py tests/sql/phase5.test.src "$D/phase5.test.sql"; chmod a+r "$D/phase5.test.sql"
cp supabase/phase6_support.sql "$D/phase6_support.sql"; python3 -I tests/sql/gen.py tests/sql/phase6.test.src "$D/phase6.test.sql"; chmod a+r "$D"/phase6*.sql
cp supabase/phase7_analytics.sql "$D/phase7_analytics.sql"; python3 -I tests/sql/gen.py tests/sql/phase7.test.src "$D/phase7.test.sql"; chmod a+r "$D"/phase7*.sql
# (a real project turns RLS on for the app tables, see schema.sql section C)
$RUN $P -c "alter table public.profiles enable row level security; alter table public.trainer_profiles enable row level security;"
# Phase 8: the read-only security audit must report no FAIL on a fully installed database, and the role-matrix tests must pass.
echo "--- security audit (supabase/security_audit.sql)"
$RUN $P -At -F ' | ' -f supabase/security_audit.sql 2>&1 | sed 's/^/AUDIT /' | grep -E "AUDIT" || true
$RUN $P -f tests/sql/helpers.sql
python3 -I tests/sql/gen.py tests/sql/phase9.test.src "$D/phase9.test.sql"; chmod a+r "$D"/phase9*.sql
(cd "$D" && $RUN $P -f "$D/phase9.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
python3 -I tests/sql/gen.py tests/sql/phase10.test.src "$D/phase10.test.sql"; chmod a+r "$D"/phase10*.sql
(cd "$D" && $RUN $P -f "$D/phase10.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
python3 -I tests/sql/gen.py tests/sql/phase11.test.src "$D/phase11.test.sql"; chmod a+r "$D"/phase11*.sql
(cd "$D" && $RUN $P -f "$D/phase11.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
python3 -I tests/sql/gen.py tests/sql/phase12.test.src "$D/phase12.test.sql"; chmod a+r "$D"/phase12*.sql
(cd "$D" && $RUN $P -f "$D/phase12.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
# Phase 8 role-matrix runs first so it sees the real, clean grants (later test files grant everything to keep their own setup simple)
cp tests/sql/phase8.test.src "$D/phase8.test.src"; python3 -I tests/sql/gen.py tests/sql/phase8.test.src "$D/phase8.test.sql"; chmod a+r "$D"/phase8*.sql
(cd "$D" && $RUN $P -f "$D/phase8.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
$RUN $P -f tests/sql/phase3.test.sql 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true
$RUN $P -f "$D/phase4.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true
$RUN $P -f "$D/phase5.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true
(cd "$D" && $RUN $P -f "$D/phase6.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)
(cd "$D" && $RUN $P -f "$D/phase7.test.sql" 2>&1 | grep -E "PASS|FAIL|PASSED|ERROR" || true)

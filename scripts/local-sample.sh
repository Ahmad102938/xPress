#!/usr/bin/env bash
# DP1 (docs/specs/doctor-dp1-profile-details.md §9): load clearly marked SAMPLE doctors and clinics into the LOCAL
# Supabase stack. Run `pnpm db:reset` to remove them, and always before the database or journey tests.
# Staging uses the same SQL file, only after the owner approves it (docs/DEPLOYMENT.md §8).
set -euo pipefail
root_dir="$(cd "$(dirname "$0")/.." && pwd)"
project_id="$(sed -n 's/^project_id *= *"\([^"]*\)".*/\1/p' "$root_dir/supabase/config.toml" | head -n 1)"
[ -n "$project_id" ] || { echo "Refusing: project_id missing in supabase/config.toml." >&2; exit 1; }
container="supabase_db_${project_id}"
if ! docker ps --format '{{.Names}}' | grep -qx "$container"; then
  echo "Refusing: container $container is not running (pnpm db:start)." >&2
  exit 1
fi
docker exec -i "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q <"$root_dir/supabase/sample/doctor-profile.sql"
echo "Sample data loaded. The patient site caches directory data for up to 60 seconds."

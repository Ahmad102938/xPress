#!/usr/bin/env bash
# BP0a B10 / OD-10: open (default) or close clinic booking on the LOCAL Supabase stack only.
#   pnpm db:booking-open          -> clinic_booking_open = 1
#   pnpm db:booking-open close    -> clinic_booking_open = 0
# Run it after each `pnpm db:reset`. It writes the row directly as the local postgres superuser, so it is
# NOT audited (no staff session). Staging and production are opened only through the audited admin switch.
set -euo pipefail

root_dir="$(cd "$(dirname "$0")/.." && pwd)"
case "${1:-open}" in
  open) value=1 ;;
  close) value=0 ;;
  *) echo "Usage: pnpm db:booking-open [open|close]" >&2; exit 2 ;;
esac

project_id="$(sed -n 's/^project_id *= *"\([^"]*\)".*/\1/p' "$root_dir/supabase/config.toml" | head -n 1)"
[ -n "$project_id" ] || { echo "Refusing: project_id missing in supabase/config.toml." >&2; exit 1; }
container="supabase_db_${project_id}"

api_url="$(cd "$root_dir" && pnpm -s exec supabase status -o env 2>/dev/null | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' | head -n 1)"
host="$(printf '%s' "$api_url" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')"
if [ "$host" != "127.0.0.1" ] && [ "$host" != "localhost" ]; then
  echo "Refusing: the Supabase stack is not local (start it with pnpm db:start)." >&2
  exit 1
fi
if ! docker ps --format '{{.Names}}' | grep -qx "$container"; then
  echo "Refusing: container $container is not running." >&2
  exit 1
fi

docker exec -i "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt -c \
  "update public.app_settings set int_value = ${value} where key = 'clinic_booking_open';" >/dev/null
state="$(docker exec -i "$container" psql -U postgres -d postgres -qAt -c \
  "select int_value from public.app_settings where key = 'clinic_booking_open';")"
[ "$state" = "$value" ] || { echo "The switch did not change (row missing?)." >&2; exit 1; }

echo "Local clinic booking is now $([ "$value" = 1 ] && echo OPEN || echo CLOSED) (clinic_booking_open = $value)."
echo "Not audited: local only. Patients also need FLAG_CLINIC_BOOKING=true in the web and partner apps."

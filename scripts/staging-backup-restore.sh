#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 5 || ! $1 =~ ^(backup|restore)$ || ! $2 =~ ^[a-z0-9][a-z0-9_-]*$ || ! $5 =~ ^(hosted|secure-local|fixtures-local)$ ]]; then
  echo 'Usage: staging-backup-restore.sh backup|restore PROJECT ENV_FILE ARCHIVE hosted|secure-local|fixtures-local' >&2
  exit 2
fi
operation=$1
project=$2
env_file=$(realpath "$3")
archive=$(realpath -m "$4")
profile=$5
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$repo"
compose=(docker compose --env-file "$env_file" -p "$project" -f compose.staging.yml)
if [[ $profile != hosted ]]; then compose+=(-f compose.staging.local.yml); fi
if [[ $profile == fixtures-local ]]; then compose+=(-f compose.staging.fixtures.yml); fi

fail() { printf '%s\n' "$*" >&2; exit 1; }
images=$("${compose[@]}" config --images)
api_image=$(sed -n 's/^teaching-copilot-staging-api:/teaching-copilot-staging-api:/p' <<< "$images")
sha=${api_image#teaching-copilot-staging-api:}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || fail 'STAGING_SHA must be a full Git commit SHA'
for image in "$api_image" "teaching-copilot-staging-gateway:$sha"; do
  [[ $(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") == "$sha" ]] \
    || fail 'The local API and gateway images must match STAGING_SHA'
done

pg() { "${compose[@]}" exec -T postgres "$@"; }
objects() {
  "${compose[@]}" run --rm --no-deps -T --pull never --user "$(id -u):$(id -g)" \
    --volume "$repo/deploy/staging/objects.mjs:/rehearsal/objects.mjs:ro" \
    --volume "$1:/backup:$2" --entrypoint node api /rehearsal/objects.mjs "$operation"
}

if [[ $operation == backup ]]; then
  [[ ! -e $archive && ! -L $archive ]] || fail 'Backup destination already exists'
  api_container=$("${compose[@]}" ps --status running --quiet api)
  [[ -n $api_container ]] || fail 'Start the source API before making a paired backup'
  [[ $(docker inspect --format '{{.Image}}' "$api_container") == $(docker image inspect --format '{{.Id}}' "$api_image") ]] \
    || fail 'The running source API image does not match STAGING_SHA'
  working=$(mktemp -d "${archive}.partial.XXXXXX")
  resume() {
    local result=$?
    if [[ -n $working ]]; then rm -rf -- "$working"; fi
    if ! "${compose[@]}" start api; then result=1; fi
    exit "$result"
  }
  trap resume EXIT
  "${compose[@]}" stop api
  pg pg_dump --username copilot --dbname copilot --format custom > "$working/database.dump"
  pg psql -XAt --username copilot --dbname copilot --set ON_ERROR_STOP=on > "$working/references.txt" <<'SQL'
SELECT "storageKey" FROM "Submission" WHERE "storageKey" IS NOT NULL
UNION
SELECT "storageKey" FROM "MaterialVersion" WHERE "storageKey" IS NOT NULL AND "uploadStatus" = 'ready';
SQL
  objects "$working" rw
  printf '%s\n' "$sha" > "$working/revision"
  (cd "$working" && sha256sum database.dump references.txt objects.json revision > SHA256SUMS)
  mv -T --no-clobber -- "$working" "$archive"
  [[ ! -e $working ]] || fail 'Backup destination appeared during capture'
  working=''
  printf 'Paired backup saved at %s\n' "$archive"
else
  [[ -z $("${compose[@]}" ps --status running --quiet api) ]] || fail 'Restore requires the API to remain stopped'
  (cd "$archive" && sha256sum --check --status SHA256SUMS) || fail 'Archive metadata or database checksum failed'
  [[ $(<"$archive/revision") == "$sha" ]] || fail 'Restore images must use the same SHA as the backup'
  tables=$(pg psql -XAt --username copilot --dbname copilot --set ON_ERROR_STOP=on \
    --command "select count(*) from pg_tables where schemaname = 'public'")
  [[ $tables == 0 ]] || fail 'Restore requires a fresh database with an empty public schema'
  pg pg_restore --list < "$archive/database.dump" > /dev/null
  start=$SECONDS
  objects "$archive" ro
  pg pg_restore --username copilot --dbname copilot --single-transaction --no-owner --no-acl --exit-on-error < "$archive/database.dump"
  printf 'Paired restore finished in %s seconds. Start the API and run the application checks.\n' "$((SECONDS - start))"
fi

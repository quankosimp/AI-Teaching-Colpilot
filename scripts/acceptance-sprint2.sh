#!/usr/bin/env bash
# Nghiệm thu local Sprint 2 trên một commit xác định.
#
#   scripts/acceptance-sprint2.sh [commit] [thư-mục-bằng-chứng]
#
# Tạo worktree sạch, chạy cùng các bước với .github/workflows/test.yml, ghi log
# từng bước và summary.json. Không dừng ở bước lỗi đầu tiên để báo cáo đủ.
# Cần: Node 22, pnpm, Docker với stack compose.local.yml (cổng 55432/59000),
# PLAYWRIGHT_NODE_PATH trỏ tới node_modules có playwright-core.
#
# copilot_test hiện có được đổi tên trong lúc chạy và trả lại khi kết thúc. Hai DB
# do script tạo được xóa khi xong; đặt ACCEPT_KEEP_DB=1 để giữ lại.
set -uo pipefail

repo=$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)
sha=$(git -C "$repo" rev-parse --verify "${1:-HEAD}^{commit}") || exit 2
stamp=$(date +%Y%m%d%H%M%S)
out=$(mkdir -p "${2:-$repo/verification/sprint-2-acceptance/$stamp}" && cd "${2:-$repo/verification/sprint-2-acceptance/$stamp}" && pwd)
: "${PLAYWRIGHT_NODE_PATH:?Đặt PLAYWRIGHT_NODE_PATH tới node_modules có playwright-core}"
api_port=3110 web_port=3170 # stack A: AI giả lập, chạy test Node và Sprint 1
api_port_b=3112 web_port_b=3172 # stack B: AI tắt, chạy Sprint 2 và kiểm độc lập
pg=$(docker ps -q --filter publish=55432)
[ -n "$pg" ] || { echo "Chưa có PostgreSQL ở 55432: docker compose -f compose.local.yml up -d --wait"; exit 2; }
for port in $api_port $web_port $api_port_b $web_port_b; do
  if ss -ltnH "sport = :$port" | grep -q .; then echo "Cổng $port đang bận"; exit 2; fi
done

work=$(mktemp -d "${TMPDIR:-/tmp}/s2-accept.XXXXXX")
parked="copilot_test_parked_$stamp" accepted="copilot_accept_$stamp" db_b="copilot_accept_${stamp}_b"
pids=() did_park=0
sql() { docker exec "$pg" psql -U copilot -d postgres -v ON_ERROR_STOP=1 -Atqc "$1"; }
cleanup() {
  [ ${#pids[@]} = 0 ] || { kill "${pids[@]}" 2>/dev/null; wait "${pids[@]}" 2>/dev/null; }
  sleep 1
  if [ "$did_park" != 0 ]; then
    [ -n "$(sql "SELECT 1 FROM pg_database WHERE datname='copilot_test'")" ] &&
      sql "ALTER DATABASE copilot_test RENAME TO $accepted"
    [ "$did_park" = 1 ] && sql "ALTER DATABASE $parked RENAME TO copilot_test"
    if [ "${ACCEPT_KEEP_DB:-}" != 1 ]; then
      sql "DROP DATABASE IF EXISTS $accepted"; sql "DROP DATABASE IF EXISTS $db_b"
    fi
  fi 2>/dev/null
  cd "$repo"
  git -C "$repo" worktree remove --force "$work/src" 2>/dev/null
  rm -rf "$work"
}
trap cleanup EXIT

: > "$out/steps.tsv"
step() { # step <id> <mô tả> <lệnh...>
  local id=$1 title=$2 start=$SECONDS status; shift 2
  "$@" > "$out/$id.txt" 2>&1; status=$?
  [ $status = 0 ] && echo "ĐẠT  $title" || echo "LỖI  $title (mã $status)"
  printf '%s\t%s\t%s\t%s\n' "$id" "$title" "$status" "$((SECONDS-start))" >> "$out/steps.tsv"
  return $status
}

git -C "$repo" worktree add --detach "$work/src" "$sha" > /dev/null || exit 2
cd "$work/src" || exit 2
set -a; . ./.env.example; set +a
export DOTENV_CONFIG_PATH="$PWD/.env.example" APP_MODE=test APP_ORIGIN="http://127.0.0.1:$web_port"
export DATABASE_URL="$TEST_DATABASE_URL" MINIO_BUCKET="$MINIO_TEST_BUCKET" PORT=$api_port
export QA_BASE_URL="$APP_ORIGIN" ENABLE_AI=false CI=1
export RUN_G1_INTEGRATION=1 RUN_G2_INTEGRATION=1 RUN_CLASSES_INTEGRATION=1 RUN_LESSON_INTEGRATION=1 RUN_ASSIGNMENT_ACCEPTANCE=1

start_stack() { # start_stack <a|b> <ai> <cổng api> <cổng web>
  ENABLE_AI=$2 PORT=$3 APP_ORIGIN="http://127.0.0.1:$4" node --import tsx server/index.ts > "$out/api-$1.log" 2>&1 & pids+=($!)
  API_PROXY_TARGET="http://127.0.0.1:$3" ./node_modules/.bin/vite --host 127.0.0.1 --port "$4" --strictPort > "$out/web-$1.log" 2>&1 & pids+=($!)
}
ready() { curl -fsS --retry 30 --retry-all-errors --retry-delay 1 "http://127.0.0.1:$1/api/v1/health"; }
migrate() { DATABASE_URL=$1 pnpm exec prisma migrate deploy && DATABASE_URL=$1 node --import tsx server/seed.ts; }
browser() { NODE_PATH="$PLAYWRIGHT_NODE_PATH" BROWSER_BASE_URL="$QA_BASE_URL" BROWSER_EVIDENCE_DIR="$out/screens" node "$1"; }

step 01-install "Cài dependency theo lockfile" pnpm install --frozen-lockfile --strict-peer-dependencies || exit 1
step 02-prisma "Prisma validate và generate" sh -c 'pnpm exec prisma validate && pnpm exec prisma generate' || exit 1

if [ -n "$(sql "SELECT 1 FROM pg_database WHERE datname='copilot_test'")" ]; then
  sql "ALTER DATABASE copilot_test RENAME TO $parked" || { echo "copilot_test đang được dùng"; exit 2; }
  did_park=1
else did_park=2; fi
# DB mới luôn trống nên chỉ cần migrate deploy; không dùng migrate reset.
sql "CREATE DATABASE copilot_test" && sql "CREATE DATABASE $db_b" || exit 2
url_b="${DATABASE_URL%/copilot_test}/$db_b"

# Các bước không phụ thuộc nhau chạy cùng lúc.
step 03-traceability "Ma trận yêu cầu" python3 scripts/check_plans.py & jobs=($!)
step 04-types-web "Kiểm kiểu frontend" pnpm run lint & jobs+=($!)
step 05-types-api "Kiểm kiểu server" pnpm run typecheck:server & jobs+=($!)
step 13-build-web "Build frontend" pnpm run build & jobs+=($!)
step 14-build-api "Build server" pnpm run build:server & jobs+=($!)
step 06-database "DB trống A: migration và seed" migrate "$DATABASE_URL" & jobs+=($!)
step 06-database-b "DB trống B: migration và seed" migrate "$url_b" & jobs+=($!)
wait "${jobs[@]}"

start_stack a true $api_port $web_port
DATABASE_URL=$url_b start_stack b false $api_port_b $web_port_b
step 07-app-a "Ứng dụng A (AI giả lập)" ready $web_port || exit 1
step 07-app-b "Ứng dụng B (AI tắt)" ready $web_port_b || exit 1

# Mỗi nhánh có DB riêng: kiểm độc lập có gây lỗi DB chủ động.
(
  step 08-tests "Unit, hợp đồng và tích hợp" pnpm test
  step 09-chrome-s1 "Chromium: hồi quy Sprint 1" browser tests/browser/product/sprint1-assignment.cjs
) & jobs=($!)
export_b() { export DATABASE_URL=$url_b PORT=$api_port_b APP_ORIGIN="http://127.0.0.1:$web_port_b" QA_BASE_URL="http://127.0.0.1:$web_port_b"; }
# Bộ kiểm độc lập lấy từ checkout hiện tại để chạy được trên cả commit cũ hơn.
independent="$repo/tests/browser/product/sprint2-acceptance.cjs"
(
  export_b
  step 11-chrome-s2 "Chromium: demo hai buổi Sprint 2" browser tests/browser/product/sprint2-two-sessions.cjs
  ACC_PART=functional step 12-independent "Kiểm nghiệm thu độc lập" browser "$independent"
) & jobs+=($!)
wait "${jobs[@]}"
# Đo tốc độ sau cùng, khi không còn bước nào khác chạy.
( export_b; ACC_PART=performance step 12-performance "Đo p95 API local" browser "$independent" )

SHA=$sha OUT=$out python3 - <<'PY'
import json, os, re, datetime
out = os.environ["OUT"]
rows = sorted(l.rstrip("\n").split("\t") for l in open(f"{out}/steps.tsv"))
checks = [c for part in ("functional", "performance") if os.path.exists(f := f"{out}/acceptance-checks-{part}.json") for c in json.load(open(f))]
json.dump(checks, open(f"{out}/acceptance-checks.json", "w"), ensure_ascii=False, indent=2)
log = open(f"{out}/08-tests.txt").read() if os.path.exists(f"{out}/08-tests.txt") else ""
count = {k: int(m[-1]) for k in ("tests", "pass", "fail", "skipped") if (m := re.findall(rf"^(?:#|ℹ) {k} (\d+)", log, re.M))}
json.dump({"candidate": os.environ["SHA"], "finishedAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
  "environment": "local loopback, dữ liệu tổng hợp, đăng nhập giả lập", "nodeTests": count,
  "steps": [{"id": a, "title": b, "status": "pass" if c == "0" else "fail", "exit": int(c), "seconds": int(d)} for a, b, c, d in rows]},
  open(f"{out}/summary.json", "w"), ensure_ascii=False, indent=2)
print("Node:", count)
PY
echo "Bằng chứng: $out"
! cut -f3 "$out/steps.tsv" | grep -qv '^0$'

#!/usr/bin/env bash
# [개발용] 시연 모드 예시 데이터 다시 뽑기 — 개발 컨테이너 안에서, 백엔드를 한 번 띄워 시드가 들어간 뒤 실행.
#   ./setting-script/export_demo_seed.sh
# 결과: frontend/src/demo/seed.json (화면이 쓰는 테이블 그대로, 비밀번호 해시는 빼고)
set -euo pipefail
cd "$(dirname "$0")/.."

TABLES=(profiles students classes class_schedules enrollments inquiries consult_notes consult_appointments curriculum_items
        items tests test_items attempts responses diagnoses notifications app_settings audit_logs)
OUT=frontend/src/demo/seed.json
mkdir -p "$(dirname "$OUT")"
export PGPASSWORD=won_lms
q() { psql -h localhost -U won_lms -d won_lms -qtAX -c "$1"; }

{
  printf '{"exportedAt":%s' "$(q "select to_json(now())")"
  for t in "${TABLES[@]}"; do
    cols="*"
    [[ $t == profiles ]] && cols="id, login_id, role, name, phone, active, last_login_at, created_at, updated_at, expires_at"
    order="1"
    [[ $t == audit_logs ]] && order="id"
    printf ',"%s":%s' "$t" "$(q "select coalesce(json_agg(x order by $order), '[]') from (select $cols from $t) x")"
  done
  printf '}\n'
} > "$OUT.tmp"

# 시각을 UTC 밀리초 ISO 로 맞추고 보기 좋게 줄바꿈
node -e '
const fs = require("fs");
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/;
const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"), (k, v) =>
  typeof v === "string" && iso.test(v) ? new Date(v).toISOString() : v);
fs.writeFileSync(process.argv[2], JSON.stringify(s, null, 1) + "\n");
' "$OUT.tmp" "$OUT"
rm -f "$OUT.tmp"
echo "seed.json 생성 ($(wc -c < "$OUT") bytes)"

#!/usr/bin/env bash
# Wheelit – running the production server (Phase 6e, internal network 2026-12-19). Run from the main folder:
#   ./deploy/galgalook.sh <command>
# Commands: start · stop · status · logs [api|web|db] · first-admin · backup · restore <file> [name]
#           · update [bundle.tar] · load · reload-cert · ca-cert · restore-ca <file>
# Offline installation: a folder made from a bundle (deploy/offline-bundle.sh) has deploy/BUNDLE_VERSION –
# then nothing is built or downloaded; the images come from the bundle ("load").
set -euo pipefail
cd "$(dirname "$0")/.."
# Git Bash on Windows would turn container paths such as /data/caddy into Windows paths (no effect on Linux).
export MSYS_NO_PATHCONV=1

ENV_FILE=.env.production
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE")
VERSION_FILE=deploy/BUNDLE_VERSION
CA_ROOT=/data/caddy/pki/authorities/local/root.crt
WARN_DAYS=30

# The settings (never printed). "load" works without them: on a new server the images are loaded first.
if [ -f "$ENV_FILE" ]; then
  set -a; . "./$ENV_FILE"; set +a
elif [ "${1:-}" != load ]; then
  echo "✖ חסר הקובץ $ENV_FILE – העתיקו את deploy/env.production.example ומלאו אותו."; exit 1
fi
DB_USER="${POSTGRES_USER:-}"
DB_NAME="${POSTGRES_DB:-galgalook}"
TLS_MODE="${TLS_MODE:-auto}"
TLS_CERT_FILE="${TLS_CERT_FILE:-cert.pem}"
TLS_KEY_FILE="${TLS_KEY_FILE:-key.pem}"
OFFLINE="${OFFLINE:-false}"
if [ -f "$VERSION_FILE" ]; then
  WHEELIT_VERSION="$(tr -d '[:space:]' < "$VERSION_FILE")"
  OFFLINE=true
fi
export WHEELIT_VERSION="${WHEELIT_VERSION:-local}"

stamp() { date +%Y-%m-%d-%H%M; }

# openssl of the server, or (when it has none) the one inside the API image. Input always through stdin.
# OpenSSL 3 notes "Reading certificate from stdin…" on every such call – that line is dropped, real errors stay.
ossl() {
  if command -v openssl > /dev/null 2>&1; then openssl "$@" 2> >(grep -v 'from stdin since no' >&2)
  else "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint openssl api "$@" 2> >(grep -v 'from stdin since no' >&2); fi
}

# Days from now until an openssl date ("Jan  8 21:52:18 2027 GMT"); empty when the date tool cannot read it.
days_until() {
  local end; end=$(date -d "$1" +%s 2> /dev/null) || return 0
  echo $(( (end - $(date +%s)) / 86400 ))
}

# TLS_MODE=files: the certificate + key in deploy/certs/. Prints the facts; returns 1 when the server must not
# start with them (missing, unreadable, key of another certificate, expired). Less than WARN_DAYS → a warning only.
check_cert_files() {
  local cert="deploy/certs/$TLS_CERT_FILE" key="deploy/certs/$TLS_KEY_FILE"
  [ -f "$cert" ] || { echo "✖ חסר קובץ התעודה: $cert"; return 1; }
  [ -f "$key" ] || { echo "✖ חסר קובץ המפתח: $key"; return 1; }
  local end subject issuer count cert_pub key_pub days host
  end=$(ossl x509 -noout -enddate < "$cert" 2> /dev/null | cut -d= -f2) || true
  [ -n "$end" ] || { echo "✖ לא הצלחתי לקרוא את התעודה $cert (צריך קובץ PEM: -----BEGIN CERTIFICATE-----)."; return 1; }
  subject=$(ossl x509 -noout -subject < "$cert" | sed 's/^subject= *//')
  issuer=$(ossl x509 -noout -issuer < "$cert" | sed 's/^issuer= *//')
  count=$(grep -c 'BEGIN CERTIFICATE' "$cert" || true)
  cert_pub=$(ossl x509 -noout -pubkey < "$cert" | ossl sha256 | awk '{print $NF}')
  key_pub=$(ossl pkey -pubout < "$key" 2> /dev/null | ossl sha256 | awk '{print $NF}') || true
  echo "תעודה: $cert"
  echo "  עבור: $subject"
  echo "  מנפיק: $issuer"
  echo "  תעודות בקובץ: $count (התעודה + תעודות מתווכות)"
  if [ "$cert_pub" != "$key_pub" ]; then
    echo "✖ קובץ המפתח $key לא שייך לתעודה הזו (או שאינו קריא / מוצפן בסיסמה)."; return 1
  fi
  host=$(ossl x509 -noout -checkhost "$SITE_ADDRESS" < "$cert" 2> /dev/null || true)
  if [[ "$host" == *"does match"* ]]; then echo "  מתאימה לכתובת: $SITE_ADDRESS ✔"
  else echo "⚠ התעודה לא מתאימה לכתובת $SITE_ADDRESS – הדפדפנים יציגו אזהרה. יש לבקש מה-IT תעודה לכתובת הזו."; fi
  days=$(days_until "$end")
  if [ -z "$days" ]; then
    if ossl x509 -noout -checkend 0 < "$cert" > /dev/null; then echo "  בתוקף עד: $end"
    else echo "✖ פג התוקף של התעודה ($end). יש להחליף אותה (ראו במדריך: החלפת תעודה)."; return 1; fi
  elif [ "$days" -lt 0 ]; then
    echo "✖ פג התוקף של התעודה ב-$end. יש להחליף אותה (ראו במדריך: החלפת תעודה)."; return 1
  elif [ "$days" -lt "$WARN_DAYS" ]; then
    echo ""
    echo "⚠⚠ התעודה פגה בעוד $days ימים ($end)! יש לבקש מה-IT תעודה חדשה ולהחליף אותה כבר עכשיו."
    echo "   (במדריך: \"החלפת תעודה\". כשהתוקף פג – אף אחד לא יוכל להיכנס.)"
    echo ""
  else
    echo "  בתוקף עד: $end (עוד $days ימים) ✔"
  fi
  return 0
}

# TLS_MODE=internal: the root certificate of Caddy's CA (the one installed on the phones).
internal_root_info() {
  local root fp end days
  root=$("${COMPOSE[@]}" exec -T web cat "$CA_ROOT" 2> /dev/null) || { echo "⚠ תעודת השורש עוד לא קיימת – השרת לא הופעל, או ש-Caddy עוד לא סיים לעלות."; return 0; }
  fp=$(printf '%s\n' "$root" | ossl x509 -noout -fingerprint -sha256 | cut -d= -f2)
  end=$(printf '%s\n' "$root" | ossl x509 -noout -enddate | cut -d= -f2)
  days=$(days_until "$end")
  echo "תעודת שורש פנימית (מותקנת בטלפונים): Wheelit Internal Root CA"
  echo "  טביעת אצבע SHA-256: $fp"
  echo "  בתוקף עד: $end${days:+ (עוד $days ימים)}"
}

check_tls() {
  case "$TLS_MODE" in
    auto) ;;
    files) check_cert_files || { echo "✖ השרת לא הופעל. יש לתקן את התעודה ולנסות שוב."; exit 1; } ;;
    internal) ;;
    *) echo "✖ TLS_MODE לא מוכר: \"$TLS_MODE\" (אפשר: auto · files · internal)."; exit 1 ;;
  esac
}

# Start (or restart after a change). Offline: only images already loaded – nothing is built or downloaded.
up() {
  check_tls
  if [ "$OFFLINE" = true ]; then
    for image in "galgalook/api:$WHEELIT_VERSION" "galgalook/web:$WHEELIT_VERSION" postgres:18-alpine; do
      docker image inspect "$image" > /dev/null 2>&1 || { echo "✖ חסרה התמונה $image – יש להריץ קודם: ./deploy/galgalook.sh load"; exit 1; }
    done
    "${COMPOSE[@]}" up -d --no-build --pull never --wait
  else
    "${COMPOSE[@]}" up -d --build --wait
  fi
}

backup() {
  mkdir -p backups
  local file; file="backups/${DB_NAME}-$(stamp).dump"
  "${COMPOSE[@]}" exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner > "$file"
  [ -s "$file" ] || { echo "✖ קובץ הגיבוי ריק."; exit 1; }
  echo "✔ הגיבוי נשמר: $file ($(du -k "$file" | cut -f1) KB). יש להעתיק אותו גם למקום אחר, מוצפן."
  if [ "$TLS_MODE" = internal ]; then
    # Caddy's internal CA: without it, after a restore every phone needs the new root certificate installed again.
    local ca; ca="backups/caddy-data-$(stamp).tar.gz"
    "${COMPOSE[@]}" exec -T web tar czf - -C /data caddy > "$ca"
    [ -s "$ca" ] || { echo "✖ גיבוי רשות האישורים (caddy-data) ריק."; exit 1; }
    echo "✔ רשות האישורים הפנימית נשמרה: $ca – כולל המפתח הפרטי שלה: לשמור מוצפן, כמו גיבוי הנתונים."
  fi
}

# The images of the bundle this folder came from (images/wheelit-images-<version>.tar.gz + .sha256).
load() {
  [ -f "$VERSION_FILE" ] || { echo "✖ התיקייה הזו לא נוצרה מחבילת התקנה (חסר $VERSION_FILE)."; exit 1; }
  local images="images/wheelit-images-$WHEELIT_VERSION.tar.gz"
  [ -f "$images" ] || { echo "✖ חסר הקובץ $images"; exit 1; }
  echo "בודקים שהקובץ שלם…"
  (cd images && sha256sum -c "wheelit-images-$WHEELIT_VERSION.tar.gz.sha256" > /dev/null) || { echo "✖ הקובץ פגום (טביעת האצבע לא תואמת) – יש להעתיק אותו שוב."; exit 1; }
  echo "טוענים את התמונות ל-Docker (כמה דקות)…"
  docker load -i "$images"
  echo "✔ נטענה גרסה $WHEELIT_VERSION"
}

main() {
  case "${1:-}" in
    start)
      up
      echo "✔ Wheelit פועלת: ${PUBLIC_APP_URL}"
      [ "$TLS_MODE" != internal ] || echo "  תעודת השורש לטלפונים: ./deploy/galgalook.sh ca-cert"
      ;;
    stop)
      "${COMPOSE[@]}" stop
      ;;
    status)
      "${COMPOSE[@]}" ps
      echo ""
      echo "גרסה: $WHEELIT_VERSION$([ "$OFFLINE" = true ] && echo ' (התקנה בלי אינטרנט)')"
      echo "כתובת: ${PUBLIC_APP_URL}"
      case "$TLS_MODE" in
        auto) echo "תעודה: אוטומטית (Let's Encrypt) – מתחדשת לבד." ;;
        files) check_cert_files || true ;;
        internal) internal_root_info ;;
        *) echo "✖ TLS_MODE לא מוכר: \"$TLS_MODE\"" ;;
      esac
      ;;
    logs)
      "${COMPOSE[@]}" logs --tail=200 -f "${2:-api}"
      ;;
    first-admin)
      # The first user (a physio manager) – only while there are no users at all.
      "${COMPOSE[@]}" exec api sh -c 'cd /app/apps/api && node scripts/first-admin.ts'
      ;;
    backup)
      backup
      ;;
    restore)
      # Always into a NEW database – never over existing data. Switching to it is a separate step.
      local file target exists
      file="${2:?שימוש: ./deploy/galgalook.sh restore <קובץ גיבוי> [שם מסד חדש]}"
      target="${3:-${DB_NAME}_restored_$(date +%Y%m%d_%H%M)}"
      [[ "$target" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || { echo "✖ שם מסד נתונים לא תקין: $target"; exit 1; }
      [ -s "$file" ] || { echo "✖ הקובץ לא נמצא: $file"; exit 1; }
      exists=$("${COMPOSE[@]}" exec -T db psql -U "$DB_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$target'")
      [ "$exists" != "1" ] || { echo "✖ מסד הנתונים \"$target\" כבר קיים – שחזור אף פעם לא דורס נתונים. בחרו שם חדש."; exit 1; }
      "${COMPOSE[@]}" exec -T db createdb -U "$DB_USER" "$target"
      "${COMPOSE[@]}" exec -T db pg_restore -U "$DB_USER" -d "$target" --no-owner --exit-on-error < "$file"
      echo "✔ שוחזר למסד נתונים חדש: $target"
      echo "  כדי לעבוד מולו: POSTGRES_DB=$target בקובץ $ENV_FILE, ואז ./deploy/galgalook.sh start"
      ;;
    load)
      load
      ;;
    update)
      # A new version: a backup first, then the new version (database changes run at start; they never delete data).
      # Offline: ./deploy/galgalook.sh update <wheelit-<version>.tar> – the bundle is checked, unpacked over this
      # folder (.env.production, deploy/certs and backups are not in it, so they stay), loaded and started.
      local bundle="${2:-}"
      if [ -n "$bundle" ]; then
        [ -f "$bundle" ] || { echo "✖ הקובץ לא נמצא: $bundle"; exit 1; }
        if [ -f "$bundle.sha256" ]; then
          (cd "$(dirname "$bundle")" && sha256sum -c "$(basename "$bundle").sha256" > /dev/null) || { echo "✖ החבילה פגומה – יש להעתיק אותה שוב."; exit 1; }
          echo "✔ החבילה שלמה."
        else
          echo "⚠ אין לידה קובץ $bundle.sha256 – לא נבדקה השלמות של החבילה."
        fi
        backup
        tar xf "$bundle"
        WHEELIT_VERSION="$(tr -d '[:space:]' < "$VERSION_FILE")"; export WHEELIT_VERSION
        OFFLINE=true
        load
      else
        backup
      fi
      up
      echo "✔ עודכן לגרסה $WHEELIT_VERSION: ${PUBLIC_APP_URL}"
      ;;
    reload-cert)
      # TLS_MODE=files: after new certificate files were put in deploy/certs/ – check them, restart the web server
      # (Caddy reads the files only when it starts) and show what it serves now.
      [ "$TLS_MODE" = files ] || { echo "✖ הפקודה הזו רק ל-TLS_MODE=files (עכשיו: $TLS_MODE)."; exit 1; }
      check_cert_files || { echo "✖ התעודה החדשה לא הוחלפה – השרת ממשיך עם הקודמת. יש לתקן את הקבצים."; exit 1; }
      "${COMPOSE[@]}" restart web
      sleep 3
      local served
      served=$(ossl s_client -connect "127.0.0.1:${HTTPS_PORT:-443}" -servername "$SITE_ADDRESS" < /dev/null 2> /dev/null | ossl x509 -noout -enddate 2> /dev/null | cut -d= -f2) || true
      if [ -n "$served" ]; then echo "✔ השרת מגיש עכשיו תעודה בתוקף עד: $served"
      else echo "⚠ לא הצלחתי לקרוא את התעודה מהשרת – לבדוק: ./deploy/galgalook.sh logs web"; fi
      ;;
    ca-cert)
      # TLS_MODE=internal: the root certificate to install on phones and computers (public – no secret in it).
      [ "$TLS_MODE" = internal ] || { echo "✖ הפקודה הזו רק ל-TLS_MODE=internal (עכשיו: $TLS_MODE)."; exit 1; }
      mkdir -p deploy/certs
      "${COMPOSE[@]}" exec -T web cat "$CA_ROOT" > deploy/certs/wheelit-root-ca.crt || { echo "✖ תעודת השורש עוד לא קיימת – יש להפעיל קודם (start)."; exit 1; }
      echo "✔ תעודת השורש נשמרה: deploy/certs/wheelit-root-ca.crt"
      internal_root_info
      echo "  להתקנה בטלפונים ובמחשבים – ראו במדריך: \"התקנת תעודת השורש\". להשוות את טביעת האצבע בכל מכשיר."
      ;;
    restore-ca)
      # TLS_MODE=internal: bring back the internal CA from a backup (so the phones keep trusting the server).
      local file safety
      file="${2:?שימוש: ./deploy/galgalook.sh restore-ca <backups/caddy-data-….tar.gz>}"
      [ "$TLS_MODE" = internal ] || { echo "✖ הפקודה הזו רק ל-TLS_MODE=internal (עכשיו: $TLS_MODE)."; exit 1; }
      [ -s "$file" ] || { echo "✖ הקובץ לא נמצא: $file"; exit 1; }
      tar tzf "$file" caddy/pki/authorities/local/root.crt > /dev/null 2>&1 || { echo "✖ הקובץ אינו גיבוי של רשות האישורים (caddy-data)."; exit 1; }
      mkdir -p backups
      safety="backups/caddy-data-before-restore-$(stamp).tar.gz"
      "${COMPOSE[@]}" exec -T web tar czf - -C /data caddy > "$safety" 2> /dev/null && echo "✔ העותק הנוכחי נשמר קודם: $safety" || rm -f "$safety"
      "${COMPOSE[@]}" stop web
      # The whole caddy folder: certificates of the other CA must not stay behind.
      "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh web -c 'rm -rf /data/caddy && tar xzf - -C /data' < "$file"
      "${COMPOSE[@]}" up -d --no-build --pull never --wait web
      echo "✔ רשות האישורים שוחזרה."
      internal_root_info
      ;;
    *)
      echo "שימוש: ./deploy/galgalook.sh start | stop | status | logs [api|web|db] | first-admin | backup | restore <קובץ> [שם]"
      echo "                            | update [חבילה.tar] | load | reload-cert | ca-cert | restore-ca <קובץ>"
      exit 1
      ;;
  esac
}

# The whole script is read before anything runs, so "update" may replace this file safely.
main "$@"
exit

#!/usr/bin/env bash
# Wheelit – an installation bundle for a server WITHOUT internet (2026-12-19).
# Run on a computer that has the code, Docker and internet, from the main folder:
#   ./deploy/offline-bundle.sh [version]
# Makes ONE file:  dist-bundle/wheelit-<version>.tar  (+ wheelit-<version>.tar.sha256 to check the copy)
# Inside: the three images (docker save: galgalook/api, galgalook/web, postgres), docker-compose.prod.yml,
# deploy/galgalook.sh, the settings example, the installation guide, the one-page IT sheet, the CHANGELOG
# and deploy/BUNDLE_VERSION.
# On the server – a first installation:
#   mkdir -p /opt/wheelit && tar xf wheelit-<version>.tar -C /opt/wheelit && cd /opt/wheelit
#   ./deploy/galgalook.sh load        (then .env.production, start – see the guide)
# An update:  ./deploy/galgalook.sh update /path/to/wheelit-<version>.tar
set -euo pipefail
cd "$(dirname "$0")/.."

# The whole script is one function, read completely before it runs – so editing this file during a long
# build cannot break the run (that happened once, 2026-12-20).
main() {
VERSION="${1:-$(date +%Y.%m.%d)-$(git rev-parse --short HEAD)}"
[[ "$VERSION" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || { echo "✖ גרסה לא תקינה: $VERSION (אותיות, ספרות, נקודה, מקף)"; exit 1; }
if [ -n "$(git status --porcelain)" ]; then
  echo "⚠ יש שינויים שלא נשמרו ב-Git – החבילה תכלול אותם, אבל לא יהיה אפשר לדעת בדיוק מה בה."
fi

OUT=dist-bundle
STAGE="$OUT/wheelit-$VERSION"
BUNDLE="$OUT/wheelit-$VERSION.tar"
[ ! -e "$BUNDLE" ] || { echo "✖ כבר קיימת חבילה בשם הזה: $BUNDLE"; exit 1; }
rm -rf "$STAGE"
mkdir -p "$STAGE/deploy" "$STAGE/docs" "$STAGE/images"

echo "1/4 בונים את התמונות (גרסה $VERSION)…"
docker build -f deploy/Dockerfile --target api -t "galgalook/api:$VERSION" .
docker build -f deploy/Dockerfile --target web -t "galgalook/web:$VERSION" .
echo "2/4 מורידים את מסד הנתונים (postgres:18-alpine)…"
docker pull postgres:18-alpine

echo "3/4 שומרים את התמונות לקובץ (כמה דקות)…"
IMAGES="wheelit-images-$VERSION.tar.gz"
docker save "galgalook/api:$VERSION" "galgalook/web:$VERSION" postgres:18-alpine | gzip > "$STAGE/images/$IMAGES"
(cd "$STAGE/images" && sha256sum "$IMAGES" > "$IMAGES.sha256")

echo "4/4 אורזים…"
cp docker-compose.prod.yml "$STAGE/"
cp deploy/galgalook.sh deploy/env.production.example "$STAGE/deploy/"
chmod +x "$STAGE/deploy/galgalook.sh"
cp docs/installation-guide-he.md docs/it-one-pager-he.md CHANGELOG.md "$STAGE/docs/"
printf '%s\n' "$VERSION" > "$STAGE/deploy/BUNDLE_VERSION"
tar cf "$BUNDLE" -C "$STAGE" .
(cd "$OUT" && sha256sum "wheelit-$VERSION.tar" > "wheelit-$VERSION.tar.sha256")
rm -rf "$STAGE"

echo "✔ החבילה מוכנה: $BUNDLE ($(du -m "$BUNDLE" | cut -f1) MB)"
echo "  להעביר לשרת את שני הקבצים: wheelit-$VERSION.tar ו-wheelit-$VERSION.tar.sha256"
echo "  (התמונות נשארו גם ב-Docker של המחשב הזה; למחוק: docker image rm galgalook/api:$VERSION galgalook/web:$VERSION)"
}

main "$@"
exit

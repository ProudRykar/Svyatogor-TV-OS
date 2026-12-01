#!/bin/sh
# Build a new Svyatogor Orsay widget ZIP without touching the deployed 1.0 ZIP
# or widgetlist.xml. Usage: sh build-zip.sh [version-label]
# Stage 10.5: sh build-zip.sh 1_10_5_smart_tv_shell
set -e

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
VERSION_LABEL=${1:-1.1}
# ZIP filenames use underscores only. Normalize any hyphen supplied in the
# version label so future builds never contain "-" in the archive name.
VERSION_LABEL=$(printf '%s' "$VERSION_LABEL" | tr '-' '_')
ZIP_NAME="Svyatogor_${VERSION_LABEL}_Europe_$(date +%Y%m%d).zip"
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/svyatogor-zip.XXXXXX")

trap 'rm -rf "$STAGE"' EXIT

cp -R "$SCRIPT_DIR"/. "$STAGE"/
rm -rf "$STAGE/Widget"
rm -f "$STAGE/build-zip.sh"

(
    cd "$STAGE"
    zip -q -r "$ZIP_NAME" config.xml widget.info index.html control.html diagnostics.html contentsmgr-devices.html contentsmgr-media.html player-api-discovery.html soap-read.html native-read.html system.html apps.html runtime-apps.html external-apps.html system-apps.html system-imageviewer.html section-diagnostics.html section-system.html section-control.html section-applications.html section-usbmusic.html section-vkmusic.html section-media.html vk-music.html usb-music.html usb-native-player.html music-player.html file-read-diagnostics.html filesystem-reachability.html audio-test.html sources.html assets fixtures css js
)

mkdir -p "$SCRIPT_DIR/Widget"
cp "$STAGE/$ZIP_NAME" "$SCRIPT_DIR/Widget/$ZIP_NAME"

echo "Created: $SCRIPT_DIR/Widget/$ZIP_NAME"
echo "widgetlist.xml was NOT modified. Update it manually only when ready to deploy."

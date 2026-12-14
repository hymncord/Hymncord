#!/usr/bin/env bash
# Builds Hymncord and packages installers for Windows and Linux, plus the browser extension, into ../release/
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
OUT="$ROOT/release"

# The GitHub repo Hymncord identifies itself with (owner/name). Override with HYMNCORD_REMOTE=...
export HYMNCORD_REMOTE="${HYMNCORD_REMOTE:-hymncord/Hymncord}"

# Hymncord Stats API the required HymncordStats plugin reports to (see src/hymncordplugins/hymncordStats/README.md).
# The stats server's address isn't in the repository: official builds read it from .secrets/stats-url (gitignored),
# one line like https://stats.example.com. HYMNCORD_STATS_URL overrides it; set it empty for a build that sends nothing.
if [ -z "${HYMNCORD_STATS_URL+set}" ] && [ -f "$ROOT/.secrets/stats-url" ]; then
    HYMNCORD_STATS_URL=$(tr -d '[:space:]' < "$ROOT/.secrets/stats-url")
fi
export HYMNCORD_STATS_URL="${HYMNCORD_STATS_URL:-}"
if [ -z "$HYMNCORD_STATS_URL" ]; then
    echo "!! HYMNCORD_STATS_URL is not set: this build will not send usage statistics" >&2
fi

echo "==> Building Hymncord (universal, updates from GitHub releases)"
(cd "$ROOT" && rm -rf dist && node --require=./scripts/suppressExperimentalWarnings.js scripts/build/build.mjs --standalone)

echo "==> Staging payload"
rm -rf payload && mkdir payload
(cd "$ROOT" && node installer/pack-asar.mjs dist/desktop installer/payload/hymncord.asar)
cp "$ROOT/LICENSE" payload/LICENSE.txt

# Optional: embed the logo as the .exe icon. Needs go-winres
# (go install github.com/tc-hib/go-winres@v0.3.3). Skipped if not installed.
if command -v go-winres >/dev/null; then
    echo "==> Windows icon"
    rsvg-convert -w 256 -h 256 "$ROOT/branding/logo.svg" -o icon.png
    go-winres simply --icon icon.png --manifest cli \
        --product-name Hymncord --file-description "Hymncord installer" \
        --product-version 1.0.0 --file-version 1.0.0
    rm icon.png
fi

echo "==> Compiling"
mkdir -p "$OUT" bin
# Windows background watcher: same program, built as a GUI-subsystem app so it runs without a console window
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -tags watcheronly -trimpath -ldflags "-s -w -H=windowsgui" -o bin/HymncordWatcher.exe .
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$OUT/Hymncord-Installer.exe" .
GOOS=linux   GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$OUT/Hymncord-Installer-linux" .
chmod +x "$OUT/Hymncord-Installer-linux"
rm -f rsrc_windows_*.syso

echo "==> Browser extension (Discord web)"
(cd "$ROOT" && node --require=./scripts/suppressExperimentalWarnings.js scripts/build/buildWeb.mjs >/dev/null)
cp "$ROOT/dist/extension-chrome.zip" "$OUT/Hymncord-Chrome.zip"
cp "$ROOT/dist/extension-firefox.zip" "$OUT/Hymncord-Firefox.zip"

# the desktop build on its own, under the name the built-in updater looks for in releases
cp payload/hymncord.asar "$OUT/desktop.asar"
# the build Hymndesktop loads and updates to
(cd "$ROOT" && node installer/pack-asar.mjs dist/hymndesktop "$OUT/hymndesktop.asar")
# Vesktop loads a plain folder of four files; people unzip this and pick the folder in Vesktop's settings
python3 - "$ROOT/dist/vesktop" "$OUT/Hymncord-Vesktop.zip" <<'PY'
import os, sys, zipfile
src, out = sys.argv[1:]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for name in sorted(os.listdir(src)):
        if not name.endswith(".map"):
            z.write(os.path.join(src, name), f"Hymncord-Vesktop/{name}")
PY

# Discord Phoenix: the plugins, the external.json plugin index and the bundle Hymncord for Phoenix ships
echo "==> Phoenix plugins"
(cd "$ROOT" && node phoenix/build.mjs)
cp "$ROOT"/dist/phoenix/* "$OUT/"

ls -lh "$OUT"

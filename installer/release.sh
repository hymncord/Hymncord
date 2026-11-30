#!/usr/bin/env bash
# Publishes a Hymncord release on GitHub: builds the current commit and uploads
#   desktop.asar        (what the built-in updater downloads)
#   hymndesktop.asar    (what Hymndesktop downloads and updates to)
#   Hymncord-Vesktop.zip (the four files Vesktop loads, for people who use Vesktop)
#   installers + browser extensions (what people download from the Releases page)
#
# Needs: a clean, committed working tree and GITHUB_PERSONAL_ACCESS_TOKEN with Contents: read & write.
# Usage: bash installer/release.sh
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${HYMNCORD_REMOTE:-hymncord/Hymncord}"
API="https://api.github.com/repos/$REPO"
: "${GITHUB_PERSONAL_ACCESS_TOKEN:?Set GITHUB_PERSONAL_ACCESS_TOKEN first}"

gh_api() { # method url [curl args...]
    local method=$1 url=$2; shift 2
    curl -sSf -X "$method" "$url" \
        -H "Authorization: Bearer $GITHUB_PERSONAL_ACCESS_TOKEN" \
        -H "Accept: application/vnd.github+json" \
        -H "X-GitHub-Api-Version: 2022-11-28" "$@"
}

if [ -n "$(git status --porcelain)" ]; then
    echo "Commit or stash your changes first: a release must match a commit exactly." >&2
    exit 1
fi

SHA=$(git rev-parse HEAD)
SHORT=$(git rev-parse --short HEAD)
TAG="v$(date -u +%Y.%m.%d)-$SHORT"

echo "==> Pushing $SHORT"
git -c credential.helper= -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$GITHUB_PERSONAL_ACCESS_TOKEN"; }; f' \
    push origin HEAD:main

if [ -z "${HYMNCORD_STATS_URL:-}" ] && [ "${HYMNCORD_NO_STATS:-}" != 1 ]; then
    echo "Set HYMNCORD_STATS_URL first: official releases ship the HymncordStats plugin with a server to report to." >&2
    echo "To release without statistics on purpose (the plugin then sends nothing), set HYMNCORD_NO_STATS=1." >&2
    exit 1
fi

echo "==> Building"
bash installer/build.sh >/dev/null

# release notes: commits since the previous release (or just this one for the first release)
PREV=$(gh_api GET "$API/releases/latest" 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin).get("target_commitish",""))' || true)
if [ -n "$PREV" ] && git cat-file -e "$PREV" 2>/dev/null; then
    NOTES=$(git log --no-merges --format='- %s' "$PREV..$SHA")
else
    NOTES=$(git log -1 --format='- %s' "$SHA")
fi
NOTES="${NOTES:-- Rebuild}"

echo "==> Creating release $TAG"
BODY=$(python3 -c 'import json,sys; print(json.dumps({"tag_name":sys.argv[1],"target_commitish":sys.argv[2],"name":"Hymncord "+sys.argv[1],"body":"## Changes\n"+sys.argv[3]+"\n\nDesktop users with automatic updates turned on get this on their next Discord start.","make_latest":"true"}))' "$TAG" "$SHA" "$NOTES")
RELEASE_ID=$(gh_api POST "$API/releases" -d "$BODY" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')

echo "==> Uploading files"
for f in desktop.asar hymndesktop.asar Hymncord-Vesktop.zip Hymncord-Installer.exe Hymncord-Installer-linux Hymncord-Chrome.zip Hymncord-Firefox.zip; do
    gh_api POST "https://uploads.github.com/repos/$REPO/releases/$RELEASE_ID/assets?name=$f" \
        -H "Content-Type: application/octet-stream" --data-binary "@release/$f" >/dev/null
    echo "    $f"
done

echo "==> Done: https://github.com/$REPO/releases/tag/$TAG"

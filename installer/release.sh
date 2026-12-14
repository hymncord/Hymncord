#!/usr/bin/env bash
# Publishes Hymncord on GitHub. There is only ever one release: every run publishes the current commit as a
# new release, then deletes the previous one, so github.com/hymncord/Hymncord/releases always shows exactly one.
# The new release is filled as a hidden draft and only made public once every file is uploaded, so there's
# never a moment without a release. Links through releases/latest keep working across versions.
# (A release is replaced rather than edited because GitHub ignores a new target commit on an existing tag,
# and the built-in updater reads that target commit to find new versions.)
# Files uploaded:
#   desktop.asar         (what the built-in updater downloads)
#   Hymncord-Vesktop.zip (the four files Vesktop loads, for people who use Vesktop)
#   installers + browser extensions (what people download from the Releases page)
#   external.json + the plugins it lists (Hymncord's Hymncord for Phoenix plugin repo for Discord Phoenix: Hymncord for Phoenix reads
#   github.com/hymncord/Hymncord/releases/latest/download/external.json when someone adds hymncord/Hymncord)
# Not uploaded for now: hymndesktop.asar, the build Hymndesktop loads. Add it to FILES once Hymndesktop ships.
#
# Needs: a clean, committed working tree and GITHUB_PERSONAL_ACCESS_TOKEN with Contents: read & write.
# Usage: bash installer/release.sh
#        HYMNCORD_UPDATE_ONLY=1 bash installer/release.sh
#          uploads only desktop.asar: people who already have Hymncord get the update, but there's nothing on the
#          Releases page to install it with (no installers, extensions, Vesktop zip or Phoenix plugins).
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${HYMNCORD_REMOTE:-hymncord/Hymncord}"
TAG="v$(date -u +%Y.%m.%d)-$(git rev-parse --short HEAD)"
FILES="desktop.asar Hymncord-Vesktop.zip Hymncord-Installer.exe Hymncord-Installer-linux Hymncord-Chrome.zip Hymncord-Firefox.zip"
UPDATE_ONLY="${HYMNCORD_UPDATE_ONLY:-}"
[ "$UPDATE_ONLY" = 1 ] && FILES="desktop.asar"
: "${GITHUB_PERSONAL_ACCESS_TOKEN:?Set GITHUB_PERSONAL_ACCESS_TOKEN first}"

if [ -n "$(git status --porcelain)" ]; then
    echo "Commit or stash your changes first: a release must match a commit exactly." >&2
    exit 1
fi

# official releases report to the stats server in .secrets/stats-url (kept out of the repository) unless told otherwise
if [ -z "${HYMNCORD_STATS_URL+set}" ] && [ -f .secrets/stats-url ]; then
    HYMNCORD_STATS_URL=$(tr -d '[:space:]' < .secrets/stats-url)
fi
export HYMNCORD_STATS_URL="${HYMNCORD_STATS_URL:-}"
if [ -z "${HYMNCORD_STATS_URL:-}" ] && [ "${HYMNCORD_NO_STATS:-}" != 1 ]; then
    echo "Set HYMNCORD_STATS_URL first: official releases ship the HymncordStats plugin with a server to report to." >&2
    echo "To release without statistics on purpose (the plugin then sends nothing), set HYMNCORD_NO_STATS=1." >&2
    exit 1
fi

SHA=$(git rev-parse HEAD)
SHORT=$(git rev-parse --short HEAD)
git_push() {
    git -c credential.helper= -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$GITHUB_PERSONAL_ACCESS_TOKEN"; }; f' push "$@"
}

echo "==> Building"
bash installer/build.sh >/dev/null

echo "==> Pushing $SHORT"
git_push origin HEAD:main
# a rerun for the same commit starts over cleanly
git_push --delete origin "refs/tags/$TAG" 2>/dev/null || true

echo "==> Publishing $TAG"
REPO="$REPO" TAG="$TAG" SHA="$SHA" SHORT="$SHORT" FILES="$FILES" UPDATE_ONLY="$UPDATE_ONLY" python3 - <<'PY'
import json, os, subprocess, sys, time, urllib.error, urllib.request

repo, tag, sha, short = os.environ["REPO"], os.environ["TAG"], os.environ["SHA"], os.environ["SHORT"]
files = os.environ["FILES"].split()
update_only = os.environ.get("UPDATE_ONLY") == "1"
# the Phoenix plugins phoenix/build.mjs listed, and the index itself
if not update_only:
    with open("release/external.json") as f:
        files += [p["url"] for p in json.load(f)] + ["external.json"]
token = os.environ["GITHUB_PERSONAL_ACCESS_TOKEN"]
# overridable only so the flow can be tested against a fake GitHub
api_base = os.environ.get("GITHUB_API", "https://api.github.com")
uploads_base = os.environ.get("GITHUB_UPLOADS", "https://uploads.github.com")
api = f"{api_base}/repos/{repo}"

def call(method, url, body=None, data=None, content_type="application/json"):
    req = urllib.request.Request(url, method=method, data=data if data is not None else (json.dumps(body).encode() if body is not None else None))
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("X-GitHub-Api-Version", "2022-11-28")
    if data is not None or body is not None:
        req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req) as res:
            raw = res.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        if e.code == 404 and method == "GET":
            return None
        sys.exit(f"GitHub said {e.code} to {method} {url}: {e.read().decode(errors='replace')[:300]}")

previous = call("GET", f"{api}/releases/latest")

# notes: commits since the previous release
prev = (previous or {}).get("target_commitish", "")
known = prev and subprocess.run(["git", "cat-file", "-e", prev], capture_output=True).returncode == 0
log = subprocess.run(["git", "log", "--no-merges", "--format=- %s", f"{prev}..{sha}" if known else "-1", *([] if known else [sha])],
                     capture_output=True, text=True).stdout.strip() or "- Rebuild"

short_date = time.strftime("%Y-%m-%d", time.gmtime())

# a draft first: invisible to everyone, including the updater, until all files are on it
release = call("POST", f"{api}/releases", {
    "tag_name": tag,
    # the built-in updater compares this with its own commit to decide whether there's an update
    "target_commitish": sha,
    "name": f"Hymncord ({short_date}, {short})",
    "body": f"## Latest changes\n{log}\n\nThere's only ever one release: it's replaced with every new version.\n"
            + ("This one is an update for existing desktop installs only; nothing to download here.\n" if update_only else "")
            + "Desktop users with automatic updates turned on get it on their next Discord start.",
    "draft": True,
})
rid = release["id"]
for name in files:
    with open(f"release/{name}", "rb") as f:
        call("POST", f"{uploads_base}/repos/{repo}/releases/{rid}/assets?name={name}",
             data=f.read(), content_type="application/octet-stream")
    print(f"    uploaded {name}")
call("PATCH", f"{api}/releases/{rid}", {"draft": False, "make_latest": "true"})

# one release only: remove all others (their git tags are kept)
for r in call("GET", f"{api}/releases?per_page=100") or []:
    if r["id"] != rid:
        call("DELETE", f"{api}/releases/{r['id']}")
        print(f"    deleted old release {r['tag_name'] or '(draft)'}")

url = f"https://github.com/{repo}/releases/tag/{tag}"

# announce it in the Discord server's #releases channel, through the webhook in .secrets/release-webhook
# (or HYMNCORD_RELEASE_WEBHOOK). The release is already out at this point, so a failure here only warns.
webhook = os.environ.get("HYMNCORD_RELEASE_WEBHOOK", "").strip()
if not webhook and os.path.exists(".secrets/release-webhook"):
    webhook = open(".secrets/release-webhook").read().strip()
if webhook:
    lines = [l if len(l) <= 120 else l[:117] + "..." for l in log.splitlines()]
    summary = "\n".join(lines[:10]) + (f"\n…and {len(lines) - 10} more" if len(lines) > 10 else "")
    embed = {
        "title": f"Hymncord update ({short_date}, {short})",
        "url": url,
        "color": 0xF58A35,
        "description": f"**What changed**\n{summary}"[:4000],
        "fields": [
            {"name": "Desktop", "value": "Updates by itself on the next Discord start, if automatic updates are on.", "inline": False},
            *([] if update_only else [{"name": "Everything else", "value": f"[Download from the release]({url}): installers, browser extensions, Vesktop. Phoenix plugins update through Hymncord for Phoenix.", "inline": False}]),
        ],
        "footer": {"text": f"Commit {short}"},
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    req = urllib.request.Request(webhook + "?wait=true", method="POST",
                                 data=json.dumps({"username": "Hymncord Releases", "embeds": [embed], "allowed_mentions": {"parse": []}}).encode())
    req.add_header("Content-Type", "application/json")
    # Discord refuses Python's default user agent
    req.add_header("User-Agent", "HymncordRelease (https://github.com/hymncord/Hymncord, 1.0)")
    try:
        urllib.request.urlopen(req).read()
        print("    announced in #releases")
    except Exception as e:
        print(f"    !! couldn't announce in #releases: {e}", file=sys.stderr)
else:
    print("    no release webhook set, not announced in Discord")

print(f"==> Done: {url}")
PY

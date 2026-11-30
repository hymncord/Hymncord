# HymncordStats

Counts how many people use Hymncord. It's a required plugin in official builds: it's always on and has no toggle in the plugin list, where it sits under Required Plugins. About Hymncord in settings says it's there and what it sends.

## What it sends

A JSON `POST` to `{HYMNCORD_STATS_URL}/api/v1/heartbeat`, over HTTPS, with exactly these fields and nothing else:

```json
{
    "install_id": "6f1c1c3e-2c1b-4f7e-9a51-1b9a3f0c2d4e",
    "client_type": "desktop",
    "hymncord_version": "1.15.18.2",
    "host_client": "hymndesktop",
    "host_version": "3.3.4"
}
```

| Field | Meaning | Where it comes from |
| --- | --- | --- |
| `install_id` | Random UUID v4, made once per install | `crypto.randomUUID()` (cryptographically secure) on first start |
| `client_type` | `browser`, `desktop` or `unknown` | Build flags: the desktop builds (`IS_DISCORD_DESKTOP`, `IS_EQUIBOP`) are `desktop`, the web build is `browser`, or `desktop` when it runs inside a desktop wrapper such as Legcord |
| `hymncord_version` | Hymncord's version | `VERSION`, baked in from package.json at build time |
| `host_client` | `discord`, `vesktop`, `equibop`, `hymndesktop`, `other` or `unknown` | Build flags, plus `VesktopNative.app.getName()`, which only Hymndesktop has |
| `host_version` | Version of the app Hymncord runs in, or `unknown` | `DiscordNative.app.getVersion()` on Discord Desktop, `VesktopNative.app.getVersion()` on Vesktop, Equibop and Hymndesktop, `unknown` in browsers |

Anything that isn't a short version string (letters, digits, `.`, `_`, `+`, `-`, up to 32 characters) is sent as `unknown`, so a host can't put something unexpected into the payload. Requests go out with `credentials: "omit"` and `referrerPolicy: "no-referrer"`, so no cookies, Discord token or page URL go with them.

The shared contract, including what the server answers, is in the `hymncord-stats` project's README.

## What it never sends or stores

Your Discord account ID, username or display name, your token, your email, messages, friends, servers, hardware details, your OS username, or anything else. The plugin reads none of these. The install ID is the only identifier. It's random, so it isn't tied to you, your account or your device.

The ID is kept in a separate IndexedDB database (`HymncordStats`), not in Hymncord's settings. That keeps it out of settings backups and cloud sync, so two of your installs never end up with the same ID. It stays the same across restarts and updates. It changes only if the app's data is cleared, or in a new browser profile, which then counts as a new install.

The server stores the five fields above plus the first and last time it heard from the install, both in UTC. It doesn't store IP addresses; rate limiting uses a short-lived keyed hash of the IP that can't be reversed. See the API README.

## When it sends

- **On start:** 20 seconds after Hymncord starts, so it never slows Discord loading. It skips this if it already sent one less than an hour ago and no version changed, so restarting Discord a lot doesn't add requests.
- **While running:** every 6 hours by default. Settings > Plugins > HymncordStats lets you pick 1, 3, 6, 12 or 24 hours.
- **After an update:** on the next start when the Hymncord or host version changed, even if the last one was a minute ago.
- **On failure:** after a network error, a 15-second timeout, a 5xx or a 429, it retries in 15 minutes, then 30, then 60, and so on up to the interval. Only the first failure in a row is logged. A 4xx other than 429 means the server won't accept the payload, so it's logged and not retried until the next interval.

All of this runs in the background. Nothing waits on it, and a dead or slow server can't stop Hymncord or Discord from starting.

## Official builds and the "required" part

The server address is baked in at build time from `HYMNCORD_STATS_URL`:

```sh
HYMNCORD_STATS_URL=https://stats.example.com bash installer/build.sh
```

`installer/release.sh` refuses to publish without it, so every official release reports. A build without it (`pnpm build`, `pnpm watch`, forks) gets an empty address, and the plugin does nothing. On desktop, the same variable adds the host to the content security policy (`src/main/csp/index.ts`) so the request is allowed.

Limitations:
- `required: true` is Hymncord's own way to keep a plugin on. It's a normal plugin, not a lock: anyone can build Hymncord without the URL, and that's fine. There's deliberately no anti-removal, hidden persistence or remote kill switch.
- Userscript installs: Discord's own content security policy blocks the request, so userscript installs aren't counted. The browser extension removes that policy and works.

## Testing

1. Run the stats API locally or use your live one (see the `hymncord-stats` README).
2. Build with the URL: `HYMNCORD_STATS_URL=https://stats.example.com node scripts/build/build.mjs --dev`, then restart Discord. Local HTTP isn't accepted, the build requires `https://`.
3. Open DevTools (Ctrl+Shift+I) > Network, filter for `heartbeat`. About 20 seconds after start you should see a `POST` answered with `204`.
4. Check the row on the server: `SELECT HEX(install_id), client_type, host_client, host_version, last_seen FROM installations ORDER BY last_seen DESC LIMIT 5;`
5. Restart Discord: no new request within the hour, and the `install_id` stays the same.
6. To see the "version changed" path, change `version` in package.json, rebuild and restart. It sends right away.
7. To start over as a fresh install, run `indexedDB.deleteDatabase("HymncordStats")` in the console and restart.

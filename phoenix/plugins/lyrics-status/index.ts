/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// LyricsStatus for Phoenix, like src/hymncordplugins/lyricsStatus: your custom status follows the Spotify lyric.
// Phoenix has no Spotify player state for plugins, so the song comes from the Spotify activity Discord shows on
// your own profile (the "Listening to Spotify" one, which needs Spotify connected to Discord). Discord sends it to
// all your sessions; it carries the track's start and end, which give the position.

import { parseLrc } from "../../../src/hymncordplugins/lyricsStatus/lrc";
import { SyncedLyric } from "../../../src/hymncordplugins/lyricsStatus/types";
import { CustomStatus, getCustomStatus, setCustomStatus } from "../../lib/status";
import { every, whenDiscordReady } from "../../lib/time";

const MAX_STATUS_LEN = 128;
// lyric statuses expire on Discord's side, so if Discord closes mid-song the lyric disappears on its own
const STATUS_TTL_MS = 15 * 60_000;
const STATUS_REFRESH_MS = 5 * 60_000;
const LYRICS_WAIT_MS = 3000;
const MISS_TTL_MS = 10 * 60_000;

const settings = phoenix.settings.define({
    lyricDelay: { type: "number", title: "Lyric offset (ms)", description: "Lyric sync offset in milliseconds (positive shows lines earlier)", default: 0 },
    minUpdateGap: { type: "number", title: "Minimum gap (ms)", description: "Minimum time between status changes, at least 1500. Lower is snappier but risks Discord rate limits", default: 2000 },
    fallbackToSong: { type: "switch", title: "Show the song name", description: "Show the song name when there are no synced lyrics (or before the first line)", default: true },
    restoreOnStop: { type: "switch", title: "Restore my status", description: "Put your previous custom status back when the music stops", default: true },
});

interface Track { id: string; name: string; artist: string; album: string; start: number; end: number; }

/** Survives restarts, so a crash mid-song can't leave a lyric stuck as your status forever. */
interface Owned { original: CustomStatus | null; written: string | null; }

let track: Track | null = null;
let owned: Owned | null = phoenix.storage.get<Owned>("owned") ?? null;
let lyrics: SyncedLyric[] | null = null;
let lyricsFor: string | null = null;
let lyricsLoading = false;
let loadStartedAt = 0;
let lastWriteAt = 0;
let writing = false;
const cache = new Map<string, { lyrics: SyncedLyric[] | null; at: number; }>();

const saveOwned = () => owned ? phoenix.storage.set("owned", owned) : phoenix.storage.delete("owned");
const sameKey = (t: string | null | undefined) => (t ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const truncate = (t: string) => t.length <= MAX_STATUS_LEN ? t : t.slice(0, MAX_STATUS_LEN - 1) + "…";
const query = (q: Record<string, string>) => Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

interface LrcLibTrack { duration: number; instrumental: boolean; syncedLyrics: string | null; }

async function lrclib<T>(path: string): Promise<T | null> {
    const res = await phoenix.fetch(`https://lrclib.net/api/${path}`, { headers: { "Lrclib-Client": "Hymncord" } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib answered ${res.status}`);
    return res.json<T>();
}

async function lookup(t: Track): Promise<SyncedLyric[] | null> {
    const durationSec = (t.end - t.start) / 1000;
    const exact = await lrclib<LrcLibTrack>("get?" + query({ track_name: t.name, artist_name: t.artist, album_name: t.album, duration: String(Math.round(durationSec)) }));
    if (exact?.syncedLyrics) return parseLrc(exact.syncedLyrics);
    if (exact?.instrumental) return null;
    // fuzzy search, preferring the length closest to the Spotify track
    const results = await lrclib<LrcLibTrack[]>("search?" + query({ track_name: t.name, artist_name: t.artist }));
    const best = results?.filter(r => r.syncedLyrics && Math.abs(r.duration - durationSec) < 10)
        .sort((a, b) => Math.abs(a.duration - durationSec) - Math.abs(b.duration - durationSec))[0];
    return best?.syncedLyrics ? parseLrc(best.syncedLyrics) : null;
}

async function loadLyrics(t: Track) {
    lyricsFor = t.id;
    lyrics = null;
    const hit = cache.get(t.id);
    if (hit && (hit.lyrics || Date.now() - hit.at < MISS_TTL_MS)) {
        lyrics = hit.lyrics;
        return;
    }
    lyricsLoading = true;
    loadStartedAt = Date.now();
    let result: SyncedLyric[] | null = null;
    try {
        result = (await lookup(t))?.filter(l => l.text) ?? null;
        if (!result?.length) result = null;
    } catch (e) {
        phoenix.log.warn(`Couldn't fetch lyrics for "${t.name}"`, String(e));
    }
    cache.set(t.id, { lyrics: result, at: Date.now() });
    if (cache.size > 100) cache.delete(cache.keys().next().value!);
    // a newer track started while this one loaded
    if (lyricsFor !== t.id) return;
    lyrics = result;
    lyricsLoading = false;
}

function findLine(lines: SyncedLyric[], positionMs: number) {
    const posSec = (positionMs + (settings.lyricDelay || 0)) / 1000;
    let lo = 0, hi = lines.length - 1, found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= posSec) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found === -1 ? null : lines[found];
}

async function writeStatus(text: string) {
    const now = Date.now();
    const wanted = truncate(text);
    if (now - lastWriteAt < Math.max(1500, settings.minUpdateGap || 0)) return; // the next tick tries again

    if (!owned) {
        owned = { original: await getCustomStatus().catch(() => null), written: null };
        saveOwned();
    }
    const refresh = now - lastWriteAt > STATUS_TTL_MS - STATUS_REFRESH_MS;
    // same lyric as what's up (ignoring punctuation and case): only re-send to keep it from expiring
    if (owned.written != null && sameKey(owned.written) === sameKey(wanted) && !refresh) return;

    lastWriteAt = now;
    await setCustomStatus({
        text: wanted,
        emoji_id: owned.original?.emoji_id ?? null,
        emoji_name: owned.original?.emoji_name ?? null,
        expires_at: new Date(now + STATUS_TTL_MS).toISOString(),
    });
    owned.written = wanted;
    saveOwned();
}

async function restore() {
    if (!owned) return;
    const { original, written } = owned;
    owned = null;
    saveOwned();
    if (!settings.restoreOnStop || written == null) return;
    // don't clobber a status you set by hand in the meantime
    const current = await getCustomStatus().catch(() => null);
    if (current?.text && current.text !== written) return;
    await setCustomStatus(original?.text ? original : null);
    lastWriteAt = Date.now();
}

interface Activity { type: number; name: string; sync_id?: string; details?: string; state?: string; assets?: { large_text?: string; }; timestamps?: { start?: number; end?: number; }; }

function spotifyFrom(sessions: { activities?: Activity[]; }[]): Track | null {
    for (const s of sessions ?? []) {
        const a = s.activities?.find(x => x.type === 2 && x.name === "Spotify" && x.sync_id);
        if (a?.timestamps?.start && a.timestamps.end) {
            return {
                id: a.sync_id!,
                name: a.details ?? "",
                // Spotify lists several artists as "A; B"
                artist: (a.state ?? "").split(";")[0].trim(),
                album: a.assets?.large_text ?? "",
                start: Number(a.timestamps.start),
                end: Number(a.timestamps.end),
            };
        }
    }
    return null;
}

const sessions = phoenix.gateway.sessionsReplace;
if (sessions) phoenix.on<any>(sessions, (p: any) => { track = spotifyFrom(Array.isArray(p) ? p : []); });
else phoenix.log.warn("This Phoenix build has no session updates for plugins, so LyricsStatus can't see Spotify.");

async function tick() {
    if (writing) return;
    writing = true;
    try {
        // every step below may call Discord's API, which isn't usable in the first moments of a start
        await whenDiscordReady();
        const t = track && Date.now() < track.end + 5000 ? track : null;
        if (!t) return await restore();
        if (t.id !== lyricsFor) void loadLyrics(t);
        if (lyricsLoading && Date.now() - loadStartedAt < LYRICS_WAIT_MS) return;
        const line = lyrics?.length ? findLine(lyrics, Date.now() - t.start) : null;
        const text = line?.text ?? (settings.fallbackToSong && t.name ? (t.artist ? `${t.name} — ${t.artist}` : t.name) : null);
        if (text) await writeStatus(text);
    } finally {
        writing = false;
    }
}

every(500, tick);
phoenix.onUnload(() => void restore().catch(() => {}));

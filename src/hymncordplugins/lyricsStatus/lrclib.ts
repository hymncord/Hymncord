/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { Track } from "./SpotifyStore";
import { SyncedLyric } from "./types";

const API = "https://lrclib.net/api";
const TIMEOUT_MS = 10_000;
const CACHE_LIMIT = 100;
// Retry tracks that had no lyrics (or failed to load) after a while instead of never.
const MISS_TTL_MS = 10 * 60_000;

const logger = new Logger("LyricsStatus");

interface LrcLibTrack {
    trackName: string;
    artistName: string;
    duration: number;
    instrumental: boolean;
    syncedLyrics: string | null;
}

interface CacheEntry {
    lyrics: SyncedLyric[] | null;
    at: number;
}

const cache = new Map<string, CacheEntry>();

async function fetchJson<T>(url: string): Promise<T | null> {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "Lrclib-Client": "Hymncord" },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib responded ${res.status}`);
    return res.json();
}

const TIME_TAG = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

/** Parses LRC text. Handles lines with several time tags and skips metadata lines like [ar:...]. */
export function parseLrc(lrc: string): SyncedLyric[] {
    const lines: SyncedLyric[] = [];
    for (const raw of lrc.split(/\r?\n/)) {
        const tags = [...raw.matchAll(TIME_TAG)];
        if (!tags.length) continue;

        const text = raw.replace(TIME_TAG, "").trim();
        for (const [, min, sec] of tags) {
            lines.push({
                time: Number(min) * 60 + Number(sec),
                text: text && text !== "♪" ? text : null,
            });
        }
    }
    return lines.sort((a, b) => a.time - b.time);
}

async function lookup(track: Track): Promise<SyncedLyric[] | null> {
    const artist = track.artists?.[0]?.name;
    if (!track.name || !artist) return null;

    const durationSec = track.duration / 1000;

    // 1) exact match
    const exact = await fetchJson<LrcLibTrack>(`${API}/get?` + new URLSearchParams({
        track_name: track.name,
        artist_name: artist,
        album_name: track.album?.name ?? "",
        duration: String(Math.round(durationSec)),
    }));
    if (exact?.syncedLyrics) return parseLrc(exact.syncedLyrics);
    if (exact?.instrumental) return null;

    // 2) fuzzy search, prefer the result whose length is closest to the Spotify track
    const results = await fetchJson<LrcLibTrack[]>(`${API}/search?` + new URLSearchParams({
        track_name: track.name,
        artist_name: artist,
    }));
    const best = results
        ?.filter(r => r.syncedLyrics && Math.abs(r.duration - durationSec) < 10)
        .sort((a, b) => Math.abs(a.duration - durationSec) - Math.abs(b.duration - durationSec))[0];

    return best?.syncedLyrics ? parseLrc(best.syncedLyrics) : null;
}

/** Never throws. Returns null when there are no synced lyrics or lrclib is unreachable. */
export async function getSyncedLyrics(track: Track): Promise<SyncedLyric[] | null> {
    const hit = cache.get(track.id);
    if (hit && (hit.lyrics || Date.now() - hit.at < MISS_TTL_MS)) return hit.lyrics;

    let lyrics: SyncedLyric[] | null = null;
    try {
        lyrics = await lookup(track);
        if (lyrics && !lyrics.some(l => l.text)) lyrics = null;
    } catch (e) {
        logger.warn(`Couldn't fetch lyrics for "${track.name}"`, e);
    }

    cache.delete(track.id);
    cache.set(track.id, { lyrics, at: Date.now() });
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);

    return lyrics;
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { getUserSettingLazy } from "@api/UserSettings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";

import { getSyncedLyrics } from "./lrclib";
import { SpotifyStore, Track } from "./SpotifyStore";
import { SyncedLyric } from "./types";

interface CustomStatusSetting {
    text?: string;
    emojiId?: string;
    emojiName?: string;
    expiresAtMs?: string;
    createdAtMs?: string;
}

/** Survives restarts, so a crash mid-song can't leave a lyric stuck as your status forever. */
interface PersistedState {
    original: CustomStatusSetting | null;
    written: string | null;
}

const CustomStatusSettings = getUserSettingLazy<CustomStatusSetting | undefined>("status", "customStatus")!;
const logger = new Logger("LyricsStatus");

const STATE_KEY = "LyricsStatus_state";
const MAX_STATUS_LEN = 128;
// Lyric statuses expire on Discord's side, so if Discord closes mid-song the lyric disappears on its own.
// Long enough that a paused lyric only gets re-sent about every 10 minutes.
const STATUS_TTL_MS = 15 * 60_000;
const STATUS_REFRESH_MS = 5 * 60_000;
// On a new song, wait this long for its lyrics before showing the song name, so we don't
// write the song name and then the first lyric a split second later.
const LYRICS_WAIT_MS = 3000;

const settings = definePluginSettings({
    lyricDelay: {
        type: OptionType.NUMBER,
        description: "Lyric sync offset in milliseconds (positive = show lines earlier)",
        default: 0,
    },
    minUpdateGap: {
        type: OptionType.NUMBER,
        description: "Minimum time between status changes in ms. Lower is snappier but risks Discord rate limits",
        default: 1500,
        isValid: (v: number) => v >= 500 || "Must be at least 500ms",
    },
    fallbackToSong: {
        type: OptionType.BOOLEAN,
        description: "Show the song name when there are no synced lyrics (or before the first line)",
        default: true,
    },
    keepOnPause: {
        type: OptionType.BOOLEAN,
        description: "Keep showing the last lyric while paused",
        default: true,
    },
    restoreOnStop: {
        type: OptionType.BOOLEAN,
        description: "Restore your previous custom status when playback stops",
        default: true,
    },
});

const TICK_MS = 250;

let state: PersistedState | null = null; // non-null while we own the status
let lyrics: SyncedLyric[] | null = null;
let currentTrackId: string | null = null;
let loadToken = 0;
let loadStartedAt = 0;
let lyricsLoading = false;
let lastWriteAt = 0;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let running = false;

/** Loose comparison key: "Oh, oh!" and "oh oh" count as the same line, so repeats don't cost a write. */
const sameKey = (text: string | null | undefined) =>
    (text ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const truncate = (text: string) =>
    text.length <= MAX_STATUS_LEN ? text : text.slice(0, MAX_STATUS_LEN - 1) + "…";

function saveState() {
    const write = state ? DataStore.set(STATE_KEY, state) : DataStore.del(STATE_KEY);
    write.catch(e => logger.error("Failed to persist state", e));
}

function getStatus(): CustomStatusSetting | undefined {
    try {
        return CustomStatusSettings.getSetting() ?? undefined;
    } catch {
        return undefined;
    }
}

function findLine(lines: SyncedLyric[], positionMs: number): SyncedLyric | null {
    const posSec = (positionMs + settings.store.lyricDelay) / 1000;
    let lo = 0, hi = lines.length - 1, found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= posSec) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found === -1 ? null : lines[found];
}

function getFallbackText(track: Track) {
    if (!settings.store.fallbackToSong) return null;
    const artist = track.artists?.[0]?.name;
    return artist ? `${track.name} — ${artist}` : track.name || null;
}

function loadLyrics(track: Track) {
    const token = ++loadToken;
    currentTrackId = track.id;
    lyrics = null;
    lyricsLoading = true;
    loadStartedAt = Date.now();

    getSyncedLyrics(track).then(result => {
        // a newer track started while we were fetching: drop this result
        if (token !== loadToken || !running) return;
        lyricsLoading = false;
        // keep only real lines: during instrumental gaps the previous line stays up (fewer status writes)
        lyrics = result?.filter(l => l.text) ?? null;
        tick();
    });
}

function writeStatus(text: string) {
    const now = Date.now();
    const current = getStatus();
    const wanted = truncate(text);

    if (state == null) {
        state = { original: current ?? null, written: null };
    } else if (state.written != null && current?.text && current.text !== state.written && now - lastWriteAt > 5000) {
        // user changed their status by hand while we were running: restore that one later instead
        state.original = current ?? null;
    }

    const expiresAt = Number(current?.expiresAtMs ?? 0);
    const expiringSoon = expiresAt - now < STATUS_REFRESH_MS;

    // Discord already shows this exact line (e.g. after a restart): adopt it instead of re-sending
    if (state.written == null && current?.text === wanted && !expiringSoon) {
        state.written = wanted;
        saveState();
        return;
    }

    // same lyric as what's up (ignoring punctuation/case): only re-send to keep it from expiring
    if (state.written != null && sameKey(state.written) === sameKey(wanted) && !expiringSoon) return;
    if (now - lastWriteAt < settings.store.minUpdateGap) return; // try again next tick

    try {
        CustomStatusSettings.updateSetting({
            text: wanted,
            emojiId: current?.emojiId ?? "0",
            emojiName: current?.emojiName ?? "",
            expiresAtMs: String(now + STATUS_TTL_MS),
            createdAtMs: String(now),
        });
        lastWriteAt = now;
        state.written = wanted;
        saveState();
    } catch (e) {
        logger.error("Failed to update custom status", e);
    }
}

function restoreStatus() {
    if (state == null) return;
    const { original, written } = state;
    state = null;
    saveState();

    if (!settings.store.restoreOnStop || written == null) return;
    // don't clobber a status the user set by hand in the meantime
    const current = getStatus();
    if (current?.text && current.text !== written) return;

    try {
        CustomStatusSettings.updateSetting(original ?? {
            text: "",
            emojiId: "0",
            emojiName: "",
            expiresAtMs: "0",
            createdAtMs: String(Date.now()),
        });
        lastWriteAt = Date.now();
    } catch (e) {
        logger.error("Failed to restore custom status", e);
    }
}

function stopShowing() {
    loadToken++;
    lyrics = null;
    lyricsLoading = false;
    currentTrackId = null;
    restoreStatus();
}

function tick() {
    if (!running) return;
    try {
        const { track, device, isPlaying } = SpotifyStore;

        // device can be missing from some events; only treat an explicitly inactive device as "stopped"
        if (!track?.id || device?.is_active === false || (!isPlaying && !settings.store.keepOnPause)) {
            stopShowing();
            return;
        }

        if (track.id !== currentTrackId) loadLyrics(track);
        if (lyricsLoading && Date.now() - loadStartedAt < LYRICS_WAIT_MS) return;

        const line = lyrics?.length ? findLine(lyrics, SpotifyStore.position) : null;
        const text = line?.text ?? getFallbackText(track);
        if (text) writeStatus(text);
    } catch (e) {
        logger.error("tick failed", e);
    }
}

export default definePlugin({
    name: "LyricsStatus",
    description: "Sets your custom status to the current Spotify lyric (lrclib.net)",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["UserSettingsAPI"],
    enabledByDefault: true,

    settings,

    flux: {
        SPOTIFY_PLAYER_STATE() {
            // the store handles this event too; let it update first
            setTimeout(tick, 0);
        },
    },

    async start() {
        running = true;

        // Recover from a previous session that ended while a lyric was showing.
        try {
            const saved = await DataStore.get<PersistedState>(STATE_KEY);
            if (saved && running) {
                const current = getStatus();
                const stillOurs = current?.text === saved.written || !current?.text;
                if (stillOurs) state = saved;
                else await DataStore.del(STATE_KEY);
            }
        } catch (e) {
            logger.error("Failed to load saved state", e);
        }

        if (!running) return;
        tickTimer = setInterval(tick, TICK_MS);
        tick();
    },

    stop() {
        running = false;
        if (tickTimer != null) clearInterval(tickTimer);
        tickTimer = null;
        stopShowing();
    },
});

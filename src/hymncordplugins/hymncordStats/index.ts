/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createStore, get, set } from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";

const logger = new Logger("HymncordStats");

// A database of its own, so the ID never ends up in settings backups or cloud sync and gets copied to another install
const store = createStore("HymncordStats", "state");
const STATE_KEY = "state";

const HOUR = 3_600_000;
const STARTUP_DELAY_MS = 20_000;
/** a restart within this long after a successful heartbeat with unchanged versions doesn't send another */
const STARTUP_MIN_GAP_MS = HOUR;
const RETRY_BASE_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

interface State {
    installId: string;
    lastSuccess: number;
    /** the payload of the last successful heartbeat, minus the ID; a difference means a version changed */
    lastSignature: string;
}

interface Heartbeat {
    install_id: string;
    client_type: "browser" | "desktop" | "unknown";
    hymncord_version: string;
    host_client: "discord" | "vesktop" | "equibop" | "hymndesktop" | "other" | "unknown";
    host_version: string;
}

const settings = definePluginSettings({
    intervalHours: {
        type: OptionType.SLIDER,
        description: "How often, in hours, Hymncord checks in while it's running.",
        markers: [1, 3, 6, 12, 24],
        default: 6,
        stickToMarkers: true,
        onChange: () => schedule(0),
    },
});

let state: State | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | undefined;
let failures = 0;
let started = false;

const cleanVersion = (v: unknown) => typeof v === "string" && /^[\w.+-]{1,32}$/.test(v) ? v : "unknown";

function readVersion(read: () => unknown) {
    try {
        return cleanVersion(read());
    } catch {
        return "unknown";
    }
}

function detectHost(): Omit<Heartbeat, "install_id"> {
    const hymncord_version = cleanVersion(VERSION);

    if (IS_DISCORD_DESKTOP)
        return { client_type: "desktop", hymncord_version, host_client: "discord", host_version: readVersion(() => DiscordNative.app.getVersion()) };

    if (IS_VESKTOP || IS_EQUIBOP) {
        let host_client: Heartbeat["host_client"] = IS_VESKTOP ? "vesktop" : "equibop";
        if (readVersion(() => VesktopNative.app.getName?.()) === "Hymndesktop") host_client = "hymndesktop";
        return { client_type: "desktop", hymncord_version, host_client, host_version: readVersion(() => VesktopNative.app.getVersion()) };
    }

    // the web build also runs inside third party desktop wrappers, which expose a global of their own
    if (window.legcord || window.armcord)
        return { client_type: "desktop", hymncord_version, host_client: "other", host_version: "unknown" };

    if (IS_WEB) return { client_type: "browser", hymncord_version, host_client: "discord", host_version: "unknown" };

    return { client_type: "unknown", hymncord_version, host_client: "unknown", host_version: "unknown" };
}

async function loadState(): Promise<State> {
    const saved = await get<State>(STATE_KEY, store);
    if (saved?.installId) return saved;

    const fresh: State = { installId: crypto.randomUUID(), lastSuccess: 0, lastSignature: "" };
    await set(STATE_KEY, fresh, store);
    return fresh;
}

function schedule(delay: number, minGap?: number) {
    clearTimeout(timer);
    if (started) timer = setTimeout(() => beat(minGap), Math.max(delay, 0));
}

/** sends a heartbeat unless one with the same versions went out less than minGap ago (default: the interval) */
async function beat(minGap = settings.store.intervalHours * HOUR) {
    timer = undefined;
    const interval = settings.store.intervalHours * HOUR;

    try {
        state ??= await loadState();
        const info = detectHost();
        const signature = JSON.stringify(info);

        const due = state.lastSuccess + (state.lastSignature === signature ? minGap : 0);
        if (Date.now() < due) return schedule(state.lastSuccess + interval - Date.now());

        controller = new AbortController();
        const timeout = setTimeout(() => controller?.abort(), REQUEST_TIMEOUT_MS);
        const res = await fetch(`${HYMNCORD_STATS_URL}/api/v1/heartbeat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ install_id: state.installId, ...info } satisfies Heartbeat),
            signal: controller.signal,
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
        }).finally(() => clearTimeout(timeout));

        // a 4xx means the server rejected this payload for good, retrying soon won't help
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        if (!res.ok) logger.warn(`Heartbeat rejected with HTTP ${res.status}`);

        state = { ...state, lastSuccess: Date.now(), lastSignature: signature };
        await set(STATE_KEY, state, store);
        failures = 0;
        schedule(interval);
    } catch (e) {
        if (!started) return;
        failures++;
        // only the first failure in a row is worth a log line, the rest are the same outage
        if (failures === 1) logger.warn("Heartbeat failed, will retry later", e);
        schedule(Math.min(RETRY_BASE_MS * 2 ** (failures - 1), interval));
    } finally {
        controller = undefined;
    }
}

export default definePlugin({
    name: "HymncordStats",
    description: "Sends an anonymous check in to Hymncord's usage statistics. Required in official builds, see About Hymncord for exactly what it sends.",
    authors: [HYMNCORD_AUTHOR],
    required: true,
    settings,

    start() {
        if (!HYMNCORD_STATS_URL || IS_REPORTER) return;
        started = true;
        // delayed so it never competes with Discord loading; a restart right after a check in doesn't send another
        schedule(STARTUP_DELAY_MS, STARTUP_MIN_GAP_MS);
    },

    stop() {
        started = false;
        clearTimeout(timer);
        timer = undefined;
        controller?.abort();
    },
});

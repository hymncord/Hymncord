/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// HymncordStats for Phoenix: the same anonymous check in as src/hymncordplugins/hymncordStats, to the same API.
// Hymncord for Phoenix bundles it and keeps it on (REQUIRED_PLUGINS in HymncordPhoenix's runtime).

declare const HYMNCORD_STATS_URL: string;
declare const HYMNCORD_VERSION: string;

const HOUR = 3_600_000;
const STARTUP_DELAY_MS = 20_000;
/** a restart within this long after a successful heartbeat with unchanged versions doesn't send another */
const STARTUP_MIN_GAP_MS = HOUR;
const RETRY_BASE_MS = 15 * 60_000;
/** phoenix.sleep waits at most an hour */
const MAX_SLEEP_MS = HOUR;

interface State {
    installId: string;
    lastSuccess: number;
    /** the payload of the last successful heartbeat, minus the ID; a difference means a version changed */
    lastSignature: string;
}

interface Heartbeat {
    install_id: string;
    client_type: "desktop" | "mobile" | "unknown";
    hymncord_version: string;
    host_client: "phoenix";
    host_version: string;
}

const settings = phoenix.settings.define({
    about: {
        type: "notice",
        title: "What this sends",
        description: "Every few hours: a random ID made on this device, whether Phoenix runs on desktop or a phone, and the Hymncord version. Nothing about you, your account or your messages, and no IP address is stored.",
    },
    intervalHours: {
        type: "number",
        title: "Check in every (hours)",
        description: "How often Hymncord checks in while Discord is running, from 1 to 24 hours.",
        default: 6,
    },
});

const intervalMs = () => Math.min(Math.max(Math.round(settings.intervalHours) || 6, 1), 24) * HOUR;

let unloaded = false;
phoenix.onUnload(() => { unloaded = true; });

/** sleeps in pieces phoenix.sleep allows, stopping early once the plugin is turned off */
async function wait(ms: number) {
    const until = Date.now() + ms;
    while (!unloaded && Date.now() < until) await phoenix.sleep(Math.min(until - Date.now(), MAX_SLEEP_MS));
}

/** QuickJS has no crypto, and the ID only needs to be unlikely to repeat, not secret */
function randomUUID() {
    const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
    hex[12] = "4";
    hex[16] = (8 + Math.floor(Math.random() * 4)).toString(16);
    const s = hex.join("");
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

function loadState(): State {
    const saved = phoenix.storage.get<State>("state");
    if (saved?.installId) return saved;
    const fresh: State = { installId: randomUUID(), lastSuccess: 0, lastSignature: "" };
    phoenix.storage.set("state", fresh);
    return fresh;
}

function info(): Omit<Heartbeat, "install_id"> {
    const platform = phoenix.platform as string;
    return {
        client_type: platform === "android" || platform === "ios" ? "mobile" : ["windows", "linux", "macos"].includes(platform) ? "desktop" : "unknown",
        hymncord_version: HYMNCORD_VERSION,
        host_client: "phoenix",
        // Phoenix doesn't tell plugins Phoenix's build number
        host_version: "unknown",
    };
}

/** sends a heartbeat unless one with the same versions went out less than minGap ago; returns how long to wait before the next */
async function beat(minGap: number, failures: number): Promise<{ next: number; failures: number; }> {
    let state = loadState();
    const payload = info();
    const signature = JSON.stringify(payload);

    const due = state.lastSuccess + (state.lastSignature === signature ? minGap : 0);
    if (Date.now() < due) return { next: state.lastSuccess + intervalMs() - Date.now(), failures };

    try {
        const res = await phoenix.fetch(`${HYMNCORD_STATS_URL}/api/v1/heartbeat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: { install_id: state.installId, ...payload } satisfies Heartbeat,
        });
        // a 4xx means the server rejected this payload for good, retrying soon won't help
        if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
        if (!res.ok) phoenix.log.warn(`Heartbeat rejected with HTTP ${res.status}`);

        state = { ...state, lastSuccess: Date.now(), lastSignature: signature };
        phoenix.storage.set("state", state);
        return { next: intervalMs(), failures: 0 };
    } catch (e) {
        // only the first failure in a row is worth a log line, the rest are the same outage
        if (failures === 0) phoenix.log.warn("Heartbeat failed, will retry later", String(e));
        return { next: Math.min(RETRY_BASE_MS * 2 ** failures, intervalMs()), failures: failures + 1 };
    }
}

async function run() {
    // delayed so it never competes with Discord loading; a restart right after a check in doesn't send another
    await wait(STARTUP_DELAY_MS);
    let minGap = STARTUP_MIN_GAP_MS;
    let failures = 0;
    while (!unloaded) {
        const result = await beat(minGap, failures);
        failures = result.failures;
        minGap = intervalMs();
        await wait(Math.max(result.next, 60_000));
    }
}

if (HYMNCORD_STATS_URL) run().catch(e => phoenix.log.error("Stats loop stopped", String(e)));

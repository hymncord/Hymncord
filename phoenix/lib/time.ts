/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Timers for Phoenix plugins. QuickJS has no setTimeout or setInterval, only phoenix.sleep (at most an hour).

let unloaded = false;
phoenix.onUnload(() => { unloaded = true; });

/** Whether the plugin was turned off; loops should stop. */
export const isUnloaded = () => unloaded;

/** Waits `ms`, in pieces phoenix.sleep allows, and returns early once the plugin is turned off. */
export async function wait(ms: number) {
    const until = Date.now() + ms;
    while (!unloaded && Date.now() < until) await phoenix.sleep(Math.max(1, Math.min(until - Date.now(), 3_600_000)));
}

/** Runs `fn` every `ms` until the plugin is turned off. Errors are logged and the loop keeps going. */
export function every(ms: number, fn: () => unknown, { now = false } = {}) {
    (async () => {
        if (!now) await wait(ms);
        while (!unloaded) {
            try {
                await fn();
            } catch (e) {
                phoenix.log.error(String(e));
            }
            await wait(ms);
        }
    })();
}

/** "45 min", "2 h 5 min", "3 days" */
export function formatMinutes(mins: number) {
    mins = Math.max(1, Math.round(mins));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
    return `${Math.round(h / 24)} days`;
}

/** 1234567 -> "1,234,567" (QuickJS has no Intl) */
export function groupDigits(n: number) {
    const [int, frac] = String(Math.abs(n)).split(".");
    return (n < 0 ? "-" : "") + int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? "." + frac : "");
}

const pad = (n: number) => String(n).padStart(2, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 14:05", in local time */
export const shortWhen = (ms: number) => {
    const d = new Date(ms);
    return `${DAYS[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "2026-12-14" in local time */
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

let discordReady: Promise<void> | null = null;

/** Resolves once phoenix.discord can make requests: until Phoenix made one of its own there's no session. */
export function whenDiscordReady() {
    return discordReady ??= (async () => {
        while (!unloaded) {
            try {
                // me() can answer from Phoenix's cache before requests work, so ask Discord itself
                if ((await phoenix.discord.get("/users/@me")).ok) return;
            } catch { }
            await wait(2000);
        }
    })();
}

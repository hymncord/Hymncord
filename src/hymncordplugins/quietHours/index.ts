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
import { showToast } from "@webpack/common";

interface QuietState {
    /** status to go back to when quiet hours end */
    previous: string;
}

const STORE_KEY = "QuietHours_state";
const StatusSettings = getUserSettingLazy<string>("status", "status")!;
const logger = new Logger("QuietHours");
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const settings = definePluginSettings({
    start: {
        type: OptionType.STRING,
        description: "When quiet hours start (24-hour time, like 23:00)",
        default: "23:00",
        isValid: (v: string) => TIME_RE.test(v.trim()) || "Use 24-hour time like 23:00",
    },
    end: {
        type: OptionType.STRING,
        description: "When quiet hours end (24-hour time, like 08:00)",
        default: "08:00",
        isValid: (v: string) => TIME_RE.test(v.trim()) || "Use 24-hour time like 08:00",
    },
    status: {
        type: OptionType.SELECT,
        description: "Status to use during quiet hours",
        options: [
            { label: "Do Not Disturb", value: "dnd", default: true },
            { label: "Idle", value: "idle" },
            { label: "Invisible", value: "invisible" },
        ],
    },
    weekendsToo: {
        type: OptionType.BOOLEAN,
        description: "Also use quiet hours on Friday and Saturday nights",
        default: true,
    },
});

let state: QuietState | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

const save = () => (state ? DataStore.set(STORE_KEY, state) : DataStore.del(STORE_KEY))
    .catch(e => logger.error("Failed to save", e));

const minutesOf = (hhmm: string) => {
    const m = TIME_RE.exec(hhmm.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Is `date` inside the quiet window? Handles windows that cross midnight. */
export function isQuiet(date: Date, start: string, end: string, weekendsToo: boolean) {
    const s = minutesOf(start), e = minutesOf(end);
    if (s == null || e == null || s === e) return false;
    const now = date.getHours() * 60 + date.getMinutes();
    const crossesMidnight = s > e;
    const inside = crossesMidnight ? now >= s || now < e : now >= s && now < e;
    if (!inside || weekendsToo) return inside;

    // the night "belongs" to the day it started on
    const night = new Date(date);
    if (crossesMidnight && now < e) night.setDate(night.getDate() - 1);
    const day = night.getDay(); // 5 = Friday, 6 = Saturday
    return day !== 5 && day !== 6;
}

async function check() {
    const { start, end, status, weekendsToo } = settings.store;
    const quiet = isQuiet(new Date(), start, end, weekendsToo);
    const current = StatusSettings.getSetting();

    if (quiet && !state) {
        state = { previous: current === status ? "online" : current ?? "online" };
        save();
        if (current !== status) {
            await StatusSettings.updateSetting(status);
            showToast({ text: `Quiet hours until ${end}.`, variant: "success" });
        }
    } else if (!quiet && state) {
        const { previous } = state;
        state = null;
        save();
        // only switch back if you didn't change your status yourself overnight
        if (current === status) await StatusSettings.updateSetting(previous);
    }
}

export default definePlugin({
    name: "QuietHours",
    description: "Automatically switch to Do Not Disturb at night (or any hours you pick) and back in the morning",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["UserSettingsAPI"],
    tags: ["Utility", "Notifications"],
    settings,

    async start() {
        state = (await DataStore.get<QuietState>(STORE_KEY)) ?? null;
        await check();
        timer = setInterval(() => void check().catch(e => logger.error(e)), 30_000);
    },

    stop() {
        if (timer) clearInterval(timer);
        timer = null;
    },
});

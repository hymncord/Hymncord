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

import { isQuiet, TIME_RE } from "./schedule";

interface QuietState {
    /** status to go back to when quiet hours end */
    previous: string;
}

const STORE_KEY = "QuietHours_state";
const StatusSettings = getUserSettingLazy<string>("status", "status")!;
const logger = new Logger("QuietHours");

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

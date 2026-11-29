/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import * as DataStore from "@api/DataStore";
import { getUserSettingLazy } from "@api/UserSettings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";
import { showToast } from "@webpack/common";

interface DndState {
    endsAt: number;
    /** status to go back to */
    previous: string;
}

const STORE_KEY = "DndTimer_state";
const StatusSettings = getUserSettingLazy<string>("status", "status")!;
const logger = new Logger("DndTimer");

let state: DndState | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const save = () => (state ? DataStore.set(STORE_KEY, state) : DataStore.del(STORE_KEY))
    .catch(e => logger.error("Failed to save", e));

function clearTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
}

async function end(announce: boolean) {
    clearTimer();
    if (!state) return;
    const { previous } = state;
    state = null;
    save();

    // only switch back if you're still on DND, so we never undo a status you picked yourself
    if (StatusSettings.getSetting() !== "dnd") return;
    await StatusSettings.updateSetting(previous);
    if (announce) showToast({ text: "Do Not Disturb is over, you're back.", variant: "success" });
}

function schedule() {
    clearTimer();
    if (!state) return;
    // setTimeout can't handle very long delays, so re-check at most every hour
    const wait = Math.min(state.endsAt - Date.now(), 3_600_000);
    timer = setTimeout(() => (Date.now() >= (state?.endsAt ?? 0) ? end(true) : schedule()), Math.max(0, wait));
}

const minsLeft = () => Math.max(1, Math.ceil(((state?.endsAt ?? 0) - Date.now()) / 60_000));

export default definePlugin({
    name: "DndTimer",
    description: "Go Do Not Disturb for a while with /dnd, then automatically switch back to your old status",
    authors: [HYMNCORD_AUTHOR],
    enabledByDefault: true,
    dependencies: ["CommandsAPI", "UserSettingsAPI"],
    tags: ["Utility", "Notifications"],

    commands: [{
        name: "dnd",
        description: "Do Not Disturb for some minutes (0 ends it, empty shows the time left)",
        inputType: ApplicationCommandInputType.BUILT_IN,
        options: [{ name: "minutes", description: "How long to stay on Do Not Disturb (0 to end now)", type: ApplicationCommandOptionType.INTEGER, required: false }],
        async execute(opts, { channel }) {
            const reply = (content: string) => sendBotMessage(channel.id, { content });
            const raw = findOption<string | number>(opts, "minutes");

            if (raw == null) {
                return reply(state ? `You're on Do Not Disturb for ${minsLeft()} more min.` : "No timer running. Start one with `/dnd 60`.");
            }

            const minutes = Number(raw);
            if (!Number.isFinite(minutes) || minutes < 0 || minutes > 7 * 24 * 60) {
                return reply("Pick a number of minutes up to a week (10080), or 0 to end it.");
            }

            if (minutes === 0) {
                if (!state) return reply("You're not on a Do Not Disturb timer.");
                await end(false);
                return reply("Do Not Disturb ended.");
            }

            const current = StatusSettings.getSetting();
            // extending a running timer keeps the original status to go back to
            const previous = state?.previous ?? (current === "dnd" ? "online" : current ?? "online");
            state = { endsAt: Date.now() + minutes * 60_000, previous };
            save();
            if (current !== "dnd") await StatusSettings.updateSetting("dnd");
            schedule();
            return reply(`Do Not Disturb for ${minutes} min. You'll go back to ${previous === "invisible" ? "invisible" : previous} after.`);
        },
    }],

    async start() {
        state = (await DataStore.get<DndState>(STORE_KEY)) ?? null;
        if (state) schedule(); // ends right away if it ran out while Discord was closed
    },

    stop() {
        clearTimer();
    },
});

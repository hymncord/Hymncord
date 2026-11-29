/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { showNotification } from "@api/Notifications";
import { getUserSettingLazy } from "@api/UserSettings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin from "@utils/types";

const StatusSettings = getUserSettingLazy<string>("status", "status")!;

interface Session {
    focusMin: number;
    breakMin: number;
    rounds: number;
    round: number;
    phase: "focus" | "break";
    phaseEndsAt: number;
    /** status to go back to after the session */
    previous: string;
}

let session: Session | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function setStatus(status: string) {
    if (StatusSettings.getSetting() !== status) await StatusSettings.updateSetting(status);
}

function schedule() {
    if (timer) clearTimeout(timer);
    if (session) timer = setTimeout(advance, Math.max(0, session.phaseEndsAt - Date.now()));
}

async function finish(notify: boolean) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!session) return;
    const { previous, rounds } = session;
    session = null;
    // only switch back if you're still on the DND we set
    if (StatusSettings.getSetting() === "dnd") await StatusSettings.updateSetting(previous);
    if (notify) showNotification({ title: "Pomodoro done", body: `You finished ${rounds} focus round${rounds === 1 ? "" : "s"}. Nice work!` });
}

async function advance() {
    const s = session;
    if (!s) return;

    if (s.phase === "focus") {
        if (s.round >= s.rounds) return finish(true);
        s.phase = "break";
        s.phaseEndsAt = Date.now() + s.breakMin * 60_000;
        await setStatus(s.previous);
        showNotification({ title: "Break time", body: `Round ${s.round} of ${s.rounds} done. Take ${s.breakMin} minutes off.` });
    } else {
        s.round++;
        s.phase = "focus";
        s.phaseEndsAt = Date.now() + s.focusMin * 60_000;
        await setStatus("dnd");
        showNotification({ title: "Back to focus", body: `Round ${s.round} of ${s.rounds}: ${s.focusMin} minutes, Do Not Disturb is on.` });
    }
    schedule();
}

const left = () => Math.max(1, Math.ceil(((session?.phaseEndsAt ?? 0) - Date.now()) / 60_000));

const num = (opts: any[], name: string, def: number, min: number, max: number) => {
    const n = Number(findOption(opts, name, def));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

export default definePlugin({
    name: "Pomodoro",
    description: "Focus timer: /pomodoro turns on Do Not Disturb for focus rounds with short breaks in between",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["CommandsAPI", "UserSettingsAPI"],
    tags: ["Utility"],

    commands: [
        {
            name: "pomodoro",
            description: "Start a focus session (25 min focus, 5 min break, 4 rounds by default) or see how it's going",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                { name: "focus", description: "Minutes per focus round (default 25)", type: ApplicationCommandOptionType.INTEGER, required: false },
                { name: "break", description: "Minutes per break (default 5)", type: ApplicationCommandOptionType.INTEGER, required: false },
                { name: "rounds", description: "How many focus rounds (default 4)", type: ApplicationCommandOptionType.INTEGER, required: false },
            ],
            async execute(opts, { channel }) {
                const reply = (content: string) => sendBotMessage(channel.id, { content });

                if (session && !opts.length) {
                    return reply(`${session.phase === "focus" ? "Focus" : "Break"}, round ${session.round} of ${session.rounds}: ${left()} min left. Stop with \`/pomodorostop\`.`);
                }

                const previousSession = session;
                const current = StatusSettings.getSetting();
                session = {
                    focusMin: num(opts, "focus", 25, 1, 180),
                    breakMin: num(opts, "break", 5, 1, 60),
                    rounds: num(opts, "rounds", 4, 1, 12),
                    round: 1,
                    phase: "focus",
                    phaseEndsAt: 0,
                    // restarting keeps the status you had before the first session
                    previous: previousSession?.previous ?? (current === "dnd" ? "online" : current ?? "online"),
                };
                session.phaseEndsAt = Date.now() + session.focusMin * 60_000;
                await setStatus("dnd");
                schedule();
                return reply(`Focus! ${session.focusMin} minutes on Do Not Disturb, then a ${session.breakMin} minute break. ${session.rounds} rounds.`);
            },
        },
        {
            name: "pomodorostop",
            description: "Stop the current focus session",
            inputType: ApplicationCommandInputType.BUILT_IN,
            async execute(_, { channel }) {
                if (!session) return sendBotMessage(channel.id, { content: "No focus session is running." });
                await finish(false);
                return sendBotMessage(channel.id, { content: "Focus session stopped." });
            },
        },
    ],

    stop() {
        void finish(false);
    },
});

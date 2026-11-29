/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, sendBotMessage } from "@api/Commands";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin, { OptionType } from "@utils/types";

const STORE_KEY = "TakeABreak_today";
const TICK_MS = 60_000;
/** no keyboard/mouse for this long and the window isn't focused = you're away */
const IDLE_AFTER_MS = 3 * 60_000;

const settings = definePluginSettings({
    remindAfter: {
        type: OptionType.SLIDER,
        description: "Remind me to take a break after this many minutes on Discord without one",
        markers: [30, 45, 60, 90, 120, 180],
        default: 90,
        stickToMarkers: true,
    },
    breakLength: {
        type: OptionType.SLIDER,
        description: "Minutes away from Discord that count as a break",
        markers: [3, 5, 10, 15, 20],
        default: 5,
        stickToMarkers: true,
    },
});

interface Today { date: string; minutes: number; }

let today: Today = { date: "", minutes: 0 };
let streak = 0; // active minutes since your last break
let awayFor = 0; // minutes away in a row
let lastInput = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;

const dateKey = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
const onInput = () => { lastInput = Date.now(); };
const fmt = (mins: number) => mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`;

function tick() {
    if (today.date !== dateKey()) today = { date: dateKey(), minutes: 0 };

    const active = document.hasFocus() || Date.now() - lastInput < IDLE_AFTER_MS;
    if (!active) {
        awayFor++;
        if (awayFor >= settings.store.breakLength) streak = 0;
        return;
    }

    awayFor = 0;
    streak++;
    today.minutes++;
    DataStore.set(STORE_KEY, today);

    if (streak >= settings.store.remindAfter) {
        streak = 0; // next nudge after another full stretch
        showNotification({
            title: "Time for a break?",
            body: `You've been on Discord for ${fmt(settings.store.remindAfter)} straight. Stand up, stretch, drink some water.`,
        });
    }
}

export default definePlugin({
    name: "TakeABreak",
    description: "Gently reminds you to take a break after a long stretch on Discord, and shows today's time with /screentime",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["CommandsAPI"],
    tags: ["Utility"],
    settings,

    commands: [{
        name: "screentime",
        description: "How long you've used Discord today",
        inputType: ApplicationCommandInputType.BUILT_IN,
        execute(_, { channel }) {
            if (today.date !== dateKey()) today = { date: dateKey(), minutes: 0 };
            sendBotMessage(channel.id, {
                content: `Today you've been on Discord for **${fmt(today.minutes)}**. Current stretch without a break: ${fmt(streak)}.`,
            });
        },
    }],

    async start() {
        const saved = await DataStore.get<Today>(STORE_KEY);
        today = saved?.date === dateKey() ? saved : { date: dateKey(), minutes: 0 };
        for (const ev of ["keydown", "pointermove", "wheel"]) window.addEventListener(ev, onInput, { passive: true });
        timer = setInterval(tick, TICK_MS);
    },

    stop() {
        for (const ev of ["keydown", "pointermove", "wheel"]) window.removeEventListener(ev, onInput);
        if (timer) clearInterval(timer);
        timer = null;
    },
});

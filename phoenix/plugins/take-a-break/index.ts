/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// TakeABreak for Phoenix, like src/hymncordplugins/takeABreak: a nudge after a long stretch, and /screentime.
// Phoenix doesn't let plugins see the keyboard or mouse, so "away" is what Discord itself decides: it marks you
// idle after a few minutes without input, and this plugin watches the presence Phoenix sends for that.

import { dateKey, every, formatMinutes } from "../../lib/time";

const settings = phoenix.settings.define({
    remindAfter: { type: "number", title: "Remind after (minutes)", description: "Remind me to take a break after this many minutes on Discord without one", default: 90 },
    breakLength: { type: "number", title: "Break length (minutes)", description: "Minutes away from Discord that count as a break", default: 5 },
});

interface Today { date: string; minutes: number; }

let today: Today = phoenix.storage.get<Today>("today") ?? { date: "", minutes: 0 };
let streak = 0; // active minutes since your last break
let awayFor = 0; // minutes away in a row
let idle = false;

// Phoenix tells Discord you went idle or came back with a presence update (opcode 3)
phoenix.gateway.onSend(3, p => {
    idle = p?.status === "idle" || p?.afk === true;
});

const clamp = (v: number, def: number, min: number, max: number) => Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;

every(60_000, () => {
    if (today.date !== dateKey()) today = { date: dateKey(), minutes: 0 };

    if (idle) {
        awayFor++;
        if (awayFor >= clamp(settings.breakLength, 5, 1, 120)) streak = 0;
        return;
    }

    awayFor = 0;
    streak++;
    today.minutes++;
    phoenix.storage.set("today", today);

    const after = clamp(settings.remindAfter, 90, 10, 600);
    if (streak >= after) {
        streak = 0; // next nudge after another full stretch
        phoenix.ui.notify({
            title: "Time for a break?",
            body: `You've been on Discord for ${formatMinutes(after)} straight. Stand up, stretch, drink some water.`,
            durationMs: 30_000,
        });
    }
});

phoenix.commands.register({
    name: "screentime",
    description: "How long you've used Discord today",
    execute(_args, ctx) {
        if (today.date !== dateKey()) today = { date: dateKey(), minutes: 0 };
        const fmt = (m: number) => m < 1 ? "0 min" : formatMinutes(m);
        ctx.reply(`Today you've been on Discord for **${fmt(today.minutes)}**. Current stretch without a break: ${fmt(streak)}.`);
    },
});

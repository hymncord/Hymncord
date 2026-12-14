/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Reminders for Phoenix, like src/hymncordplugins/reminders: "Remind me about this" in the message menu,
// /remindme, /reminders and /unremind.

import { parseDuration } from "../../../src/hymncordplugins/reminders/duration";
import { every, formatMinutes, shortWhen } from "../../lib/time";

interface Reminder {
    id: string;
    /** unix ms */
    at: number;
    text: string;
    channelId?: string;
    guildId?: string | null;
    messageId?: string;
}

const load = () => phoenix.storage.get<Reminder[]>("list") ?? [];
const save = (list: Reminder[]) => phoenix.storage.set("list", list);
const formatIn = (ms: number) => formatMinutes(ms / 60_000);

function add(r: Omit<Reminder, "id">) {
    const list = load();
    list.push({ ...r, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
    list.sort((a, b) => a.at - b.at);
    save(list);
}

async function guildOf(channelId: string) {
    try {
        const res = await phoenix.discord.get(`/channels/${channelId}`);
        return res.ok ? res.json<{ guild_id?: string; }>().guild_id ?? null : null;
    } catch {
        return null;
    }
}

function jumpTo(r: Reminder) {
    if (!r.channelId) return;
    try {
        phoenix.ui.openUrl?.(`discord://-/channels/${r.guildId ?? "@me"}/${r.channelId}${r.messageId ? `/${r.messageId}` : ""}`);
    } catch (e) {
        phoenix.log.warn("Couldn't open the reminder's channel", String(e));
    }
}

// also catches up on anything that came due while Discord was closed
every(15_000, () => {
    const now = Date.now();
    const list = load();
    const due = list.filter(r => r.at <= now);
    if (!due.length) return;
    save(list.filter(r => r.at > now));
    for (const r of due) {
        phoenix.ui.notify({
            title: now - r.at > 2 * 60_000 ? "Reminder (missed while Discord was closed)" : "Reminder",
            body: r.text || "You asked to be reminded about this.",
            durationMs: 0,
            onPress: r.channelId ? () => jumpTo(r) : undefined,
        });
    }
}, { now: true });

const PRESETS: [string, number][] = [
    ["In 20 minutes", 20 * 60_000],
    ["In 1 hour", 3_600_000],
    ["In 3 hours", 3 * 3_600_000],
    ["Tomorrow", 24 * 3_600_000],
];

async function remindAboutMessage(ctx: Phoenix.MessageContext, ms: number) {
    const m = ctx.message;
    const author = m?.author?.global_name ?? m?.author?.username ?? "someone";
    const preview = m?.content?.trim().slice(0, 120);
    add({
        at: Date.now() + ms,
        text: preview ? `Message from ${author}: ${preview}` : `Message from ${author}`,
        channelId: ctx.channelId ?? undefined,
        guildId: ctx.channelId ? await guildOf(ctx.channelId) : null,
        messageId: ctx.messageId,
    });
    phoenix.ui.toast(`I'll remind you in ${formatIn(ms)}.`);
}

phoenix.ui.addMessageAction({
    label: "Remind me about this",
    children: PRESETS.map(([label, ms]) => ({ label, onPress: ctx => void remindAboutMessage(ctx, ms) })),
    // phones show no submenus yet, so a press there sets the shortest one
    onPress: ctx => void remindAboutMessage(ctx, PRESETS[0][1]),
});

phoenix.commands.register({
    name: "remindme",
    description: "Remind yourself about something later",
    options: [
        { name: "in", description: "When, like 20m, 2h, 1h30m or 1d", type: "text", required: true },
        { name: "about", description: "What to remind you about", type: "text" },
    ],
    async execute(_args, ctx) {
        const ms = parseDuration(String(ctx.options?.in ?? ""));
        if (ms == null) return void ctx.reply("I didn't understand that time. Try something like `20m`, `2h`, `1h30m` or `1d`.");
        if (ms > 365 * 86_400_000) return void ctx.reply("That's more than a year away. Pick something sooner.");
        const text = String(ctx.options?.about ?? "").trim();
        add({ at: Date.now() + ms, text, channelId: ctx.channelId ?? undefined, guildId: ctx.channelId ? await guildOf(ctx.channelId) : null });
        ctx.reply(`Got it. I'll remind you in ${formatIn(ms)}${text ? `: ${text}` : "."}`);
    },
});

phoenix.commands.register({
    name: "reminders",
    description: "List your upcoming reminders",
    execute(_args, ctx) {
        const list = load();
        if (!list.length) return void ctx.reply("You have no reminders. Add one with `/remindme` or from a message's menu.");
        const lines = list.map((r, i) => `**${i + 1}.** ${shortWhen(r.at)} (in ${formatIn(r.at - Date.now())}): ${r.text || "no note"}`);
        ctx.reply(`${lines.join("\n")}\n\nCancel one with \`/unremind\`.`);
    },
});

phoenix.commands.register({
    name: "unremind",
    description: "Cancel a reminder (see the numbers in /reminders)",
    options: [{ name: "number", description: "Which reminder to cancel", type: "integer", required: true, minValue: 1 }],
    execute(_args, ctx) {
        const n = Number(ctx.options?.number ?? 0);
        const list = load();
        const r = list[n - 1];
        if (!r) return void ctx.reply(`There's no reminder number ${n}. Check \`/reminders\`.`);
        list.splice(n - 1, 1);
        save(list);
        ctx.reply(`Cancelled reminder ${n}${r.text ? `: ${r.text}` : ""}.`);
    },
});

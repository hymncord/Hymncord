/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import definePlugin from "@utils/types";
import { Message } from "@vencord/discord-types";
import { ChannelStore, Menu, NavigationRouter, showToast } from "@webpack/common";

interface Reminder {
    id: string;
    /** unix ms */
    at: number;
    text: string;
    channelId?: string;
    guildId?: string | null;
    messageId?: string;
}

const STORE_KEY = "Reminders_list";
const CHECK_EVERY_MS = 15_000;
const logger = new Logger("Reminders");

let reminders: Reminder[] = [];
let timer: ReturnType<typeof setInterval> | null = null;

const save = () => DataStore.set(STORE_KEY, reminders).catch(e => logger.error("Failed to save reminders", e));

/** "20m", "2h", "1h30m", "1d", "45" (minutes) -> milliseconds */
export function parseDuration(input: string): number | null {
    const s = input.trim().toLowerCase();
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s) * 60_000;
    const units: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
    let total = 0;
    let matched = "";
    for (const [part, n, u] of s.matchAll(/(\d+(?:\.\d+)?)\s*(w|d|h|m|s)[a-z]*/g)) {
        total += Number(n) * units[u];
        matched += part;
    }
    // reject leftovers like "2 bananas"
    return total > 0 && matched.replace(/\s/g, "") === s.replace(/\s/g, "") ? total : null;
}

function formatIn(ms: number) {
    const mins = Math.max(1, Math.round(ms / 60_000));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
    return `${Math.round(h / 24)} days`;
}

const when = (r: Reminder) => new Date(r.at).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });

function add(r: Omit<Reminder, "id">) {
    reminders.push({ ...r, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
    reminders.sort((a, b) => a.at - b.at);
    save();
}

function jumpTo(r: Reminder) {
    if (!r.channelId) return;
    NavigationRouter.transitionTo(`/channels/${r.guildId ?? "@me"}/${r.channelId}${r.messageId ? `/${r.messageId}` : ""}`);
}

function fireDue() {
    const now = Date.now();
    const due = reminders.filter(r => r.at <= now);
    if (!due.length) return;
    reminders = reminders.filter(r => r.at > now);
    save();

    for (const r of due) {
        const late = now - r.at > 2 * 60_000;
        showNotification({
            title: late ? "Reminder (missed while Discord was closed)" : "Reminder",
            body: r.text || "You asked to be reminded about this.",
            onClick: () => jumpTo(r),
        });
    }
}

function remindAboutMessage(message: Message, ms: number) {
    const channel = ChannelStore.getChannel(message.channel_id);
    const preview = message.content?.trim().slice(0, 120);
    add({
        at: Date.now() + ms,
        text: preview ? `Message from ${message.author?.username ?? "someone"}: ${preview}` : `Message from ${message.author?.username ?? "someone"}`,
        channelId: message.channel_id,
        guildId: channel?.guild_id ?? null,
        messageId: message.id,
    });
    showToast({ text: `I'll remind you in ${formatIn(ms)}.`, variant: "success" });
}

const PRESETS: [string, number][] = [
    ["In 20 minutes", 20 * 60_000],
    ["In 1 hour", 3_600_000],
    ["In 3 hours", 3 * 3_600_000],
    ["Tomorrow", 24 * 3_600_000],
];

const messageCtxPatch: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message) return;
    const group = findGroupChildrenByChildId("copy-text", children) ?? children;
    group.push(
        <Menu.MenuItem id="hc-remind-me" label="Remind me about this">
            {PRESETS.map(([label, ms]) => (
                <Menu.MenuItem
                    key={label}
                    id={`hc-remind-${ms}`}
                    label={label}
                    action={() => remindAboutMessage(message, ms)}
                />
            ))}
        </Menu.MenuItem>
    );
};

export default definePlugin({
    name: "Reminders",
    description: "Get reminded about a message later (right-click it) or anything else with /remindme",
    authors: [HYMNCORD_AUTHOR],
    enabledByDefault: true,
    dependencies: ["CommandsAPI"],
    tags: ["Utility", "Chat"],

    contextMenus: {
        "message": messageCtxPatch,
    },

    commands: [
        {
            name: "remindme",
            description: "Remind yourself about something later",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                { name: "in", description: "When, like 20m, 2h, 1h30m or 1d", type: ApplicationCommandOptionType.STRING, required: true },
                { name: "about", description: "What to remind you about", type: ApplicationCommandOptionType.STRING, required: false },
            ],
            execute(opts, { channel }) {
                const ms = parseDuration(findOption(opts, "in", ""));
                if (ms == null) return sendBotMessage(channel.id, { content: "I didn't understand that time. Try something like `20m`, `2h`, `1h30m` or `1d`." });
                if (ms > 365 * 86_400_000) return sendBotMessage(channel.id, { content: "That's more than a year away. Pick something sooner." });

                const text = findOption<string>(opts, "about", "")?.trim() ?? "";
                add({ at: Date.now() + ms, text, channelId: channel.id, guildId: channel.guild_id ?? null });
                return sendBotMessage(channel.id, { content: `Got it. I'll remind you in ${formatIn(ms)}${text ? `: ${text}` : "."}` });
            },
        },
        {
            name: "reminders",
            description: "List your upcoming reminders",
            inputType: ApplicationCommandInputType.BUILT_IN,
            execute(_, { channel }) {
                if (!reminders.length) return sendBotMessage(channel.id, { content: "You have no reminders. Add one with `/remindme` or by right-clicking a message." });
                const lines = reminders.map((r, i) => `**${i + 1}.** ${when(r)} (in ${formatIn(r.at - Date.now())}): ${r.text || "no note"}`);
                return sendBotMessage(channel.id, { content: `${lines.join("\n")}\n\nCancel one with \`/unremind\`.` });
            },
        },
        {
            name: "unremind",
            description: "Cancel a reminder (see the numbers in /reminders)",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [{ name: "number", description: "Which reminder to cancel", type: ApplicationCommandOptionType.INTEGER, required: true }],
            execute(opts, { channel }) {
                const n = Number(findOption(opts, "number", 0));
                const r = reminders[n - 1];
                if (!r) return sendBotMessage(channel.id, { content: `There's no reminder number ${n}. Check \`/reminders\`.` });
                reminders.splice(n - 1, 1);
                save();
                return sendBotMessage(channel.id, { content: `Cancelled reminder ${n}${r.text ? `: ${r.text}` : ""}.` });
            },
        },
    ],

    async start() {
        reminders = (await DataStore.get<Reminder[]>(STORE_KEY)) ?? [];
        fireDue(); // catch up on anything that came due while Discord was closed
        timer = setInterval(fireDue, CHECK_EVERY_MS);
    },

    stop() {
        if (timer) clearInterval(timer);
        timer = null;
    },
});

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// DndTimer for Phoenix, like src/hymncordplugins/dndTimer: /dnd 60 goes Do Not Disturb, then back.

import { getStatus, setStatus, Status, statusName } from "../../lib/status";
import { every, whenDiscordReady } from "../../lib/time";

interface DndState {
    endsAt: number;
    /** status to go back to */
    previous: Status;
}

const load = () => phoenix.storage.get<DndState>("state") ?? null;
const save = (s: DndState | null) => s ? phoenix.storage.set("state", s) : phoenix.storage.delete("state");
const minsLeft = (s: DndState) => Math.max(1, Math.ceil((s.endsAt - Date.now()) / 60_000));

async function end(announce: boolean) {
    const state = load();
    if (!state) return;
    save(null);
    // only switch back if you're still on DND, so we never undo a status you picked yourself
    if (await getStatus() !== "dnd") return;
    await setStatus(state.previous);
    if (announce) phoenix.ui.toast("Do Not Disturb is over, you're back.");
}

// also ends a timer that ran out while Discord was closed
every(30_000, async () => {
    const state = load();
    if (state && Date.now() >= state.endsAt) {
        await whenDiscordReady();
        await end(true);
    }
}, { now: true });

phoenix.commands.register({
    name: "dnd",
    description: "Do Not Disturb for some minutes (0 ends it, empty shows the time left)",
    options: [{ name: "minutes", description: "How long to stay on Do Not Disturb (0 to end now)", type: "integer", minValue: 0, maxValue: 10080 }],
    async execute(_args, ctx) {
        const state = load();
        const minutes = ctx.options?.minutes as number | undefined;

        if (minutes === undefined)
            return void ctx.reply(state ? `You're on Do Not Disturb for ${minsLeft(state)} more min.` : "No timer running. Start one with `/dnd 60`.");

        try {
            if (minutes === 0) {
                if (!state) return void ctx.reply("You're not on a Do Not Disturb timer.");
                await end(false);
                return void ctx.reply("Do Not Disturb ended.");
            }

            const current = await getStatus();
            // extending a running timer keeps the original status to go back to
            const previous = state?.previous ?? (current === "dnd" ? "online" : current);
            save({ endsAt: Date.now() + minutes * 60_000, previous });
            if (current !== "dnd") await setStatus("dnd");
            ctx.reply(`Do Not Disturb for ${minutes} min. You'll go back to ${statusName(previous)} after.`);
        } catch (e) {
            ctx.reply(`Couldn't change your status: ${(e as Error).message}`);
        }
    },
});

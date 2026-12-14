/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Pomodoro for Phoenix, like src/hymncordplugins/pomodoro: focus rounds on Do Not Disturb with breaks between.

import { getStatus, setStatus, Status } from "../../lib/status";
import { every, whenDiscordReady } from "../../lib/time";

interface Session {
    focusMin: number;
    breakMin: number;
    rounds: number;
    round: number;
    phase: "focus" | "break";
    phaseEndsAt: number;
    /** status to go back to after the session */
    previous: Status;
}

// kept in storage so a session survives turning the plugin off and on, or a restart
const load = () => phoenix.storage.get<Session>("session") ?? null;
const save = (s: Session | null) => s ? phoenix.storage.set("session", s) : phoenix.storage.delete("session");
const left = (s: Session) => Math.max(1, Math.ceil((s.phaseEndsAt - Date.now()) / 60_000));
const notify = (title: string, body: string) => phoenix.ui.notify({ title, body, durationMs: 15_000 });

async function finish(announce: boolean) {
    const s = load();
    if (!s) return;
    save(null);
    // only switch back if you're still on the DND we set
    if (await getStatus() === "dnd") await setStatus(s.previous);
    if (announce) notify("Pomodoro done", `You finished ${s.rounds} focus round${s.rounds === 1 ? "" : "s"}. Nice work!`);
}

async function advance() {
    const s = load();
    if (!s || Date.now() < s.phaseEndsAt) return;
    await whenDiscordReady();

    if (s.phase === "focus") {
        if (s.round >= s.rounds) return finish(true);
        s.phase = "break";
        s.phaseEndsAt = Date.now() + s.breakMin * 60_000;
        save(s);
        if (await getStatus() === "dnd") await setStatus(s.previous);
        notify("Break time", `Round ${s.round} of ${s.rounds} done. Take ${s.breakMin} minutes off.`);
    } else {
        s.round++;
        s.phase = "focus";
        s.phaseEndsAt = Date.now() + s.focusMin * 60_000;
        save(s);
        await setStatus("dnd");
        notify("Back to focus", `Round ${s.round} of ${s.rounds}: ${s.focusMin} minutes, Do Not Disturb is on.`);
    }
}

every(15_000, advance);

const num = (v: unknown, def: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;

phoenix.commands.register({
    name: "pomodoro",
    description: "Start a focus session (25 min focus, 5 min break, 4 rounds by default) or see how it's going",
    options: [
        { name: "focus", description: "Minutes per focus round (default 25)", type: "integer", minValue: 1, maxValue: 180 },
        { name: "break", description: "Minutes per break (default 5)", type: "integer", minValue: 1, maxValue: 60 },
        { name: "rounds", description: "How many focus rounds (default 4)", type: "integer", minValue: 1, maxValue: 12 },
    ],
    async execute(_args, ctx) {
        const opts = ctx.options ?? {};
        const running = load();
        if (running && !Object.keys(opts).length)
            return void ctx.reply(`${running.phase === "focus" ? "Focus" : "Break"}, round ${running.round} of ${running.rounds}: ${left(running)} min left. Stop with \`/pomodorostop\`.`);

        try {
            const current = await getStatus();
            const s: Session = {
                focusMin: num(opts.focus, 25, 1, 180),
                breakMin: num(opts.break, 5, 1, 60),
                rounds: num(opts.rounds, 4, 1, 12),
                round: 1,
                phase: "focus",
                phaseEndsAt: 0,
                // restarting keeps the status you had before the first session
                previous: running?.previous ?? (current === "dnd" ? "online" : current),
            };
            s.phaseEndsAt = Date.now() + s.focusMin * 60_000;
            save(s);
            if (current !== "dnd") await setStatus("dnd");
            ctx.reply(`Focus! ${s.focusMin} minutes on Do Not Disturb, then a ${s.breakMin} minute break. ${s.rounds} rounds.`);
        } catch (e) {
            ctx.reply(`Couldn't change your status: ${(e as Error).message}`);
        }
    },
});

phoenix.commands.register({
    name: "pomodorostop",
    description: "Stop the current focus session",
    async execute(_args, ctx) {
        if (!load()) return void ctx.reply("No focus session is running.");
        await finish(false);
        ctx.reply("Focus session stopped.");
    },
});

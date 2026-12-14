/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// QuietHours for Phoenix, like src/hymncordplugins/quietHours: Do Not Disturb at night and back in the morning.

import { isQuiet, TIME_RE } from "../../../src/hymncordplugins/quietHours/schedule";
import { getStatus, setStatus, Status } from "../../lib/status";
import { every, whenDiscordReady } from "../../lib/time";

const settings = phoenix.settings.define({
    start: { type: "text", title: "Start", description: "When quiet hours start, in 24-hour time like 23:00", default: "23:00", onChange: v => warnIfBad(v) },
    end: { type: "text", title: "End", description: "When quiet hours end, in 24-hour time like 08:00", default: "08:00", onChange: v => warnIfBad(v) },
    status: {
        type: "select",
        title: "Status during quiet hours",
        options: [{ value: "dnd", label: "Do Not Disturb" }, { value: "idle", label: "Idle" }, { value: "invisible", label: "Invisible" }],
        default: "dnd",
    },
    weekendsToo: { type: "switch", title: "Weekends too", description: "Also use quiet hours on Friday and Saturday nights", default: true },
});

function warnIfBad(v: string) {
    if (!TIME_RE.test(v.trim())) phoenix.ui.toast(`"${v}" isn't a time. Use 24-hour time like 23:00.`);
}

/** while quiet hours are on: the status to go back to */
const load = () => phoenix.storage.get<Status>("previous") ?? null;

every(30_000, async () => {
    await whenDiscordReady();
    const status = settings.status as Status;
    const quiet = isQuiet(new Date(), settings.start, settings.end, settings.weekendsToo);
    const previous = load();

    if (quiet && !previous) {
        const current = await getStatus();
        phoenix.storage.set("previous", current === status ? "online" : current);
        if (current !== status) {
            await setStatus(status);
            phoenix.ui.toast(`Quiet hours until ${settings.end}.`);
        }
    } else if (!quiet && previous) {
        phoenix.storage.delete("previous");
        // only switch back if you didn't change your status yourself overnight
        if (await getStatus() === status) await setStatus(previous);
    }
}, { now: true });

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

const minutesOf = (hhmm: string) => {
    const m = TIME_RE.exec(hhmm.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Is `date` inside the quiet window? Handles windows that cross midnight. */
export function isQuiet(date: Date, start: string, end: string, weekendsToo: boolean) {
    const s = minutesOf(start), e = minutesOf(end);
    if (s == null || e == null || s === e) return false;
    const now = date.getHours() * 60 + date.getMinutes();
    const crossesMidnight = s > e;
    const inside = crossesMidnight ? now >= s || now < e : now >= s && now < e;
    if (!inside || weekendsToo) return inside;

    // the night "belongs" to the day it started on
    const night = new Date(date);
    if (crossesMidnight && now < e) night.setDate(night.getDate() - 1);
    const day = night.getDay(); // 5 = Friday, 6 = Saturday
    return day !== 5 && day !== 6;
}

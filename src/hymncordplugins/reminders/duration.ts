/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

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

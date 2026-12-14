/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SyncedLyric } from "./types";

const TIME_TAG = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

/** Parses LRC text. Handles lines with several time tags and skips metadata lines like [ar:...]. */
export function parseLrc(lrc: string): SyncedLyric[] {
    const lines: SyncedLyric[] = [];
    for (const raw of lrc.split(/\r?\n/)) {
        const tags = [...raw.matchAll(TIME_TAG)];
        if (!tags.length) continue;

        const text = raw.replace(TIME_TAG, "").trim();
        for (const [, min, sec] of tags) {
            lines.push({
                time: Number(min) * 60 + Number(sec),
                text: text && text !== "♪" ? text : null,
            });
        }
    }
    return lines.sort((a, b) => a.time - b.time);
}

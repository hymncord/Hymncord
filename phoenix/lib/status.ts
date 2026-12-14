/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Your online status and custom status, through Discord's user settings API as the signed-in account.
// Needs the `discord` permission. Discord tells every open client, Phoenix included, about the change.

export type Status = "online" | "idle" | "dnd" | "invisible";

export interface CustomStatus {
    text: string | null;
    emoji_id?: string | null;
    emoji_name?: string | null;
    /** ISO time it clears itself, or null for never */
    expires_at?: string | null;
}

interface Settings {
    status?: Status;
    custom_status?: CustomStatus | null;
}

async function settings(): Promise<Settings> {
    const res = await phoenix.discord.get("/users/@me/settings");
    if (!res.ok) throw new Error(`Discord answered ${res.status} reading your settings`);
    return res.json<Settings>();
}

async function patch(body: Settings) {
    const res = await phoenix.discord.patch("/users/@me/settings", body);
    if (!res.ok) throw new Error(`Discord answered ${res.status} changing your status`);
}

export const getStatus = async (): Promise<Status> => (await settings()).status ?? "online";
export const setStatus = (status: Status) => patch({ status });

export const getCustomStatus = async () => (await settings()).custom_status ?? null;
export const setCustomStatus = (custom_status: CustomStatus | null) => patch({ custom_status });

export const statusName = (s: string) => ({ online: "online", idle: "idle", dnd: "Do Not Disturb", invisible: "invisible" })[s] ?? s;

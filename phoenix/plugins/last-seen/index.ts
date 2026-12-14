/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// LastSeen for Phoenix, like src/hymncordplugins/lastSeen: "Last seen 3 hours ago" on offline people's profiles.

import { every, whenDiscordReady } from "../../lib/time";

const MAX_ENTRIES = 10_000;
/** while someone stays online, refresh their "last seen" at most this often */
const ONLINE_REFRESH_MS = 60_000;

const settings = phoenix.settings.define({
    everyone: {
        type: "switch",
        title: "Everyone, not just friends",
        description: "Also track people who aren't your friends (anyone in servers you're in). Uses a bit more memory",
        default: false,
    },
});

/** userId -> unix ms of the last moment we saw them online */
const seen: Record<string, number> = phoenix.storage.get<Record<string, number>>("seen") ?? {};
/** userId -> whether they're online right now, as far as this session has seen */
const online = new Map<string, boolean>();
let friends = new Set<string>();
let me: string | null = null;
let dirty = false;

async function loadFriends() {
    await whenDiscordReady();
    const res = await phoenix.discord.get("/users/@me/relationships");
    if (res.ok) friends = new Set(res.json<{ id: string; type: number; }[]>().filter(r => r.type === 1).map(r => r.id));
}

function markSeen(userId: string, isOnline: boolean, wentOffline: boolean) {
    online.set(userId, isOnline);
    if (userId === me || !(settings.everyone || friends.has(userId))) return;
    const now = Date.now();
    // going offline is the moment that matters; while online, a coarse refresh is enough
    if (!wentOffline && !isOnline) return;
    if (!wentOffline && now - (seen[userId] ?? 0) < ONLINE_REFRESH_MS) return;
    seen[userId] = now;
    dirty = true;
}

const isOnline = (status: string) => status !== "offline" && status !== "invisible";

phoenix.on(phoenix.gateway.ready, r => { me = r.user.id; });

phoenix.on<any>(phoenix.gateway.readySupplemental ?? phoenix.gateway.ready, (p: any) => {
    // friends who are online right now count as seen now
    for (const f of p?.merged_presences?.friends ?? []) markSeen(f.user_id, isOnline(f.status), false);
});

const presence = phoenix.gateway.presenceUpdate;
if (presence) {
    phoenix.on<any>(presence, (p: any) => {
        const id = p?.user?.id;
        if (!id) return;
        const was = online.get(id);
        markSeen(id, isOnline(p.status), was !== false && !isOnline(p.status));
    });
} else {
    phoenix.log.warn("This Phoenix build has no presence updates for plugins, so LastSeen can't track anyone.");
}

// storage writes the whole file each time, so save in batches
every(60_000, () => {
    if (!dirty) return;
    dirty = false;
    const ids = Object.keys(seen);
    if (ids.length > MAX_ENTRIES) ids.sort((a, b) => seen[b] - seen[a]).slice(MAX_ENTRIES).forEach(id => delete seen[id]);
    phoenix.storage.set("seen", seen);
});
phoenix.onUnload(() => { if (dirty) phoenix.storage.set("seen", seen); });

every(3_600_000, loadFriends, { now: true });

function formatAgo(ms: number) {
    const mins = Math.floor(ms / 60_000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
    const years = Math.floor(days / 365);
    return `${years} year${years === 1 ? "" : "s"} ago`;
}

phoenix.ui.addProfileSection({
    title: "Last Seen",
    render(ctx) {
        const id = ctx.userId;
        // Discord already shows online, idle and DND; this only adds something when they're offline
        if (!id || online.get(id) || !seen[id]) return null;
        return `Last seen ${formatAgo(Date.now() - seen[id])}`;
    },
});

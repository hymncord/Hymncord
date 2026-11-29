/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { Text } from "@components/Text";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import { useTimer } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import { findComponentByCodeLazy, findCssClassesLazy } from "@webpack";
import { PresenceStore, RelationshipStore, UserStore, useStateFromStores } from "@webpack/common";

const STORE_KEY = "LastSeen_times";
const MAX_ENTRIES = 10_000;
/** while someone stays online, refresh their "last seen" at most this often */
const ONLINE_REFRESH_MS = 60_000;
const SAVE_DELAY_MS = 10_000;

const logger = new Logger("LastSeen");
const wrapperClasses = findCssClassesLazy("memberSinceWrapper");
const containerClasses = findCssClassesLazy("memberSince");
const Section = findComponentByCodeLazy("headingVariant:", '"section"', "headingIcon:");

const settings = definePluginSettings({
    everyone: {
        type: OptionType.BOOLEAN,
        description: "Also track people who aren't your friends (anyone in servers you're in). Uses a bit more memory",
        default: false,
    },
});

/** userId -> unix ms of the last moment we saw them online */
let seen: Record<string, number> = {};
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const ids = Object.keys(seen);
        if (ids.length > MAX_ENTRIES) {
            // keep the most recently seen people
            ids.sort((a, b) => seen[b] - seen[a]).slice(MAX_ENTRIES).forEach(id => delete seen[id]);
        }
        DataStore.set(STORE_KEY, seen).catch(e => logger.error("Failed to save", e));
    }, SAVE_DELAY_MS);
}

const tracks = (userId: string) => settings.store.everyone || RelationshipStore.isFriend(userId);

function markSeen(userId: string, wentOffline: boolean) {
    if (userId === UserStore.getCurrentUser()?.id || !tracks(userId)) return;
    const now = Date.now();
    // going offline is the moment that matters; while online, a coarse refresh is enough
    if (!wentOffline && now - (seen[userId] ?? 0) < ONLINE_REFRESH_MS) return;
    seen[userId] = now;
    save();
}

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

const ClockIcon = () => (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="var(--interactive-icon-default, var(--interactive-normal, #B5BAC1))">
        <path fillRule="evenodd" clipRule="evenodd" d="M12 23a11 11 0 1 0 0-22 11 11 0 0 0 0 22Zm1-18a1 1 0 1 0-2 0v7c0 .27.1.52.3.7l3 3a1 1 0 0 0 1.4-1.4L13 11.58V5Z" />
    </svg>
);

const LastSeenSection = ErrorBoundary.wrap(({ userId, isSideBar }: { userId: string; isSideBar: boolean; }) => {
    const status = useStateFromStores([PresenceStore], () => PresenceStore.getStatus(userId));
    useTimer({ interval: 60_000 });

    // Discord already shows online/idle/dnd; we only add something when they're offline
    if (status !== "offline") return null;
    const at = seen[userId];
    if (!at) return null;

    const text = `Last seen ${formatAgo(Date.now() - at)}`;
    const exact = new Date(at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });

    if (isSideBar) {
        return (
            <Section heading="Last Seen" headingVariant="text-xs/semibold" headingColor="text-strong">
                <Text size="sm" title={exact}>{text}</Text>
            </Section>
        );
    }

    return (
        <Section heading="Last Seen" headingVariant="text-xs/medium" headingColor="text-default">
            <div className={wrapperClasses.memberSinceWrapper}>
                <div className={containerClasses.memberSince} title={exact}>
                    <ClockIcon />
                    <Text size="sm">{text}</Text>
                </div>
            </div>
        </Section>
    );
}, { noop: true });

interface PresenceUpdate { user: { id: string; }; status: string; guildId?: string; }

export default definePlugin({
    name: "LastSeen",
    description: "Shows when someone was last online on their profile, like \"Last seen 3 hours ago\"",
    authors: [HYMNCORD_AUTHOR],
    enabledByDefault: true,
    dependencies: ["ProfileSectionsAPI"],
    tags: ["Friends", "Utility"],
    settings,

    renderProfileSection: {
        render: LastSeenSection,
        priority: 0,
    },

    flux: {
        PRESENCE_UPDATES({ updates }: { updates: PresenceUpdate[]; }) {
            for (const u of updates) {
                if (!u?.user?.id) continue;
                markSeen(u.user.id, u.status === "offline");
            }
        },
    },

    async start() {
        seen = (await DataStore.get<Record<string, number>>(STORE_KEY)) ?? {};
        // friends who are online right now count as seen now
        for (const id of RelationshipStore.getFriendIDs()) {
            if (PresenceStore.getStatus(id) !== "offline") markSeen(id, false);
        }
    },

    stop() {
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
            DataStore.set(STORE_KEY, seen);
        }
    },
});

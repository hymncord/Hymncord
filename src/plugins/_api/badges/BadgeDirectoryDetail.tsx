/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./badgeDirectory.css";

import { DirectoryBadge } from "@api/Badges";
import { useSettings } from "@api/Settings";
import { Flex } from "@components/Flex";
import { Paragraph } from "@components/Paragraph";
import { DonateButton } from "@components/settings/DonateButton";
import { SpecialCard } from "@components/settings/SpecialCard";
import { PluginCard } from "@components/settings/tabs/plugins/PluginCard";
import { EquicordDevsById, VencordDevsById } from "@utils/constants";
import { fetchUserProfile } from "@utils/discord";
import { pluralize } from "@utils/misc";
import { React, showToast, useEffect, useMemo, UserProfileStore, UserStore, useStateFromStores } from "@webpack/common";

import Plugins, { PluginMeta } from "~plugins";

const DONOR_BACKGROUND_IMAGE = "https://media.discordapp.net/stickers/1311070116305436712.png?size=2048";
const VENNIE_DONATOR_IMAGE = "https://cdn.discordapp.com/emojis/1238120638020063377.png";

interface BadgeDirectoryDetailProps {
    badge?: DirectoryBadge;
    userId?: string;
    isViewingOtherUser?: boolean;
}

interface BadgeDirectoryDetailContentProps extends BadgeDirectoryDetailProps {
    isContributor: boolean;
    isVencordDonor: boolean;
}

function BadgeDirectoryDetailContent({
    badge,
    userId,
    isViewingOtherUser,
    isContributor,
    isVencordDonor
}: BadgeDirectoryDetailContentProps) {
    useSettings();

    const currentUser = useStateFromStores([UserStore], () => UserStore.getCurrentUser());
    const targetUserId = userId ?? badge?.userId ?? (isViewingOtherUser ? undefined : currentUser?.id);
    const isSelf = currentUser?.id === targetUserId || !isViewingOtherUser;

    const user = useStateFromStores([UserStore], () => targetUserId ? UserStore.getUser(targetUserId) : null);
    const profile = useStateFromStores([UserProfileStore], () => targetUserId ? UserProfileStore.getUserProfile(targetUserId) : null);

    useEffect(() => {
        if (!profile && targetUserId && !user?.bot) {
            fetchUserProfile(targetUserId);
        }
    }, [targetUserId, user?.bot, profile]);

    const plugins = useMemo(() => {
        if (!isContributor || !targetUserId) return [];
        const allPlugins = Object.values(Plugins);
        const authorDev = VencordDevsById[targetUserId] || EquicordDevsById[targetUserId];
        const pluginsByAuthor = authorDev
            ? allPlugins.filter(p => p.authors.includes(authorDev))
            : allPlugins.filter(p =>
                PluginMeta[p.name]?.userPlugin && p.authors.some(a => a.id.toString() === targetUserId)
                || p.authors.some(a => a.name === user?.username)
            );

        return pluginsByAuthor
            .filter(p => !p.name.endsWith("API"))
            .sort((a, b) => Number(a.required ?? false) - Number(b.required ?? false));
    }, [isContributor, targetUserId, user?.username]);

    if (isContributor) {
        const ContributedHyperLink = <>contributed</>;

        return (
            <div className="vc-badge-directory-section">
                <Paragraph>
                    {plugins.length
                        ? (isSelf
                            ? <>You have {ContributedHyperLink} to {pluralize(plugins.length, "plugin")}!</>
                            : <>This person has {ContributedHyperLink} to {pluralize(plugins.length, "plugin")}!</>)
                        : (isSelf
                            ? <>You have not made any plugins yet. You likely {ContributedHyperLink} in other ways!</>
                            : <>This person has not made any plugins. They likely {ContributedHyperLink} in other ways!</>)}
                </Paragraph>
                {!!plugins.length && (
                    <div className="vc-badge-directory-plugins">
                        {plugins.map(p => (
                            <PluginCard
                                key={p.name}
                                plugin={p}
                                disabled={p.required ?? false}
                                onRestartNeeded={() => showToast({ text: "Restart to apply changes!" })}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    if (isVencordDonor) {
        return (
            <div className="vc-badge-directory-section">
                <SpecialCard
                    title="Donations"
                    subtitle={isSelf ? "Thank you for donating!" : "This user is a Vencord donor!"}
                    description={isSelf
                        ? "Manage your perks by messaging @vending.machine."
                        : "Support Vencord to get your own badge and perks!"}
                    cardImage={VENNIE_DONATOR_IMAGE}
                    backgroundImage={DONOR_BACKGROUND_IMAGE}
                    backgroundColor="#ED87A9"
                >
                    <Flex gap="0.5em" style={{ marginTop: "0.75em" }}>
                        <DonateButton variant="overlayPrimary" />
                    </Flex>
                </SpecialCard>
            </div>
        );
    }

    return null;
}

export function BadgeDirectoryDetail({
    badge,
    userId,
    isViewingOtherUser
}: BadgeDirectoryDetailProps) {
    const badgeId = String(badge?.badge_id ?? "");
    const originalBadgeId = badge?.originalBadgeId ?? "";
    const iconUrl = badge?.simple_icon_url ?? "";

    const isContributor = ["vencord_contributor_badge", "user_plugin_contributor_badge"].includes(originalBadgeId);
    const isVencordDonor = iconUrl.startsWith("https://badges.vencord.dev/badges/");

    if (!isContributor && !isVencordDonor) return null;

    return (
        <BadgeDirectoryDetailContent
            key={badgeId}
            badge={badge}
            userId={userId}
            isViewingOtherUser={isViewingOtherUser}
            isContributor={isContributor}
            isVencordDonor={isVencordDonor}
        />
    );
}

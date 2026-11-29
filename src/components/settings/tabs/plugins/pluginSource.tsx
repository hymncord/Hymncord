/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { HYMNCORD_GITHUB, HYMNCORD_LOGO } from "@utils/hymncord";
import { Plugin } from "@utils/types";

import { PluginMeta } from "~plugins";

import { EQUICORD_BADGE, MODIFIED_BADGE, USER_PLUGIN_BADGE, VENCORD_BADGE } from "./sourceBadges";

export interface PluginSource {
    id: "hymncord" | "equicord" | "vencord" | "user";
    /** shown as the badge tooltip */
    label: string;
    /** badge image (official artwork for Vencord/Equicord, the Hymncord logo for ours) */
    badge: string;
    /** the plugin's source code in the Hymncord repo (not for user plugins) */
    sourceUrl?: string;
}

/** Where a plugin comes from: Hymncord's own, Equicord's, Vencord's, or a user plugin. */
export function getPluginSource(plugin: Plugin): PluginSource {
    const meta = PluginMeta[plugin.name];
    const folder = meta?.folderName ?? "";
    const sourceUrl = folder ? `${HYMNCORD_GITHUB}/tree/main/${folder}` : undefined;

    if (meta?.userPlugin) {
        return { id: "user", label: "User Plugin", badge: USER_PLUGIN_BADGE };
    }
    if (folder.startsWith("src/hymncordplugins/")) {
        return { id: "hymncord", label: "Hymncord Plugin", badge: HYMNCORD_LOGO, sourceUrl };
    }
    if (folder.startsWith("src/equicordplugins/")) {
        return { id: "equicord", label: "Equicord Plugin", badge: EQUICORD_BADGE, sourceUrl };
    }
    return plugin.isModified
        ? { id: "vencord", label: "Modified Vencord Plugin", badge: MODIFIED_BADGE, sourceUrl }
        : { id: "vencord", label: "Vencord Plugin", badge: VENCORD_BADGE, sourceUrl };
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled } from "@api/PluginManager";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { gitHashShort } from "@shared/vencordUserAgent";
import { classNameFactory } from "@utils/css";
import { HYMNCORD_GITHUB, HYMNCORD_LOGO } from "@utils/hymncord";
import { SettingsRouter } from "@webpack/common";

import Plugins, { PluginMeta } from "~plugins";

const cl = classNameFactory("hc-overview-");

/** Plugins a person can actually toggle: no required plugins and no internal APIs. */
const userFacing = () => Object.values(Plugins).filter(p => !p.required && !p.name.endsWith("API"));

function Stat({ value, label }: { value: string | number; label: string; }) {
    return (
        <div className={cl("stat")}>
            <span className={cl("stat-value")}>{value}</span>
            <span className={cl("stat-label")}>{label}</span>
        </div>
    );
}

export function HymncordOverview() {
    // re-render when plugins or themes are toggled
    const settings = useSettings(["plugins.*.enabled", "enabledThemes", "enabledThemeLinks"]);

    const plugins = userFacing();
    const enabled = plugins.filter(p => isPluginEnabled(p.name)).length;
    const own = plugins.filter(p => PluginMeta[p.name]?.folderName.startsWith("src/hymncordplugins/")).length;
    const themes = (settings.enabledThemes?.length ?? 0) + (settings.enabledThemeLinks?.length ?? 0);

    return (
        <section className={cl("card")}>
            <div className={cl("header")}>
                <img src={HYMNCORD_LOGO} alt="" className={cl("logo")} />
                <div>
                    <h2 className={cl("name")}>Hymncord</h2>
                    <p className={cl("version")}>
                        Version {VERSION} ({gitHashShort}), {IS_WEB ? "browser" : "desktop"} build
                    </p>
                </div>
            </div>

            <div className={cl("stats")}>
                <Stat value={`${enabled} / ${plugins.length}`} label="plugins enabled" />
                <Stat value={own} label="made for Hymncord" />
                <Stat value={themes} label={themes === 1 ? "theme on" : "themes on"} />
            </div>

            <div className={cl("actions")}>
                <Button size="small" onClick={() => SettingsRouter.openUserSettings("equicord_plugins_panel")}>
                    Browse plugins
                </Button>
                <Button size="small" variant="secondary" onClick={() => SettingsRouter.openUserSettings("equicord_themes_panel")}>
                    Pick a theme
                </Button>
                <Button size="small" variant="secondary" onClick={() => VencordNative.native.openExternal(HYMNCORD_GITHUB)}>
                    GitHub
                </Button>
            </div>

            <p className={cl("telemetry")}>
                <strong>Usage statistics.</strong>{" "}
                {HYMNCORD_STATS_URL
                    ? <>Official Hymncord builds include the required HymncordStats plugin. Every 6 hours by default it sends a random install ID made on this device, the Hymncord version, whether this is the browser or desktop app, and the name and version of the Discord app it runs in. Nothing about your Discord account, messages, servers, friends or computer is sent. It's what lets us count how many people use Hymncord. You can't turn it off in official builds; if you don't want it, build Hymncord yourself without HYMNCORD_STATS_URL and it sends nothing.</>
                    : "This build has no statistics server set, so it sends no usage statistics."}
            </p>
        </section>
    );
}

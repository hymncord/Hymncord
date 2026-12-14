/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Bundles phoenix/plugins/<name>/index.ts into Phoenix plugins at dist/phoenix/<name>.js, and writes
// dist/phoenix/external.json, the index Hymncord for Phoenix reads when someone adds the Hymncord repo
// (add repository hymncord/Hymncord in its settings). It reads that from the latest GitHub release, and
// fetches each plugin from beside it, so installer/release.sh uploads everything in dist/phoenix.
// It also writes dist/phoenix/libplm.plugins.so, the bundle Hymncord for Phoenix (../HymncordPhoenix) ships beside its
// loader: every plugin here, built in. hymncord-stats is required there and can't be turned off.
// usage: node phoenix/build.mjs   (HYMNCORD_STATS_URL as in installer/build.sh)

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { build } from "esbuild";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist/phoenix");
const statsUrl = (process.env.HYMNCORD_STATS_URL ?? "").replace(/\/+$/, "");
const hymncordVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

// Hymncord for Phoenix updates an installed plugin when the listed version is higher. It understands "a.b" of plain numbers,
// so the commit's UTC date and time make one that only goes up: 20261214.1530 -> "20261214.1530".
const committed = new Date(Number(execFileSync("git", ["log", "-1", "--format=%ct"], { cwd: root, encoding: "utf8" }).trim()) * 1000);
const pad = n => String(n).padStart(2, "0");
const version = `${committed.getUTCFullYear()}${pad(committed.getUTCMonth() + 1)}${pad(committed.getUTCDate())}.${committed.getUTCHours() * 100 + committed.getUTCMinutes()}`;

/** @type {Record<string, { description: string; permissions: string[]; skip?: string }>} */
const plugins = {
    "hymncord-stats": {
        description: "Required. Hymncord's anonymous usage statistics: a random ID, desktop or phone, and the Hymncord version, every few hours. Nothing about you or your messages.",
        permissions: ["http"],
        skip: statsUrl ? undefined : "HYMNCORD_STATS_URL is not set",
    },
    "quick-translate": {
        description: "Translate messages: Translate in the message menu shows the translation under the message, and /translate sends a translation of the last message.",
        // http: Google Translate. discord: reading the channel's last messages for /translate
        permissions: ["http", "discord"],
    },
    "calc": {
        description: "A calculator in chat: /calc (12.5*4)^2 + sqrt(16). Only you see the answer unless you choose to send it.",
        permissions: [],
    },
    "reminders": {
        description: "Get reminded about a message later (Remind me about this, in the message menu) or anything else with /remindme.",
        // discord: which server a channel is in, for the link back to it
        permissions: ["discord"],
    },
    "dnd-timer": {
        description: "Go Do Not Disturb for a while with /dnd 60, then automatically switch back to your old status.",
        // discord: reading and changing your status
        permissions: ["discord"],
    },
    "pomodoro": {
        description: "Focus timer: /pomodoro turns on Do Not Disturb for focus rounds with short breaks in between.",
        permissions: ["discord"],
    },
    "quiet-hours": {
        description: "Automatically switch to Do Not Disturb at night (or any hours you pick) and back in the morning.",
        permissions: ["discord"],
    },
    "take-a-break": {
        description: "Reminds you to take a break after a long stretch on Discord, and shows today's time with /screentime.",
        // gateway-send: noticing when Discord marks you idle, which counts as being away
        permissions: ["gateway-send"],
    },
    "last-seen": {
        description: "Shows when someone was last online on their profile, like \"Last seen 3 hours ago\".",
        // gateway: presence updates. discord: your friends list
        permissions: ["gateway", "discord"],
    },
    "lyrics-status": {
        description: "Sets your custom status to the current Spotify lyric, from lrclib.net. Needs Spotify connected to Discord.",
        // gateway: your Spotify activity. http: lrclib.net. discord: your custom status
        permissions: ["gateway", "http", "discord"],
    },
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const index = [];
/** name -> source, for the bundle */
const bundle = {};
for (const [name, plugin] of Object.entries(plugins)) {
    if (plugin.skip) {
        console.warn(`!! ${name} left out: ${plugin.skip}`);
        continue;
    }
    // the // @ lines Hymncord for Phoenix reads before running the plugin
    const banner = [
        `// @description ${plugin.description}`,
        `// @version ${version}`,
        "// @author Hymncord",
        ...plugin.permissions.length ? [`// @permissions ${plugin.permissions.join(" ")}`] : [],
    ].join("\n");

    const file = join(out, `${name}.js`);
    await build({
        entryPoints: [join(import.meta.dirname, "plugins", name, "index.ts")],
        bundle: true,
        format: "iife",
        target: "es2023",
        outfile: file,
        banner: { js: banner },
        define: {
            HYMNCORD_STATS_URL: JSON.stringify(statsUrl),
            HYMNCORD_VERSION: JSON.stringify(hymncordVersion),
        },
        logLevel: "warning",
    });

    bundle[name] = readFileSync(file, "utf8");
    const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    index.push({ name, description: plugin.description, url: `${name}.js`, sha256 });
}

writeFileSync(join(out, "external.json"), JSON.stringify(index, null, 2) + "\n");
// the loader reads this JSON object of plugin name -> source from beside itself (crates/sigs PLUGIN_BUNDLE)
writeFileSync(join(out, "libplm.plugins.so"), JSON.stringify(bundle));
console.log(`Phoenix plugins ${version}: ${index.map(p => p.name).join(", ")}`);

/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { fetchBuffer, fetchJson } from "@main/utils/http";
import { VENCORD_USER_AGENT } from "@shared/vencordUserAgent";
import { writeFileSync } from "original-fs";

import gitHash from "~git-hash";
import gitRemote from "~git-remote";

import { Updater } from ".";
import { ASAR_FILE } from "./common";

const API_BASE = `https://api.github.com/repos/${gitRemote}`;
let PendingUpdate: string | null = null;

async function githubGet<T = any>(endpoint: string) {
    return fetchJson<T>(API_BASE + endpoint, {
        headers: {
            Accept: "application/vnd.github+json",
            // "All API requests MUST include a valid User-Agent header.
            // Requests with no User-Agent header will be rejected."
            "User-Agent": VENCORD_USER_AGENT
        }
    });
}

/*
 * Hymncord: updates come from GitHub *releases*, not the newest commit. A release is only
 * published together with the build of its exact commit (installer/release.sh), so comparing
 * against the latest release's commit means we never offer an update that doesn't exist yet.
 */
interface Release {
    target_commitish: string;
    assets: { name: string; browser_download_url: string; }[];
}

const latestRelease = () => githubGet<Release>("/releases/latest");

async function listUpdates() {
    const release = await latestRelease();
    if (release.target_commitish === gitHash) return [];
    const data = await githubGet(`/compare/${gitHash}...${release.target_commitish}`);

    return data.commits.map((c: any) => ({
        hash: c.sha,
        author: c.author?.login ?? c.commit?.author?.name ?? "Unknown Author",
        message: c.commit.message.split("\n")[0]
    }));
}

async function fetchUpdate() {
    const release = await latestRelease();
    if (release.target_commitish === gitHash) return false;
    // only move forward: a local build newer than the release shouldn't be "updated" back
    const { ahead_by } = await githubGet(`/compare/${gitHash}...${release.target_commitish}`);
    if (!ahead_by) return false;

    const asset = release.assets.find(a => a.name === ASAR_FILE);
    if (!asset) return false; // release without a desktop build: nothing to install
    PendingUpdate = asset.browser_download_url;

    return true;
}

async function applyUpdate() {
    if (!PendingUpdate) return true;

    const data = await fetchBuffer(PendingUpdate);
    writeFileSync(__dirname, data, { flush: true });

    PendingUpdate = null;

    return true;
}

const HttpUpdater: Updater = {
    getRepo: async () => `https://github.com/${gitRemote}`,
    listUpdates,
    fetchUpdate,
    applyUpdate
};

export default HttpUpdater;

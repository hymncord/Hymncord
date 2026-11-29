/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @template T
 * @param {T[]} arr
 * @param {(v: T) => boolean} predicate
 */
function removeFirst(arr, predicate) {
    const idx = arr.findIndex(predicate);
    if (idx !== -1) arr.splice(idx, 1);
}

chrome.webRequest.onHeadersReceived.addListener(
    ({ responseHeaders, type, url }) => {
        if (!responseHeaders) return;

        if (type === "main_frame" && url.includes("discord.com")) {
            // In main frame requests, the CSP needs to be removed so Hymncord can fetch lyrics from lrclib.net
            removeFirst(responseHeaders, h => h.name.toLowerCase() === "content-security-policy");
        }
        return { responseHeaders };
    },
    { urls: ["*://*.discord.com/*"], types: ["main_frame"] },
    ["blocking", "responseHeaders"]
);

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Hymncord logo (branding/logo.svg), inlined so it never has to be fetched.
export const HYMNCORD_LOGO = "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjU2IiBoZWlnaHQ9IjI1NiIgdmlld0JveD0iMCAwIDI1NiAyNTYiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHBhdGggZD0iTTY4IDE5OFY2OS45OTk4QzY4IDQyLjk5OTggMTAwIDQyLjk5OTggMTAwIDY4Ljk5OThDMTAwIDkzLjk5OTggNjggMTA1IDY4IDEyN0M2OCAxNTEgMTA3IDE0OCAxMzAgMTI1QzE1MyAxMDIgMTUwIDg3Ljk5OTggMTMzIDkzLjk5OThDMTExIDEwMiAxMDggMTMzIDEzMyAxNDJDMTU1IDE1MCAxODggMTQ1IDE4OCAxMjlDMTg4IDE1MSAxNTYgMTYyIDE1NiAxODdDMTU2IDIxMyAxODggMjEzIDE4OCAxODZWNTcuOTk5OCIgc3Ryb2tlLXdpZHRoPSIyNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBzdHJva2U9IiNGNThBMzUiLz48cGF0aCBkPSJNMTEzIDEzOUMxMjAgMTM2IDEyNSAxMzAgMTMwIDEyNUMxMzQgMTIxIDEzOCAxMTcgMTQwIDExMyIgc3Ryb2tlLXdpZHRoPSIyNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2U9IiNEOTZCMjUiLz48cGF0aCBkPSJNMTIwIDExNUMxMTcgMTI3IDEyMiAxMzggMTMzIDE0MiIgc3Ryb2tlLXdpZHRoPSIyNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2U9IiNGNThBMzUiLz48L3N2Zz4=";

export const HYMNCORD_AUTHOR = { name: "engravable", id: 855730663847493652n };

/** Hymncord's home on the web. Points at GitHub until the website exists. */
export const HYMNCORD_GITHUB = "https://github.com/hymncord/Hymncord";

/** Name of the Vesktop based app running Hymncord's IS_EQUIBOP build: Hymndesktop identifies itself, anything else is Equibop. */
export const equibopAppName = () => VesktopNative.app.getName?.() === "Hymndesktop" ? "Hymndesktop" : "Equibop";

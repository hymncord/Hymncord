/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { ChannelStore, DraftType, GuildStore, SelectedChannelStore, showToast, UploadHandler, UserStore } from "@webpack/common";

const logger = new Logger("ShrinkUploads");
const MB = 1024 * 1024;
/** aim a little under the limit so Discord's own rounding never rejects us */
const SAFETY = 0.95;
/** formats the browser can decode and we can re-encode without losing anything that matters */
const SHRINKABLE = /^image\/(jpeg|png|webp|bmp|avif)$/;

const settings = definePluginSettings({
    showToast: {
        type: OptionType.BOOLEAN,
        description: "Show a short message when an image was shrunk",
        default: true,
    },
});

/** Your upload limit in bytes: the higher of your Nitro tier and the server's boost level. */
function uploadLimit(): number {
    const premium = UserStore.getCurrentUser()?.premiumType ?? 0; // 0 none, 1 Classic, 2 Nitro, 3 Basic
    const userLimit = premium === 2 ? 500 * MB : premium === 1 || premium === 3 ? 50 * MB : 10 * MB;

    const channel = ChannelStore.getChannel(SelectedChannelStore.getChannelId());
    const tier = channel?.guild_id ? GuildStore.getGuild(channel.guild_id)?.premiumTier ?? 0 : 0;
    const guildLimit = tier >= 3 ? 100 * MB : tier === 2 ? 50 * MB : 10 * MB;

    return Math.max(userLimit, guildLimit);
}

const needsShrinking = (f: File, limit: number) => f.size > limit && SHRINKABLE.test(f.type);

const fmtMB = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;

/** true if the image has any (semi-)transparent pixels, checked on a small copy */
function hasTransparency(bitmap: ImageBitmap) {
    const size = 64;
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
    return false;
}

/** Re-encode an image until it fits under `target` bytes. Returns null if it can't be done. */
async function shrink(file: File, target: number): Promise<File | null> {
    const bitmap = await createImageBitmap(file);
    try {
        const keepAlpha = file.type !== "image/jpeg" && hasTransparency(bitmap);
        const type = keepAlpha ? "image/webp" : "image/jpeg";

        let scale = 1;
        let quality = 0.9;
        for (let attempt = 0; attempt < 10; attempt++) {
            const w = Math.max(1, Math.round(bitmap.width * scale));
            const h = Math.max(1, Math.round(bitmap.height * scale));
            const canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext("2d")!;
            if (!keepAlpha) { // JPEG has no transparency: put it on white, not black
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, w, h);
            }
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(bitmap, 0, 0, w, h);

            const blob = await canvas.convertToBlob({ type, quality });
            if (blob.size <= target) {
                const name = file.name.replace(/\.[^.]+$/, "") + (keepAlpha ? ".webp" : ".jpg");
                return new File([blob], name, { type, lastModified: file.lastModified });
            }

            // first lower the quality a bit, then shrink the dimensions in proportion to how far off we are
            if (quality > 0.75) quality -= 0.08;
            else scale *= Math.min(0.9, Math.sqrt(target / blob.size) * 0.97);
            if (w < 64 || h < 64) break;
        }
        return null;
    } finally {
        bitmap.close();
    }
}

async function processFiles(files: File[], limit: number): Promise<File[]> {
    const target = limit * SAFETY;
    const count = files.filter(f => needsShrinking(f, limit)).length;
    showToast({ text: `Shrinking ${count === 1 ? "image" : `${count} images`} to fit your ${fmtMB(limit)} upload limit…`, variant: "default" });
    return Promise.all(files.map(async file => {
        if (!needsShrinking(file, limit)) return file;
        try {
            const small = await shrink(file, target);
            if (!small) throw new Error("still too big after shrinking");
            if (settings.store.showToast) {
                showToast({ text: `Shrunk ${file.name} from ${fmtMB(file.size)} to ${fmtMB(small.size)}`, variant: "success" });
            }
            return small;
        } catch (e) {
            logger.warn(`Couldn't shrink ${file.name}`, e);
            showToast({ text: `Couldn't shrink ${file.name} enough to upload it`, variant: "critical" });
            return file; // let Discord show its usual "too large" message
        }
    }));
}

/** If any of these files needs shrinking, take over the upload. Returns true if we did. */
function intercept(files: File[], event: Event) {
    const limit = uploadLimit();
    if (!files.some(f => needsShrinking(f, limit))) return false;

    event.preventDefault();
    event.stopImmediatePropagation();

    const channel = ChannelStore.getChannel(SelectedChannelStore.getChannelId());
    if (!channel) return true;

    processFiles(files, limit).then(result => {
        setTimeout(() => UploadHandler.promptToUpload(result, channel, DraftType.ChannelMessage), 10);
    });
    return true;
}

function onPaste(e: ClipboardEvent) {
    intercept(Array.from(e.clipboardData?.files ?? []), e);
}

function onDrop(e: DragEvent) {
    intercept(Array.from(e.dataTransfer?.files ?? []), e);
}

/** the + attach button uses a hidden file input */
function onChange(e: Event) {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
    if (intercept(Array.from(input.files ?? []), e)) input.value = "";
}

export default definePlugin({
    name: "ShrinkUploads",
    description: "Automatically shrinks images that are over your upload limit (10 MB without Nitro) so they can still be sent",
    authors: [HYMNCORD_AUTHOR],
    enabledByDefault: true,
    tags: ["Media", "Chat", "Utility"],
    settings,

    start() {
        // capture phase on document runs before Discord's own handlers
        document.addEventListener("paste", onPaste, true);
        document.addEventListener("drop", onDrop, true);
        document.addEventListener("change", onChange, true);
    },

    stop() {
        document.removeEventListener("paste", onPaste, true);
        document.removeEventListener("drop", onDrop, true);
        document.removeEventListener("change", onChange, true);
    },
});

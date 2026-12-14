/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// QuickTranslate for Phoenix, like src/hymncordplugins/quickTranslate: a Translate row in the message menu shows
// the translation in small text under the message, and /translate sends a translation of the last message.
// Phoenix has no hover toolbar for plugins, so the button lives in the message menu (right click, or long press).

import { GoogleLanguages } from "../../../src/hymncordplugins/quickTranslate/languages";

const MAX_LENGTH = 2000;
const MESSAGE_TYPE_DEFAULT = 0;
const MESSAGE_TYPE_REPLY = 19;
const FLAG_EPHEMERAL = 1 << 6;
const LANGUAGES: Record<string, string> = GoogleLanguages;

/** "es", "ES", "spanish" or "Spanish" -> "es". Undefined for anything Google Translate doesn't know. */
function languageCode(input: string) {
    const wanted = input.trim().toLowerCase();
    return Object.keys(LANGUAGES).find(code => code !== "auto" && (code.toLowerCase() === wanted || LANGUAGES[code].toLowerCase() === wanted));
}

interface Translation {
    text: string;
    /** name of the detected source language, like "Spanish" */
    from: string;
}

async function googleTranslate(text: string, target: string): Promise<Translation> {
    const query = {
        "params.client": "gtx",
        "dataTypes": "TRANSLATION",
        // the public key Google's own translate widget uses
        "key": "AIzaSyDLEeFI5OtFBwYBIoK_jj5m32rZK5CkCXA",
        "query.sourceLanguage": "auto",
        "query.targetLanguage": target,
        "query.text": text,
    };
    // QuickJS has no URLSearchParams
    const res = await phoenix.fetch("https://translate-pa.googleapis.com/v1/translate?" +
        Object.entries(query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&"));
    if (!res.ok) throw new Error(`Google Translate answered ${res.status}`);
    const { translation, sourceLanguage } = res.json<{ translation: string; sourceLanguage: string; }>();
    return { text: translation, from: LANGUAGES[sourceLanguage] ?? sourceLanguage };
}

const settings = phoenix.settings.define({
    language: {
        type: "text",
        title: "Translate into",
        description: "For /translate and the Translate button, as a name or code like Spanish or es.",
        default: "en",
        onChange(value) {
            if (!languageCode(value)) phoenix.ui.toast(`Google Translate doesn't know "${value}", so English is used. Try a name like Spanish or a code like es.`);
        },
    },
});

const targetCode = () => languageCode(settings.language) ?? "en";

/** Text a message can be translated from: normal messages and replies with text, not system messages or private bot replies. */
const translatable = (m: Phoenix.Message | undefined): m is Phoenix.Message =>
    !!m && [MESSAGE_TYPE_DEFAULT, MESSAGE_TYPE_REPLY].includes(m.type) && !((m.flags ?? 0) & FLAG_EPHEMERAL) && !!m.content?.trim();

/** The message a menu was opened on: Phoenix's cached copy, else asked from Discord. */
async function messageOf(ctx: Phoenix.MessageContext) {
    if (ctx.message || !ctx.channelId) return ctx.message;
    const res = await phoenix.discord.get(`/channels/${ctx.channelId}/messages?around=${ctx.messageId}&limit=1`);
    return res.ok ? res.json<Phoenix.Message[]>().find(m => m.id === ctx.messageId) : undefined;
}

// translations shown under messages, by message ID
const shown = new Map<string, Translation>();

/** Discord markup for under a message: every line as small text (-#), then where it was translated from. */
const small = (text: string) => text.split("\n").filter(line => line.trim()).map(line => `-# ${line}`).join("\n");

const accessory = phoenix.ui.addMessageAccessory({
    render(ctx) {
        const t = shown.get(ctx.messageId);
        if (!t) return null;
        return { text: `${small(t.text)}\n-# *Translated from ${t.from}*`, markup: true };
    },
});

function show(messageId: string, translation: Translation | undefined) {
    if (translation) shown.set(messageId, translation);
    else shown.delete(messageId);
    accessory.update?.(messageId);
}

phoenix.ui.addMessageAction({
    label: "Translate",
    visible: ctx => !shown.has(ctx.messageId) && (ctx.message ? translatable(ctx.message) : true),
    async onPress(ctx) {
        try {
            const message = await messageOf(ctx);
            if (!translatable(message)) return phoenix.ui.toast("There's no text in this message to translate.");
            show(ctx.messageId, await googleTranslate(message.content, targetCode()));
        } catch {
            phoenix.ui.toast("Google Translate didn't answer. Check your connection and try again.");
        }
    },
});

phoenix.ui.addMessageAction({
    label: "Hide translation",
    visible: ctx => shown.has(ctx.messageId),
    onPress: ctx => show(ctx.messageId, undefined),
});

/** The newest translatable message in a channel, from anyone. */
async function lastMessage(channelId: string) {
    const res = await phoenix.discord.get(`/channels/${channelId}/messages?limit=50`);
    if (!res.ok) return undefined;
    // newest first; skips private bot replies too, so an earlier /translate preview isn't translated again
    return res.json<Phoenix.Message[]>().find(translatable);
}

phoenix.commands.register({
    name: "translate",
    description: "Translate the last message here, from anyone, and send the translation",
    options: [
        { name: "to", description: "Language to translate into, like Spanish or es. Defaults to the one in the plugin settings", type: "text" },
        { name: "text", description: "Translate this instead of the last message", type: "text" },
        { name: "preview", description: "Only show the translation to you instead of sending it", type: "boolean" },
    ],
    async execute(_args, ctx) {
        const opts = ctx.options ?? {};
        const target = String(opts.to || settings.language);
        const code = languageCode(target);
        if (!code) return void ctx.reply(`I don't know the language "${target}". Try a name like Spanish or a code like es.`);

        let text = String(opts.text ?? "").trim();
        if (!text) {
            if (!ctx.channelId) return void ctx.reply("Open a channel first.");
            text = (await lastMessage(ctx.channelId))?.content ?? "";
            if (!text) return void ctx.reply("There's no text message here that I can find. Use the text option instead.");
        }

        let translation: string;
        try {
            ({ text: translation } = await googleTranslate(text, code));
        } catch {
            return void ctx.reply("Google Translate didn't answer. Check your connection and try again.");
        }

        if (opts.preview) return void ctx.reply(translation);
        if (translation.length > MAX_LENGTH) return void ctx.reply(`The translation is longer than Discord allows (${translation.length} of ${MAX_LENGTH} characters), so I didn't send it.`);
        return translation;
    },
});

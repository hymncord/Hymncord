/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./style.css";

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { definePluginSettings } from "@api/Settings";
import { TextButton } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { classNameFactory } from "@utils/css";
import { sendMessage } from "@utils/discord";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin, { IconComponent, OptionType } from "@utils/types";
import { Message } from "@vencord/discord-types";
import { MessageFlags, MessageType } from "@vencord/discord-types/enums";
import { MessageStore, Parser, showToast, useEffect, useState } from "@webpack/common";

import { GoogleLanguages } from "./languages";

const cl = classNameFactory("vc-quicktranslate-");
const MAX_LENGTH = 2000;

/** "es", "ES", "spanish" or "Spanish" -> "es". Undefined for anything Google Translate doesn't know. */
function languageCode(input: string) {
    const wanted = input.trim().toLowerCase();
    return Object.keys(GoogleLanguages).find(code => code !== "auto" && (code.toLowerCase() === wanted || GoogleLanguages[code].toLowerCase() === wanted));
}

interface Translation {
    text: string;
    /** name of the detected source language, like "Spanish" */
    from: string;
}

async function googleTranslate(text: string, target: string): Promise<Translation> {
    const res = await fetch("https://translate-pa.googleapis.com/v1/translate?" + new URLSearchParams({
        "params.client": "gtx",
        "dataTypes": "TRANSLATION",
        // the public key Google's own translate widget uses
        "key": "AIzaSyDLEeFI5OtFBwYBIoK_jj5m32rZK5CkCXA",
        "query.sourceLanguage": "auto",
        "query.targetLanguage": target,
        "query.text": text,
    }));
    if (!res.ok) throw new Error(`Google Translate answered ${res.status}`);
    const { translation, sourceLanguage }: { translation: string; sourceLanguage: string; } = await res.json();
    return { text: translation, from: GoogleLanguages[sourceLanguage] ?? sourceLanguage };
}

const settings = definePluginSettings({
    language: {
        type: OptionType.STRING,
        description: "Language to translate into, for /translate and the Translate button, as a name or code like Spanish or es.",
        default: "en",
        isValid: (value: string) => languageCode(value) ? true : "Not a language Google Translate knows, try a name like Spanish or a code like es.",
    },
});

const targetCode = () => languageCode(settings.store.language) ?? "en";

/** Text a message can be translated from: normal messages and replies with text, not system messages or private bot replies. */
const translatable = (m: Message) =>
    [MessageType.DEFAULT, MessageType.REPLY].includes(m.type) && !m.hasFlag(MessageFlags.EPHEMERAL) && m.content.trim() !== "";

// translations shown under messages, by message ID; each shown message listens for its own
const shown = new Map<string, Translation>();
const listeners = new Map<string, () => void>();

function show(messageId: string, translation: Translation | undefined) {
    if (translation) shown.set(messageId, translation);
    else shown.delete(messageId);
    listeners.get(messageId)?.();
}

const TranslateIcon: IconComponent = ({ height = 20, width = 20, className }) => (
    // Material Symbols "translate" icon
    <svg viewBox="0 96 960 960" height={height} width={width} className={className}>
        <path fill="currentColor" d="m475 976 181-480h82l186 480h-87l-41-126H604l-47 126h-82Zm151-196h142l-70-194h-2l-70 194Zm-466 76-55-55 204-204q-38-44-67.5-88.5T190 416h87q17 33 37.5 62.5T361 539q45-47 75-97.5T487 336H40v-80h280v-80h80v80h280v80H567q-22 69-58.5 135.5T419 598l98 99-30 81-127-122-200 200Z" />
    </svg>
);

function TranslationAccessory({ message }: { message: Message; }) {
    const [translation, setTranslation] = useState(() => shown.get(message.id));

    useEffect(() => {
        listeners.set(message.id, () => setTranslation(shown.get(message.id)));
        return () => void listeners.delete(message.id);
    }, [message.id]);

    if (!translation) return null;

    return (
        <div className={cl("accessory")}>
            <TranslateIcon width={14} height={14} className={cl("icon")} />
            <div>
                {Parser.parse(translation.text)}
                <div className={cl("meta")}>
                    Translated from {translation.from}
                    {" · "}
                    <TextButton variant="link" className={cl("dismiss")} onClick={() => show(message.id, undefined)}>Dismiss</TextButton>
                </div>
            </div>
        </div>
    );
}

const SafeTranslationAccessory = ErrorBoundary.wrap(TranslationAccessory, { noop: true });

export default definePlugin({
    name: "QuickTranslate",
    description: "Translate messages: a Translate button when you hover a message shows the translation under it, and /translate sends a translation of the last message.",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["CommandsAPI"],
    tags: ["Utility", "Commands", "Chat"],
    settings,

    messagePopoverButton: {
        icon: TranslateIcon,
        render(message: Message) {
            if (!translatable(message)) return null;
            return {
                label: shown.has(message.id) ? "Hide translation" : "Translate",
                icon: TranslateIcon,
                async onClick() {
                    if (shown.has(message.id)) return show(message.id, undefined);
                    try {
                        show(message.id, await googleTranslate(message.content, targetCode()));
                    } catch {
                        showToast({ text: "Google Translate didn't answer. Check your connection and try again.", variant: "critical" });
                    }
                },
            };
        },
    },

    renderMessageAccessory: props => props.isMessageSnapshot ? null : <SafeTranslationAccessory message={props.message} />,

    commands: [{
        name: "translate",
        description: "Translate the last message here, from anyone, and send the translation",
        inputType: ApplicationCommandInputType.BUILT_IN,
        options: [
            { name: "to", description: "Language to translate into, like Spanish or es. Defaults to the one in the plugin settings", type: ApplicationCommandOptionType.STRING, required: false },
            { name: "text", description: "Translate this instead of the last message", type: ApplicationCommandOptionType.STRING, required: false },
            { name: "preview", description: "Only show the translation to you instead of sending it", type: ApplicationCommandOptionType.BOOLEAN, required: false },
        ],
        async execute(opts, { channel }) {
            const reply = (content: string) => sendBotMessage(channel.id, { content });

            const target = String(findOption(opts, "to", "") || settings.store.language);
            const code = languageCode(target);
            if (!code) return reply(`I don't know the language "${target}". Try a name like Spanish or a code like es.`);

            let text = String(findOption(opts, "text", "")).trim();
            if (!text) {
                // skips private bot replies too, so an earlier /translate preview isn't translated again
                text = MessageStore.getMessages(channel.id)._array.findLast(translatable)?.content ?? "";
                if (!text) return reply("There's no text message here that I can see. Scroll up to load one, or use the text option.");
            }

            let translation: string;
            try {
                ({ text: translation } = await googleTranslate(text, code));
            } catch {
                return reply("Google Translate didn't answer. Check your connection and try again.");
            }

            if (findOption(opts, "preview", false)) return reply(translation);
            if (translation.length > MAX_LENGTH) return reply(`The translation is longer than Discord allows (${translation.length} of ${MAX_LENGTH} characters), so I didn't send it.`);
            sendMessage(channel.id, { content: translation });
        },
    }],
});

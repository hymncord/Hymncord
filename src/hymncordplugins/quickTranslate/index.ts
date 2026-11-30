/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { definePluginSettings } from "@api/Settings";
import { GoogleLanguages } from "@plugins/translate/languages";
import { googleTranslate } from "@plugins/translate/utils";
import { sendMessage } from "@utils/discord";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin, { OptionType } from "@utils/types";
import { MessageFlags, MessageType } from "@vencord/discord-types/enums";
import { MessageStore } from "@webpack/common";

const MAX_LENGTH = 2000;

/** "es", "ES", "spanish" or "Spanish" -> "es". Undefined for anything Google Translate doesn't know. */
function languageCode(input: string) {
    const wanted = input.trim().toLowerCase();
    return Object.entries(GoogleLanguages).find(([code, name]) => code !== "auto" && (code.toLowerCase() === wanted || name.toLowerCase() === wanted))?.[0];
}

const settings = definePluginSettings({
    language: {
        type: OptionType.STRING,
        description: "Language /translate translates into when you don't pick one, as a name or code like Spanish or es.",
        default: "en",
        isValid: (value: string) => languageCode(value) ? true : "Not a language Google Translate knows, try a name like Spanish or a code like es.",
    },
});

export default definePlugin({
    name: "QuickTranslate",
    description: "Adds /translate, which translates the last message in the channel, yours or anyone's, and sends the translation.",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["CommandsAPI"],
    tags: ["Utility", "Commands"],
    settings,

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
                // private bot replies (like an earlier /translate preview) only exist on your screen, skip those
                text = MessageStore.getMessages(channel.id)._array.findLast(m =>
                    // normal messages and replies only, not system messages like "X joined"
                    [MessageType.DEFAULT, MessageType.REPLY].includes(m.type) && !m.hasFlag(MessageFlags.EPHEMERAL) && m.content.trim()
                )?.content ?? "";
                if (!text) return reply("There's no text message here that I can see. Scroll up to load one, or use the text option.");
            }

            let translation: string;
            try {
                ({ text: translation } = await googleTranslate(text, "auto", code));
            } catch {
                return reply("Google Translate didn't answer. Check your connection and try again.");
            }

            if (findOption(opts, "preview", false)) return reply(translation);
            if (translation.length > MAX_LENGTH) return reply(`The translation is longer than Discord allows (${translation.length} of ${MAX_LENGTH} characters), so I didn't send it.`);
            sendMessage(channel.id, { content: translation });
        },
    }],
});

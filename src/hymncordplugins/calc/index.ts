/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { sendMessage } from "@utils/discord";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin from "@utils/types";

import { evaluate, formatResult } from "./math";

export default definePlugin({
    name: "Calc",
    description: "A calculator in chat: /calc (12.5*4)^2 + sqrt(16)",
    authors: [HYMNCORD_AUTHOR],
    dependencies: ["CommandsAPI"],
    tags: ["Utility", "Commands"],

    commands: [{
        name: "calc",
        description: "Calculate something. Only you see the answer unless you choose to send it",
        inputType: ApplicationCommandInputType.BUILT_IN,
        options: [
            { name: "expression", description: "Like 2+2, 0.15*80, sqrt(2), 5!, 2^10 or 3(4+5)", type: ApplicationCommandOptionType.STRING, required: true },
            { name: "send", description: "Post the answer in the chat", type: ApplicationCommandOptionType.BOOLEAN, required: false },
        ],
        execute(opts, { channel }) {
            const input = String(findOption(opts, "expression", "")).trim();
            let answer: string;
            try {
                answer = formatResult(evaluate(input));
            } catch (e: any) {
                return sendBotMessage(channel.id, { content: `Couldn't calculate \`${input}\`: ${e.message}` });
            }
            const line = `\`${input}\` = **${answer}**`;
            if (findOption(opts, "send", false)) sendMessage(channel.id, { content: line });
            else sendBotMessage(channel.id, { content: line });
        },
    }],
});

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Calc for Phoenix, the same calculator as src/hymncordplugins/calc.

import { evaluate, formatResult } from "../../../src/hymncordplugins/calc/math";

phoenix.commands.register({
    name: "calc",
    description: "Calculate something. Only you see the answer unless you choose to send it",
    options: [
        { name: "expression", description: "Like 2+2, 0.15*80, sqrt(2), 5!, 2^10 or 3(4+5)", type: "text", required: true },
        { name: "send", description: "Post the answer in the chat", type: "boolean" },
    ],
    execute(_args, ctx) {
        const input = String(ctx.options?.expression ?? "").trim();
        let answer: string;
        try {
            answer = formatResult(evaluate(input));
        } catch (e: any) {
            return void ctx.reply(`Couldn't calculate \`${input}\`: ${e.message}`);
        }
        const line = `\`${input}\` = **${answer}**`;
        if (ctx.options?.send) return line;
        ctx.reply(line);
    },
});

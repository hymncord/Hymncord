/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, findOption, sendBotMessage } from "@api/Commands";
import { sendMessage } from "@utils/discord";
import { HYMNCORD_AUTHOR } from "@utils/hymncord";
import definePlugin from "@utils/types";

// A small, safe calculator (no eval). Supports + - * / % ^ !, parentheses,
// implicit multiplication like 2(3+4), and common functions and constants.

const FUNCS: Record<string, (...a: number[]) => number> = {
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    log: Math.log10, ln: Math.log, log2: Math.log2, exp: Math.exp, min: Math.min, max: Math.max,
};
const CONSTS: Record<string, number> = { pi: Math.PI, "π": Math.PI, e: Math.E, tau: Math.PI * 2 };

type Tok = { t: "num"; v: number; } | { t: "id"; v: string; } | { t: "op"; v: string; };

function tokenize(src: string): Tok[] {
    const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/,(?=\d{3}\b)/g, ""); // 1,000 -> 1000
    const out: Tok[] = [];
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if (/\s/.test(c)) { i++; continue; }
        const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
        if (num) { out.push({ t: "num", v: Number(num[0]) }); i += num[0].length; continue; }
        const id = /^[a-zπ][a-z0-9]*/i.exec(s.slice(i));
        if (id) { out.push({ t: "id", v: id[0].toLowerCase() }); i += id[0].length; continue; }
        if ("+-*/%^!(),".includes(c)) {
            out.push({ t: "op", v: s.startsWith("**", i) ? "^" : c });
            i += s.startsWith("**", i) ? 2 : 1;
            continue;
        }
        throw new Error(`I don't know what "${c}" means.`);
    }
    return out;
}

export function evaluate(src: string): number {
    const toks = tokenize(src);
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v: string) => peek()?.t === "op" && peek().v === v;
    const expect = (v: string) => { if (!isOp(v)) throw new Error(`Expected "${v}".`); p++; };

    const expr = (): number => {
        let v = term();
        while (isOp("+") || isOp("-")) v = toks[p++].v === "+" ? v + term() : v - term();
        return v;
    };
    const term = (): number => {
        let v = unary();
        for (; ;) {
            if (isOp("*")) { p++; v *= unary(); } else if (isOp("/")) { p++; v /= unary(); } else if (isOp("%")) { p++; v %= unary(); }
            // implicit multiplication: 2pi, 3(4+5), (1+2)(3+4)
            else if (peek() && (peek().t === "num" || peek().t === "id" || isOp("("))) v *= power();
            else return v;
        }
    };
    const unary = (): number => {
        if (isOp("-")) { p++; return -unary(); }
        if (isOp("+")) { p++; return unary(); }
        return power();
    };
    const power = (): number => {
        const base = postfix();
        if (isOp("^")) { p++; return base ** unary(); } // right-associative, allows 2^-1
        return base;
    };
    const postfix = (): number => {
        let v = primary();
        while (isOp("!")) {
            p++;
            if (!Number.isInteger(v) || v < 0 || v > 170) throw new Error("Factorial only works for whole numbers 0 to 170.");
            let f = 1;
            for (let i = 2; i <= v; i++) f *= i;
            v = f;
        }
        return v;
    };
    const primary = (): number => {
        const tok = toks[p++];
        if (!tok) throw new Error("The expression ends too early.");
        if (tok.t === "num") return tok.v;
        if (tok.t === "op" && tok.v === "(") { const v = expr(); expect(")"); return v; }
        if (tok.t === "id") {
            if (tok.v in FUNCS && isOp("(")) {
                p++;
                const args = [expr()];
                while (isOp(",")) { p++; args.push(expr()); }
                expect(")");
                return FUNCS[tok.v](...args);
            }
            if (tok.v in CONSTS) return CONSTS[tok.v];
            throw new Error(`I don't know "${tok.v}".`);
        }
        throw new Error(`Unexpected "${tok.v}".`);
    };

    const result = expr();
    if (p < toks.length) throw new Error(`Unexpected "${toks[p].v}".`);
    return result;
}

export function formatResult(n: number) {
    if (Number.isNaN(n)) return "not a number";
    if (!Number.isFinite(n)) return n > 0 ? "infinity" : "-infinity";
    if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toLocaleString("en-US");
    const abs = Math.abs(n);
    if (abs !== 0 && (abs < 1e-6 || abs >= 1e21)) return n.toExponential(8).replace(/\.?0+e/, "e");
    return String(Number(n.toPrecision(12)));
}

export default definePlugin({
    name: "Calc",
    description: "A calculator in chat: /calc (12.5*4)^2 + sqrt(16)",
    authors: [HYMNCORD_AUTHOR],
    enabledByDefault: true,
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

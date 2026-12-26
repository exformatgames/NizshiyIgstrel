/**
 * Emits the B42 version-folder mod.info for the generated pack.
 */

import { BASE_CONTRACT } from "../core/base-contract.js";

function singleLine(value) {
    return String(value).replace(/\r\n?|\n/g, " ").replace(/\s+/g, " ").trim();
}

export function emitModInfo(model) {
    const pack = model.pack;
    const lines = [`name=${singleLine(pack.name.ru ?? pack.name.en)}`];
    lines.push(`id=${pack.id}`);
    if (pack.author.trim() !== "") {
        lines.push(`author=${singleLine(pack.author)}`);
    }
    lines.push(`modversion=${pack.version}`);
    lines.push(`versionMin=${BASE_CONTRACT.targetVersionMin}`);
    if (pack.description !== null) {
        for (const language of ["ru", "en"]) {
            const text = singleLine(pack.description[language] ?? "");
            if (text !== "") {
                lines.push(`description=${text}`);
            }
        }
    }
    lines.push(`require=${BASE_CONTRACT.baseModId}`);
    lines.push("poster=poster.png");
    return { path: "42.23/mod.info", content: `${lines.join("\n")}\n` };
}

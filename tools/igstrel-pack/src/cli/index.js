#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compilePack, validatePack } from "../core/compile.js";
import { countIssues, error, formatIssue, formatIssues } from "../core/diagnostics.js";
import { ITEM_TYPE_INFO, SUPPORTED_TYPES } from "../core/schema.js";
import { createAssetReader, findDefaultOutDir, readJsonFile, writeCompiledFiles } from "./io.js";

const USAGE = [
    "igstrel-pack — компилятор контент-паков для «Низший: Игстрел»",
    "",
    "Команды:",
    "  validate <pack.json> [--json]            проверить pack.json и иконки",
    "  compile <pack.json> [--out <dir>] [--json]  собрать мод-пак",
    "  list-types [--json]                      доступные типы деталей",
    "",
    "Для compile --out задаёт корень мода (папку с 42.23/ и common/).",
    "Без --out папка ищется как Contents/mods/<PackId> вверх от pack.json.",
    "Плейсхолдеры <...> — обязательные аргументы.",
].join("\n");

function printUsage(stream = process.stdout) {
    stream.write(`${USAGE}\n`);
}

function printIssues(issues, stream = process.stdout) {
    if (issues.length === 0) {
        return;
    }
    stream.write(`${formatIssues(issues)}\n`);
}

function emitJson(value) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function loadPack(packFile) {
    const absolute = path.resolve(packFile);
    const loaded = readJsonFile(absolute);
    if (loaded.error !== null) {
        return {
            absolute,
            value: null,
            issues: [error("file_read_error", packFile, `Не удалось прочитать JSON: ${loaded.error.message}`)],
        };
    }
    return { absolute, value: loaded.value, issues: [] };
}

function loadAssetReader(packFile) {
    return createAssetReader(path.dirname(packFile));
}

function reportValidation(packFile, issues, asJson) {
    const counts = countIssues(issues);
    const ok = counts.errors === 0;
    if (asJson) {
        emitJson({ ok, command: "validate", pack: packFile, summary: counts, issues });
    } else {
        printIssues(issues);
        process.stdout.write(`Проверка: ошибок ${counts.errors}, предупреждений ${counts.warnings}.\n`);
    }
    return ok ? 0 : 1;
}

function commandValidate(positionals, values) {
    if (positionals.length !== 1) {
        process.stderr.write("validate: нужен ровно один путь к pack.json.\n");
        return 2;
    }
    const loaded = loadPack(positionals[0]);
    const issues = [...loaded.issues];
    if (loaded.issues.length === 0) {
        issues.push(...validatePack(loaded.value, { readAsset: loadAssetReader(loaded.absolute) }));
    }
    return reportValidation(loaded.absolute, issues, Boolean(values.json));
}

function commandCompile(positionals, values) {
    if (positionals.length !== 1) {
        process.stderr.write("compile: нужен ровно один путь к pack.json.\n");
        return 2;
    }
    const loaded = loadPack(positionals[0]);
    if (loaded.issues.length > 0) {
        const count = countIssues(loaded.issues);
        if (values.json) {
            emitJson({ ok: false, command: "compile", pack: loaded.absolute, summary: count, issues: loaded.issues });
        } else {
            printIssues(loaded.issues);
            process.stdout.write(`Сборка: ошибок ${count.errors}, предупреждений ${count.warnings}. Файлы не записаны.\n`);
        }
        return 1;
    }

    const compiled = compilePack(loaded.value, { readAsset: loadAssetReader(loaded.absolute) });
    const counts = countIssues(compiled.issues);
    if (counts.errors > 0) {
        if (values.json) {
            emitJson({ ok: false, command: "compile", pack: loaded.absolute, summary: counts, issues: compiled.issues });
        } else {
            printIssues(compiled.issues);
            process.stdout.write(`Сборка: ошибок ${counts.errors}, предупреждений ${counts.warnings}. Файлы не записаны.\n`);
        }
        return 1;
    }

    const outDir = values.out !== undefined
        ? path.resolve(values.out)
        : findDefaultOutDir(loaded.absolute, compiled.manifest.packId);
    if (outDir === null) {
        const issue = error("out_dir_not_found", "--out",
            "Не найдена папка Contents/mods выше pack.json. Укажите --out <папка мода>.");
        if (values.json) {
            emitJson({ ok: false, command: "compile", pack: loaded.absolute, issues: [issue] });
        } else {
            process.stdout.write(`${formatIssue(issue)}\n`);
        }
        return 2;
    }

    const stats = writeCompiledFiles(outDir, compiled.files);
    if (values.json) {
        emitJson({
            ok: true,
            command: "compile",
            pack: loaded.absolute,
            outDir,
            fileCount: stats.total,
            changed: stats.changed,
            unchanged: stats.unchanged,
            summary: counts,
            issues: compiled.issues,
        });
    } else {
        printIssues(compiled.issues);
        process.stdout.write(
            `Собрано файлов: ${stats.total}; изменено: ${stats.changed}, без изменений: ${stats.unchanged}.\n`
            + `Папка мода: ${outDir}\n`,
        );
    }
    return 0;
}

function commandListTypes(values) {
    const types = SUPPORTED_TYPES.map((id) => ({
        id,
        title: ITEM_TYPE_INFO[id].title,
        description: ITEM_TYPE_INFO[id].description,
    }));
    if (values.json) {
        emitJson({ ok: true, command: "list-types", types });
    } else {
        process.stdout.write("Доступные типы деталей:\n");
        for (const type of types) {
            process.stdout.write(`  ${type.id} — ${type.title}: ${type.description}\n`);
        }
    }
    return 0;
}

/**
 * @param {string[]} argv arguments after the executable and script name
 * @returns {number} exit code
 */
export function main(argv) {
    if (argv.length === 0) {
        printUsage(process.stderr);
        return 2;
    }
    if (argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
        printUsage();
        return 0;
    }

    const command = argv[0];
    let parsed;
    try {
        parsed = parseArgs({
            args: argv.slice(1),
            allowPositionals: true,
            options: {
                out: { type: "string" },
                json: { type: "boolean" },
                help: { type: "boolean", short: "h" },
            },
        });
    } catch (cause) {
        process.stderr.write(`${cause.message}\n\n`);
        printUsage(process.stderr);
        return 2;
    }
    const { values, positionals } = parsed;
    if (values.help) {
        printUsage();
        return 0;
    }
    if (command === "validate") {
        return commandValidate(positionals, values);
    }
    if (command === "compile") {
        return commandCompile(positionals, values);
    }
    if (command === "list-types") {
        if (positionals.length > 0) {
            process.stderr.write("list-types не принимает позиционных аргументов.\n");
            return 2;
        }
        return commandListTypes(values);
    }

    process.stderr.write(`Неизвестная команда: ${command}\n\n`);
    printUsage(process.stderr);
    return 2;
}

const isEntryPoint = process.argv[1] !== undefined
    && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntryPoint) {
    process.exitCode = main(process.argv.slice(2));
}

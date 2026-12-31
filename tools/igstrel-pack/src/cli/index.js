#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compilePack, validatePack } from "../core/compile.js";
import { countIssues, error, formatIssue, formatIssues } from "../core/diagnostics.js";
import { ITEM_TYPE_INFO, SUPPORTED_TYPES } from "../core/schema.js";
import { readBaseFacts } from "./base.js";
import { createAssetReader, findDefaultOutDir, readJsonFile } from "./io.js";
import { applyRebuildPlan, planRebuild, summarizePlan } from "./sync.js";
import { runUi } from "../ui/server.js";

const USAGE = [
    "igstrel-pack — компилятор контент-паков для «Низший: Игстрел»",
    "",
    "Команды:",
    "  validate <pack.json> [--base <dir>] [--json]             проверить pack.json и иконки",
    "  compile <pack.json> [--out <dir>] [--dry-run] [--base <dir>] [--json]",
    "                                                           собрать мод-пак",
    "  list-types [--json]                                     доступные типы деталей",
    "  ui <pack.json> [--out <dir>] [--port <номер>] [--projects-dir <dir>] [--base <dir>] [--game <dir>]",
    "                                                           локальный веб-редактор пака",
    "",
    "Для compile --out задаёт корень мода (папку с 42.23/ и common/).",
    "Без --out папка ищется как Contents/mods/<PackId> вверх от pack.json.",
    "--dry-run показывает добавленные/изменённые/удалённые файлы и ничего не пишет.",
    "--base <dir> дополнительно сверяет коллизии с реальными файлами базы.",
    "--game <dir> задаёт каталог Project Zomboid/media для 3D-просмотра.",
    "ui слушает только 127.0.0.1 и открывается по адресу из вывода.",
].join("\n");

const OPTION_DEFINITIONS = {
    out: { type: "string" },
    base: { type: "string" },
    json: { type: "boolean" },
    "dry-run": { type: "boolean" },
    port: { type: "string" },
    "projects-dir": { type: "string" },
    game: { type: "string" },
    help: { type: "boolean", short: "h" },
};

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

function loadOptionalBase(values, issues) {
    if (values.base === undefined) {
        return null;
    }
    const loaded = readBaseFacts(values.base);
    for (const entry of loaded.issues) {
        issues.push(entry);
    }
    return loaded.facts;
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
        let baseFacts = null;
        if (values.base !== undefined) {
            const baseResult = readBaseFacts(values.base);
            issues.push(...baseResult.issues);
            baseFacts = baseResult.facts;
        }
        issues.push(...validatePack(loaded.value, {
            readAsset: loadAssetReader(loaded.absolute),
            baseFacts,
        }));
    }
    return reportValidation(loaded.absolute, issues, Boolean(values.json));
}

function reportCompileFailure(packFile, issues, values, outDir = undefined, exitCode = 1) {
    const counts = countIssues(issues);
    if (values.json) {
        const payload = {
            ok: false,
            command: "compile",
            dryRun: Boolean(values["dry-run"]),
            pack: packFile,
            summary: counts,
            issues,
        };
        if (outDir !== undefined) {
            payload.outDir = outDir;
        }
        emitJson(payload);
    } else {
        printIssues(issues);
        process.stdout.write(
            `Сборка: ошибок ${counts.errors}, предупреждений ${counts.warnings}. `
            + "Файлы не записаны.\n",
        );
    }
    return exitCode;
}

function printChangeList(summary, stream = process.stdout) {
    for (const entry of summary.added) {
        stream.write(`+ ${entry}\n`);
    }
    for (const entry of summary.changed) {
        stream.write(`~ ${entry}\n`);
    }
    for (const entry of summary.removed) {
        stream.write(`- ${entry}\n`);
    }
    if (summary.added.length === 0 && summary.changed.length === 0 && summary.removed.length === 0) {
        stream.write("Изменений нет.\n");
    }
}

function commandCompile(positionals, values) {
    if (positionals.length !== 1) {
        process.stderr.write("compile: нужен ровно один путь к pack.json.\n");
        return 2;
    }
    const dryRun = Boolean(values["dry-run"]);
    const loaded = loadPack(positionals[0]);
    const preIssues = [...loaded.issues];
    if (loaded.issues.length > 0) {
        return reportCompileFailure(loaded.absolute, preIssues, values);
    }

    let baseFacts = null;
    if (values.base !== undefined) {
        const baseResult = readBaseFacts(values.base);
        baseFacts = baseResult.facts;
        if (baseResult.issues.length > 0) {
            return reportCompileFailure(loaded.absolute, baseResult.issues, values);
        }
    }

    const compiled = compilePack(loaded.value, {
        readAsset: loadAssetReader(loaded.absolute),
        baseFacts,
    });
    if (countIssues(compiled.issues).errors > 0) {
        return reportCompileFailure(loaded.absolute, compiled.issues, values);
    }

    const outDir = values.out !== undefined
        ? path.resolve(values.out)
        : findDefaultOutDir(loaded.absolute, compiled.manifest.packId);
    if (outDir === null) {
        const issue = error("out_dir_not_found", "--out",
            "Не найдена папка Contents/mods выше pack.json. Укажите --out <папка мода>.");
        return reportCompileFailure(loaded.absolute, [issue], values, undefined, 2);
    }

    let planResult;
    try {
        planResult = planRebuild(outDir, compiled.files, compiled.manifest.packId);
    } catch (cause) {
        return reportCompileFailure(loaded.absolute, [
            ...compiled.issues,
            error("output_plan_error", outDir, `Не удалось построить план пересборки: ${cause.message}`),
        ], values, outDir);
    }

    const issues = [...compiled.issues, ...planResult.issues];
    if (countIssues(issues).errors > 0 || planResult.plan === null) {
        if (planResult.plan === null && !issues.some((entry) => entry.severity === "error")) {
            issues.push(error("output_plan_error", outDir, "Не удалось построить план пересборки."));
        }
        return reportCompileFailure(loaded.absolute, issues, values, outDir);
    }

    const plan = planResult.plan;
    const changes = summarizePlan(plan);
    const counts = countIssues(issues);
    if (!dryRun) {
        try {
            applyRebuildPlan(plan);
        } catch (cause) {
            return reportCompileFailure(loaded.absolute, [
                ...issues,
                error("output_write_error", outDir, `Ошибка записи: ${cause.message}`),
            ], values, outDir);
        }
    }

    const added = changes.added.length;
    const changed = changes.changed.length;
    const unchanged = changes.unchanged.length;
    const removed = changes.removed.length;
    if (values.json) {
        emitJson({
            ok: true,
            command: "compile",
            dryRun,
            pack: loaded.absolute,
            outDir,
            fileCount: plan.outputs.length,
            added,
            changed,
            unchanged,
            removed,
            files: changes,
            summary: counts,
            issues,
        });
    } else {
        printIssues(issues);
        printChangeList(changes);
        if (dryRun) {
            process.stdout.write(
                `Dry-run: файлов ${plan.outputs.length}; будет добавлено ${added}, изменено ${changed}, `
                + `без изменений ${unchanged}, удалено ${removed}. Файлы не записывались.\n`
                + `Папка мода: ${outDir}\n`,
            );
        } else {
            process.stdout.write(
                `Собрано файлов: ${plan.outputs.length}; добавлено ${added}, изменено ${changed}, `
                + `без изменений ${unchanged}, удалено ${removed}.\n`
                + `Папка мода: ${outDir}\n`,
            );
        }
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

function commandUi(positionals, values) {
    if (positionals.length !== 1) {
        process.stderr.write("ui: нужно указать путь к pack.json.\n");
        return 2;
    }
    let port = 4731;
    if (values.port !== undefined) {
        const parsed = Number(values.port);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
            process.stderr.write("ui: --port должен быть целым числом 1..65535.\n");
            return 2;
        }
        port = parsed;
    }
    try {
        runUi({
            packFile: positionals[0],
            outDir: values.out ?? null,
            port,
            projectsDir: values["projects-dir"] ?? null,
            baseDir: values.base ?? null,
            gameDir: values.game ?? null,
        }).catch((cause) => {
            process.stderr.write(`Ошибка UI: ${cause.message}\n`);
            process.exitCode = 1;
        });
    } catch (cause) {
        process.stderr.write(`Ошибка UI: ${cause.message}\n`);
        return 1;
    }
    // Keep the process alive while the HTTP server is listening.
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
            options: OPTION_DEFINITIONS,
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
    if (command === "ui") {
        return commandUi(positionals, values);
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

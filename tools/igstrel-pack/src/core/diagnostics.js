/**
 * Diagnostic helpers shared by validation, emitters and CLI.
 * Issue shape: { severity: "error"|"warning", code, path, message }
 */

export function issue(severity, code, path, message) {
    return { severity, code, path, message };
}

export function error(code, path, message) {
    return issue("error", code, path, message);
}

export function warning(code, path, message) {
    return issue("warning", code, path, message);
}

export function hasErrors(issues) {
    return issues.some((entry) => entry.severity === "error");
}

export function formatIssue(entry) {
    const label = entry.severity === "error" ? "ОШИБКА" : "ПРЕДУПРЕЖДЕНИЕ";
    const location = entry.path ? ` ${entry.path}` : "";
    return `${label} [${entry.code}]${location}: ${entry.message}`;
}

export function formatIssues(issues) {
    return issues.map(formatIssue).join("\n");
}

export function countIssues(issues) {
    let errors = 0;
    let warnings = 0;
    for (const entry of issues) {
        if (entry.severity === "error") {
            errors += 1;
        } else {
            warnings += 1;
        }
    }
    return { errors, warnings };
}

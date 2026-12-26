/**
 * Free automated translation for the local UI.
 *
 * No API key is required: requests go to the unofficial Google Translate
 * endpoint first and fall back to MyMemory when it fails or is rate-limited.
 * Only short field texts (names, descriptions, templates) are translated.
 * Placeholders like `{caliber}`, `%s`, `%%` and line breaks are masked with
 * tokens before sending so the provider cannot translate or drop them.
 */

export const TRANSLATE_LANGS = ["ru", "en"];
export const FREE_TRANSLATE_PROVIDERS = ["google", "mymemory"];
export const MAX_TRANSLATE_TEXT = 2000;

export class TranslateError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "TranslateError";
        this.code = code;
    }
}

/** Masks placeholders and line breaks that must survive translation untouched. */
export function protectPlaceholders(text) {
    const tokens = [];
    const source = String(text ?? "");
    const masked = source.replace(/\{[A-Za-z0-9_]+\}|%[sd%]|%\d+|\r?\n/g, (match) => {
        const index = tokens.length;
        tokens.push(match);
        return `__IGPH${index}__`;
    });
    return { text: masked, tokens };
}

/** Restores tokens created by protectPlaceholders after translation. */
export function restorePlaceholders(text, tokens) {
    const result = String(text ?? "");
    return result.replace(/_{0,4}\s*IGPH\s*(\d+)\s*_{0,4}/gi, (match, digits) => {
        const token = tokens[Number(digits)];
        return token === undefined ? match : token;
    });
}

export function decodeHtmlEntities(text) {
    const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
    return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
        if (code[0] === "#") {
            const hex = code[1]?.toLowerCase() === "x";
            const value = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
            return Number.isFinite(value) && value > 0 && value <= 0x10ffff
                ? String.fromCodePoint(value) : match;
        }
        return named[code.toLowerCase()] ?? match;
    });
}

async function fetchJson(fetchImpl, url, timeoutMs) {
    const init = { headers: { Accept: "application/json" } };
    if (Number.isFinite(timeoutMs) && timeoutMs > 0 && typeof AbortSignal?.timeout === "function") {
        init.signal = AbortSignal.timeout(timeoutMs);
    }
    const response = await fetchImpl(url, init);
    if (!response || response.ok === false) {
        throw new Error(`HTTP ${response?.status ?? "?"}`);
    }
    return response.json();
}

const PROVIDERS = {
    async google({ text, from, to, fetchImpl, timeoutMs }) {
        const url = "https://translate.googleapis.com/translate_a/single"
            + `?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}`
            + `&dt=t&q=${encodeURIComponent(text)}`;
        const data = await fetchJson(fetchImpl, url, timeoutMs);
        if (!Array.isArray(data) || !Array.isArray(data[0])) {
            throw new Error("Неожиданный ответ переводчика.");
        }
        const translation = data[0]
            .map((part) => (Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""))
            .join("")
            .trim();
        if (translation === "") {
            throw new Error("Пустой ответ переводчика.");
        }
        return translation;
    },
    async mymemory({ text, from, to, fetchImpl, timeoutMs }) {
        const url = "https://api.mymemory.translated.net/get"
            + `?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${from}|${to}`)}`;
        const data = await fetchJson(fetchImpl, url, timeoutMs);
        const status = data?.responseStatus;
        if ((status !== 200 && status !== "200") || data?.quotaFinished === true) {
            throw new Error(`MyMemory: статус ${status ?? "?"}.`);
        }
        const raw = data?.responseData?.translatedText;
        if (typeof raw !== "string" || raw.trim() === "" || /MYMEMORY WARNING/i.test(raw)) {
            throw new Error("Пустой ответ MyMemory.");
        }
        return decodeHtmlEntities(raw).trim();
    },
};

/**
 * Creates a translator with an in-memory cache and provider fallback chain.
 * `fetchImpl` is injectable for tests (no real network calls there).
 */
export function createTranslator({
    fetchImpl,
    providers,
    timeoutMs = 7000,
    cacheLimit = 200,
    maxTextLength = MAX_TRANSLATE_TEXT,
} = {}) {
    const fetchFn = fetchImpl === undefined
        ? globalThis.fetch
        : (typeof fetchImpl === "function" ? fetchImpl : null);
    const order = (Array.isArray(providers) && providers.length > 0 ? providers : FREE_TRANSLATE_PROVIDERS)
        .filter((name) => Object.hasOwn(PROVIDERS, name));
    const cache = new Map();
    return {
        async translate({ text, from, to } = {}) {
            if (typeof from !== "string" || typeof to !== "string"
                || !TRANSLATE_LANGS.includes(from) || !TRANSLATE_LANGS.includes(to)) {
                throw new TranslateError("invalid_request", "Язык перевода должен быть ru или en.");
            }
            if (from === to) {
                throw new TranslateError("invalid_request", "Языки перевода совпадают.");
            }
            const source = typeof text === "string" ? text.trim() : "";
            if (source === "") {
                throw new TranslateError("invalid_request", "Пустой текст для перевода.");
            }
            if (source.length > maxTextLength) {
                throw new TranslateError("too_long",
                    `Слишком длинный текст для перевода (максимум ${maxTextLength} символов).`);
            }
            const { text: protectedText, tokens } = protectPlaceholders(source);
            const cacheKey = `${from}:${to}:${protectedText}`;
            const cached = cache.get(cacheKey);
            if (cached) {
                cache.delete(cacheKey);
                cache.set(cacheKey, cached);
                return { ...cached };
            }
            if (typeof fetchFn !== "function") {
                throw new TranslateError("unavailable", "Сеть недоступна.");
            }
            let lastError = null;
            for (const name of order) {
                try {
                    const raw = String(
                        await PROVIDERS[name]({
                            text: protectedText, from, to, fetchImpl: fetchFn, timeoutMs,
                        }) ?? "",
                    ).trim();
                    if (tokens.length > 0) {
                        const found = new Set();
                        for (const match of raw.matchAll(/_{0,4}\s*IGPH\s*(\d+)\s*_{0,4}/gi)) {
                            found.add(Number(match[1]));
                        }
                        const lost = tokens.findIndex((_, index) => !found.has(index));
                        if (lost >= 0) {
                            throw new Error(`Переводчик потерял плейсхолдер ${tokens[lost]}.`);
                        }
                    }
                    const translation = restorePlaceholders(raw, tokens).trim();
                    if (translation === "") {
                        throw new Error("Пустой ответ переводчика.");
                    }
                    const entry = { translation, provider: name, from, to };
                    cache.set(cacheKey, entry);
                    if (cache.size > cacheLimit) {
                        cache.delete(cache.keys().next().value);
                    }
                    return { ...entry };
                } catch (cause) {
                    lastError = cause;
                }
            }
            throw new TranslateError("unavailable",
                `Переводчик недоступен${lastError ? `: ${lastError.message}` : ""}.`);
        },
        clearCache() {
            cache.clear();
        },
        cacheSize() {
            return cache.size;
        },
    };
}

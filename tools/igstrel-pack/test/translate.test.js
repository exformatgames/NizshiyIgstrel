import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createTranslator,
    decodeHtmlEntities,
    protectPlaceholders,
    restorePlaceholders,
} from "../src/ui/translate.js";

function jsonResponse(value, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => value };
}

test("placeholders, percent tokens and line breaks survive translation", () => {
    const source = "Иглы игстрела ({caliber}, {ammo}) 100%% %s\nвторая строка";
    const { text, tokens } = protectPlaceholders(source);
    assert.equal(text.includes("{caliber}"), false);
    assert.equal(text.includes("{ammo}"), false);
    assert.equal(text.includes("\n"), false);
    assert.equal(tokens.length, 5);
    assert.equal(restorePlaceholders(text, tokens), source);
    // Tolerant to a provider adding spaces around the mask.
    assert.equal(restorePlaceholders("Needles ( _ IGPH0 _ , __IGPH1__ )", tokens.slice(0, 2)),
        "Needles ( {caliber} , {ammo} )");
    assert.equal(decodeHtmlEntities("A &amp; B &quot;x&quot; &#39;y&#39; &#x41;"), "A & B \"x\" 'y' A");
});

test("google free provider parses segments and restores placeholders", async () => {
    const calls = [];
    const translator = createTranslator({
        fetchImpl: async (url) => {
            calls.push(url);
            return jsonResponse([
                [["Igstrel ", "Иглы игстрела ", null], ["Needles (__IGPH0__, __IGPH1__)", "(__IGPH0__, __IGPH1__)", null]],
                null,
                "en",
            ]);
        },
    });
    const result = await translator.translate({
        text: "Иглы игстрела ({caliber}, {ammo})",
        from: "ru",
        to: "en",
    });
    assert.equal(result.translation, "Igstrel Needles ({caliber}, {ammo})");
    assert.equal(result.provider, "google");
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^https:\/\/translate\.googleapis\.com\/translate_a\/single\?/);
    assert.match(calls[0], /sl=ru/);
    assert.match(calls[0], /tl=en/);
    assert.match(calls[0], /__IGPH0__/);
    assert.equal(calls[0].includes("{caliber}"), false);
});

test("mymemory is used as fallback and decodes entities", async () => {
    const calls = [];
    const translator = createTranslator({
        fetchImpl: async (url) => {
            calls.push(url);
            if (url.includes("translate.googleapis.com")) {
                return jsonResponse({}, 503);
            }
            return jsonResponse({
                responseData: { translatedText: "Igstrel &amp; Needles __IGPH0__" },
                responseStatus: 200,
            });
        },
    });
    const result = await translator.translate({
        text: "Иглы {caliber}",
        from: "ru",
        to: "en",
    });
    assert.equal(result.provider, "mymemory");
    assert.equal(result.translation, "Igstrel & Needles {caliber}");
    assert.equal(calls.length, 2);
    assert.match(calls[1], /^https:\/\/api\.mymemory\.translated\.net\/get\?/);
    assert.match(calls[1], /langpair=ru%7Cen/);
});

test("providers failing, returning warnings or empty text are reported as unavailable", async () => {
    const translator = createTranslator({
        fetchImpl: async (url) => {
            if (url.includes("translate.googleapis.com")) {
                return jsonResponse([[["", ""]]]);
            }
            return jsonResponse({
                responseData: { translatedText: "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS" },
                responseStatus: 200,
            });
        },
    });
    await assert.rejects(() => translator.translate({ text: "Привет", from: "ru", to: "en" }),
        (error) => error.code === "unavailable");

    const quota = createTranslator({
        fetchImpl: async (url) => {
            if (url.includes("translate.googleapis.com")) {
                throw new Error("offline");
            }
            return jsonResponse({ responseStatus: 429, responseData: { translatedText: "" } });
        },
    });
    await assert.rejects(() => quota.translate({ text: "Привет", from: "ru", to: "en" }),
        (error) => error.code === "unavailable");

    const noFetch = createTranslator({ fetchImpl: null });
    await assert.rejects(() => noFetch.translate({ text: "Привет", from: "ru", to: "en" }),
        (error) => error.code === "unavailable");
});

test("a translation that loses a placeholder is rejected and the next provider is tried", async () => {
    const translator = createTranslator({
        fetchImpl: async (url) => {
            if (url.includes("translate.googleapis.com")) {
                return jsonResponse([[[
                    "Igstrel Needles", "Иглы игстрела ({caliber})",
                ]]]);
            }
            return jsonResponse({
                responseData: { translatedText: "Igstrel Needles __IGPH0__" },
                responseStatus: 200,
            });
        },
    });
    const result = await translator.translate({
        text: "Иглы игстрела ({caliber})",
        from: "ru",
        to: "en",
    });
    assert.equal(result.provider, "mymemory");
    assert.equal(result.translation, "Igstrel Needles {caliber}");

    const broken = createTranslator({
        providers: ["google"],
        fetchImpl: async () => jsonResponse([[[
            "Igstrel Needles", "Иглы игстрела ({caliber})",
        ]]]),
    });
    await assert.rejects(() => broken.translate({
        text: "Иглы игстрела ({caliber})",
        from: "ru",
        to: "en",
    }), (error) => error.code === "unavailable" && /\{caliber\}/.test(error.message));
});

test("translation results are cached and bounded", async () => {
    let calls = 0;
    const translator = createTranslator({
        fetchImpl: async () => {
            calls += 1;
            return jsonResponse([[["Hello", "Привет"]]]);
        },
        cacheLimit: 2,
    });
    const first = await translator.translate({ text: "Привет", from: "ru", to: "en" });
    const second = await translator.translate({ text: "Привет", from: "ru", to: "en" });
    assert.equal(first.translation, "Hello");
    assert.deepEqual(second, first);
    assert.equal(calls, 1);
    assert.equal(translator.cacheSize(), 1);

    await translator.translate({ text: "Привет", from: "en", to: "ru" });
    await translator.translate({ text: "Мир", from: "ru", to: "en" });
    assert.equal(calls, 3);
    assert.equal(translator.cacheSize(), 2);
    // Oldest entry was evicted -> requested again.
    await translator.translate({ text: "Привет", from: "ru", to: "en" });
    assert.equal(calls, 4);
});

test("invalid translation requests are rejected before any network call", async () => {
    let calls = 0;
    const translator = createTranslator({
        fetchImpl: async () => {
            calls += 1;
            return jsonResponse([[["x", "x"]]]);
        },
        maxTextLength: 10,
    });
    await assert.rejects(() => translator.translate({ text: "Привет", from: "ru", to: "ru" }),
        (error) => error.code === "invalid_request");
    await assert.rejects(() => translator.translate({ text: "Привет", from: "de", to: "en" }),
        (error) => error.code === "invalid_request");
    await assert.rejects(() => translator.translate({ text: "   ", from: "ru", to: "en" }),
        (error) => error.code === "invalid_request");
    await assert.rejects(() => translator.translate({ text: "Очень длинный текст", from: "ru", to: "en" }),
        (error) => error.code === "too_long");
    assert.equal(calls, 0);
});

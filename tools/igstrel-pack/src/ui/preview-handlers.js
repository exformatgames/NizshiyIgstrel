/**
 * HTTP-обработчики 3D-просмотра (этап 1): статус игровых ассетов и выдача
 * геометрии/текстур моделей из источников `game` / `base` / `pack`.
 *
 * По аналогии с `base-handlers.js` модуль возвращает `{ handle(...) }`:
 * `handle(req, res, url, pathname)` возвращает `true`, если запрос обработан.
 */

import { resolveGameDir, scanGameAssets } from "../preview/game-dir.js";

function sendJson(res, status, payload) {
    const body = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": body.length,
        "Cache-Control": "no-store",
    });
    res.end(body);
}

/**
 * @param {{gameDir?: string|null}} [options]
 */
export function createPreviewHandlers(options = {}) {
    const explicitGameDir = typeof options.gameDir === "string" && options.gameDir.trim() !== ""
        ? options.gameDir
        : null;
    let cachedGameStatus = null;

    function gameStatus() {
        if (cachedGameStatus === null) {
            cachedGameStatus = resolveGameDir({ explicit: explicitGameDir });
        }
        return cachedGameStatus;
    }

    function handle(req, res, url, pathname) {
        if (req.method === "GET" && pathname === "/api/preview/status") {
            const game = gameStatus();
            const assets = scanGameAssets(game.found ? game.mediaDir : null);
            sendJson(res, 200, { ok: true, game, ...assets });
            return true;
        }
        return false;
    }

    return { handle, gameStatus };
}

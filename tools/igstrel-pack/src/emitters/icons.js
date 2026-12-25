import { makeItemPlaceholder, makePackPoster } from "../icons/placeholder.js";

export function emitItemIcons(model) {
    const files = [];
    for (const item of model.physicalItems) {
        if (item.icon.kind === "reuse") {
            continue;
        }
        let bytes;
        if (item.icon.kind === "file") {
            bytes = item.icon.data;
        } else {
            bytes = makeItemPlaceholder(item.kind, item.id);
        }
        files.push({
            path: `common/media/textures/Item_${item.id}.png`,
            content: bytes,
        });
    }
    return files;
}

export function emitPoster(model) {
    return {
        path: "42.23/poster.png",
        content: makePackPoster(model.pack.id),
    };
}

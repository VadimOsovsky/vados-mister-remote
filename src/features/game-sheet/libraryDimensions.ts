import catalog from '../../../catalog/library-dimensions.v1.json' with { type: 'json' };
import type { ConsoleKey } from '../../types';

const profiles: Record<string, { box: string | null; media: string; manual: string | null }> = catalog.profiles;
const formats: Record<string, { width: number; height: number }> = catalog.formats;

const variants: Record<string, { formats: string[]; byGameId: Record<string, string> }> = catalog.manualVariants;
const fallbackManual = { width: '80%', height: '80%' };

export function libraryBoxSize(consoleKey: ConsoleKey) {
    const box = profiles[catalog.consoles[consoleKey]]?.box;
    return box ? formats[box] : undefined;
}

function manualLength(profileId: string, gameId: string, ratio: number) {
    const profile = profiles[profileId];
    if (!profile.manual || !profile.box) return;
    const options = variants[profileId];
    const specific = options?.byGameId[gameId];
    if (specific && Object.hasOwn(options.byGameId, gameId)) {
        const format = formats[specific];
        return Math.max(format.width, format.height);
    }

    let best = formats[profile.manual];
    if (!(ratio > 0 && Number.isFinite(ratio))) return Math.max(best.width, best.height);
    // Compare relative aspect errors, independent of the scan's pixel resolution.
    const error = (format: typeof best) => Math.abs(Math.log(ratio * format.height / format.width));
    for (const id of options?.formats ?? []) {
        if (error(formats[id]) < error(best)) best = formats[id];
    }
    // A square booklet (or an unusual crop) must still fit inside the box when rotated.
    const box = formats[profile.box];
    const maxLength = Math.min(box.width, box.height) * Math.max(ratio, 1 / ratio);
    return Math.min(Math.max(best.width, best.height), maxLength);
}

export function libraryDimensions(consoleKey: ConsoleKey, gameId = '', manualRatio = 0) {
    const profileId = catalog.consoles[consoleKey];
    const profile = profiles[profileId];
    if (!profile?.box) return { manual: fallbackManual, front: undefined, cartridge: undefined };

    // Each card has the same square art area. Fit the box's longest side to it.
    const box = formats[profile.box];
    const extent = Math.max(box.width, box.height);
    const media = formats[profile.media];
    function size(length?: number) {
        if (!length) return;
        const side = Math.min(100, 100 * length / extent) + '%';
        return { width: side, height: side };
    }

    return {
        // Famicom shells share a width. Let the image determine the height.
        cartridge: profile.media === 'fc_cart'
            ? { width: 100 * formats[profile.media].width / extent + '%', height: 'auto' }
            : size(Math.max(media.width, media.height)),
        manual: size(manualLength(profileId, gameId, manualRatio)) ?? fallbackManual,
        front: undefined,
    };
}

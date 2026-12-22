import type { ConsoleKey, LaunchBoxGame } from '../../types';
import { libraryBoxSize } from '../game-sheet/libraryDimensions';

const shelfViewKey = 'playroom.shelfView';

// Keep the physical long edge for alternate editions, including portrait imports.
export function shelfBoxSize(consoleKey: ConsoleKey, frontRatio?: number, spineRatio?: number, topRatio?: number) {
    const format = libraryBoxSize(consoleKey) ?? libraryBoxSize('nes_ntsc')!;
    const extent = Math.max(format.width, format.height);
    const ratio = frontRatio || format.width / format.height;
    const height = extent / Math.max(1, ratio);
    const width = height * ratio;
    const depth = spineRatio ? height * Math.min(spineRatio, 1 / spineRatio)
        : topRatio ? width * Math.min(topRatio, 1 / topRatio) : extent * .14;
    const standOnEnd = (consoleKey === 'famicom' || consoleKey === 'av_famicom') && width > height;
    return { width, height, depth, standOnEnd };
}

export function spineFile(game: LaunchBoxGame, regions: string[], face: 'spine' | 'top' = 'spine') {
    return regions.map(region => game.images[region]?.[face]).find(Boolean)
        ?? Object.values(game.images).find(item => item[face])?.[face];
}

export type ShelfView = 'boxes' | 'media' | 'spines';

export function nextShelfView(view: ShelfView): ShelfView {
    return view === 'boxes' ? 'media' : view === 'media' ? 'spines' : 'boxes';
}

export function readShelfView(): ShelfView {
    try {
        const view = localStorage.getItem(shelfViewKey);
        return view === 'media' || view === 'spines' ? view : 'boxes';
    } catch { return 'boxes'; }
}

export function writeShelfView(view: ShelfView) {
    try { localStorage.setItem(shelfViewKey, view); }
    catch { /* The view still works when storage is disabled. */ }
}

import { createStore } from 'zustand/vanilla';
import type { GameOverrides, LaunchBoxGame } from '../types';
import { COVER_KEYS, getCoverSources } from '../lib/gameArtwork';
import { readPreview, writePreview } from './previewCache';
import { coverImageUrl, isUploadedCover, prepareCover } from './coverUploads';
import { getImageUrl, resolveImages } from './launchbox';

type ShelfKey = 'boxFrontUrl' | 'cartridgeUrl';

export function mediaFile(game: LaunchBoxGame, regions: string[]) {
    return regions.map(region => game.images[region]?.media).find(Boolean)
        ?? Object.values(game.images).find(item => item.media)?.media;
}

export function shelfSources(game: LaunchBoxGame, regions: string[], overrides: GameOverrides,
    language: string, key: ShelfKey, local?: string) {
    const file = key === 'boxFrontUrl' ? resolveImages(game, regions).front : mediaFile(game, regions);
    const localized = language === 'original' ? undefined : overrides.artworkByLanguage?.[language];
    const previewKey = COVER_KEYS[key];
    const own = localized?.[key]?.trim() || localized?.[previewKey]?.trim() ? localized : overrides;
    const preview = own?.[previewKey]?.trim();
    const source = preview || own?.[key]?.trim() || (file && getImageUrl(file));
    const sources = getCoverSources(overrides, language, key, 'preview', [local, file && getImageUrl(file)]);
    const proxy = source && !local && previewProxy(source);
    if (proxy) sources.unshift(proxy);
    // Explicit uploads are already on MiSTer. Full uploads still need a small copy.
    const ready = preview && isUploadedCover(preview) ? preview : undefined;
    const thumbnails = sources.filter(url => url === proxy || url === local ||
        (preview && url === coverImageUrl(preview) && !/_l\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(url)));
    return { sources, thumbnails, ready, source: ready ? undefined : source };
}

const publicHosts = new Set([
    'images.launchbox-app.com', 'gamesdb-images.launchbox-app.com', 'mister-remote-assets.s3.cloud.ru',
]);

export function previewProxy(source: string) {
    // Never forward signed URLs or arbitrary user hosts to the external resizer.
    let url: URL;
    try { url = new URL(source); } catch { return; }
    if (!publicHosts.has(url.hostname) || url.protocol !== 'https:' || url.port || url.search ||
        url.hash || url.username || url.password) return;
    if (url.hostname === 'images.launchbox-app.com') url.pathname = url.pathname.replace(/^\/+/, '/');
    return 'https://wsrv.nl/?url=' + encodeURIComponent(url.href) + '&w=440&h=440&fit=inside&we&output=webp&q=78';
}

async function download(url: string) {
    const response = await fetch(url, { cache: 'no-cache', credentials: 'omit', signal: AbortSignal.timeout(45000) });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('No image');
    return response.blob();
}

async function createPreview(source: string) {
    const proxy = previewProxy(source);
    if (proxy) {
        // The resizer also caches by original URL. Only version public, unsigned sources.
        const request = new URL(proxy);
        request.searchParams.set('url', request.searchParams.get('url') + '?visit=' + previewVisit.getState());
        const image = await download(request.href);
        if (image.type === 'image/webp') return image;
        return prepareCover(image, 'preview');
    }
    return prepareCover(await download(coverImageUrl(source)), 'preview');
}

const database = 'mister-shelf-previews';
const restoring = new Map<string, Promise<void>>();
// The URL belongs to the cached image, not to an individual card or route.
export const shelfImages = createStore<Record<string, string | null>>(() => ({}));

async function publishImage(source: string, image: Blob, visit?: number) {
    const url = URL.createObjectURL(image);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
    if (visit !== undefined && visit !== previewVisit.getState()) {
        URL.revokeObjectURL(url);
        return false;
    }
    const previous = shelfImages.getState()[source];
    shelfImages.setState({ [source]: url });
    if (previous) URL.revokeObjectURL(previous);
    return true;
}

// Concurrent shelf cards share one IndexedDB read per source.
export function restorePreview(source: string): Promise<void> {
    const pending = restoring.get(source);
    if (pending) return pending;
    if (shelfImages.getState()[source] !== undefined) return Promise.resolve();
    const task = (async () => {
        const image = await readPreview(database, source).catch(() => undefined);
        if (image?.size && await publishImage(source, image).catch(() => false)) return;
        shelfImages.setState({ [source]: null });
    })().finally(() => restoring.delete(source));
    restoring.set(source, task);
    return task;
}

const queue = new Map<string, boolean>();
const active = new Map<string, number>();
const retryAfter = new Map<string, number>();
const refreshed = new Set<string>();
export const previewVisit = createStore(() => Date.now());

export function beginPreviewVisit() {
    refreshed.clear();
    retryAfter.clear();
    previewVisit.setState(previous => Math.max(Date.now(), previous + 1));
}

function needsPreview(source: string) {
    return !refreshed.has(source);
}

function drain() {
    for (const [source, ready] of queue) {
        if (active.size >= 2) return;
        if (active.has(source)) continue;
        queue.delete(source);
        if (!needsPreview(source)) continue;
        const visit = previewVisit.getState();
        active.set(source, visit);
        void restorePreview(source).then(async () => {
            if (visit !== previewVisit.getState()) return;
            if (!isUploadedCover(source) || !shelfImages.getState()[source]) {
                const image = ready ? await download(coverImageUrl(source)) : await createPreview(source);
                if (!image.size || visit !== previewVisit.getState()) return;
                if (!await publishImage(source, image, visit)) return;
                await writePreview(database, 500, source, image).catch(() => {});
            }
            if (visit === previewVisit.getState()) refreshed.add(source);
        }).catch(() => {
            // Keep the original URL usable. Retry on a subsequent visit.
            if (visit === previewVisit.getState()) retryAfter.set(source, Date.now() + 60000);
        }).finally(() => {
            active.delete(source);
            drain();
        });
    }
}

export function queuePreview(source?: string, ready = false) {
    if (!source || (!isUploadedCover(source) && !/^https:\/\//i.test(source)) ||
        active.get(source) === previewVisit.getState() || !needsPreview(source) ||
        (retryAfter.get(source) ?? 0) > Date.now()) return;
    retryAfter.delete(source);
    queue.set(source, ready);
    drain();
}

export function queueGamePreviews(game: LaunchBoxGame, regions: string[], overrides: GameOverrides) {
    for (const language of ['original', ...Object.keys(overrides.artworkByLanguage ?? {})]) {
        for (const key of ['boxFrontUrl', 'cartridgeUrl'] as const) {
            queuePreview(shelfSources(game, regions, overrides, language, key).source);
        }
    }
}

import { createStore } from 'zustand/vanilla';
import type { GameOverrides, LaunchBoxGame } from '../types';
import { COVER_KEYS, getCoverSources } from '../lib/gameArtwork';
import { appStorage, canCacheArtwork } from '../lib/sharedStorage';
import { coverImageUrl, isUploadedCover, uploadCover, uploadWebp } from './coverUploads';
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
    return { sources, ready, source: ready ? undefined : source };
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
        if (image.type === 'image/webp') return uploadWebp(image);
        return uploadCover(image, 'preview');
    }
    return uploadCover(await download(coverImageUrl(source)), 'preview');
}

// Cache by input, separately from editable game data. A late response can never
// replace a newer URL, a manual preview, or a translation edited on another device.
function cacheKey(source: string) {
    return 'artwork_preview:' + source;
}

export function cachedPreview(source?: string) {
    if (!source || source.startsWith('data:')) return;
    const path = appStorage.getItem(cacheKey(source));
    return path && isUploadedCover(path) ? path : undefined;
}

const queue = new Set<string>();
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
    return !cachedPreview(source) || (!isUploadedCover(source) && !refreshed.has(source));
}

function drain() {
    for (const source of queue) {
        if (active.size >= 2) return;
        if (active.has(source)) continue;
        queue.delete(source);
        if (!canCacheArtwork() || !needsPreview(source)) continue;
        const previous = cachedPreview(source);
        const visit = previewVisit.getState();
        active.set(source, visit);
        void createPreview(source).then(path => {
            if (visit !== previewVisit.getState() || !canCacheArtwork() || cachedPreview(source) !== previous) return;
            refreshed.add(source);
            if (path !== previous) appStorage.setItem(cacheKey(source), path);
        }).catch(() => {
            // Keep the original URL usable. Retry on a subsequent visit.
            if (visit === previewVisit.getState()) retryAfter.set(source, Date.now() + 60000);
        }).finally(() => {
            active.delete(source);
            drain();
        });
    }
}

export function queuePreview(source?: string) {
    if (!source || (!isUploadedCover(source) && !/^https:\/\//i.test(source)) ||
        !canCacheArtwork() || active.get(source) === previewVisit.getState() || !needsPreview(source) ||
        (retryAfter.get(source) ?? 0) > Date.now()) return;
    retryAfter.delete(source);
    queue.add(source);
    drain();
}

export function queueGamePreviews(game: LaunchBoxGame, regions: string[], overrides: GameOverrides) {
    for (const language of ['original', ...Object.keys(overrides.artworkByLanguage ?? {})]) {
        for (const key of ['boxFrontUrl', 'cartridgeUrl'] as const) {
            queuePreview(shelfSources(game, regions, overrides, language, key).source);
        }
    }
}

import { appStorage, parseFavoriteIds, queueFavoriteChange } from './sharedStorage';
import { resolveGameArtwork } from './gameArtwork';
import type { ConsoleKey, GameOverrides, LaunchBoxGame, SaveSlot, SortMode } from '../types';
import { CONSOLE_KEYS, PLATFORMS } from '../constants';

const HOST_KEY = 'mister_host';
const ROM_MAPPINGS_KEY = 'rom_mappings';
const SAVE_SLOTS_PREFIX = 'save_slots';
const GAME_OVERRIDES_PREFIX = 'game_overrides';
const COLLECTION_PREFIX = 'collection';
const BEATEN_PREFIX = 'beaten';
const ACTIVE_CONSOLE_KEY = 'active_console';
const CUSTOM_GAMES_PREFIX = 'custom_games';
export function readEconomyDisabled(): boolean {
    return appStorage.getItem('store_free_games') === 'true';
}

export function writeEconomyDisabled(enabled: boolean): void {
    appStorage.setItem('store_free_games', String(enabled));
}

const STORE_SORT_KEY = 'store_sort';
const WALLET_BALANCE_KEY = 'wallet_balance';
const WALLET_LAST_TOPUP_KEY = 'wallet_last_topup';
const WALLET_REWARDED_KEY = 'wallet_beaten_rewarded';

export const EMPTY_SLOTS: (SaveSlot | null)[] = [null, null, null, null];

export function isHostedOnMister(): boolean {
    return !import.meta.env.DEV && window.location.port === '8183';
}

export function readHost(): string {
    if (isHostedOnMister()) return window.location.hostname;
    return localStorage.getItem(HOST_KEY) || import.meta.env.VITE_WIZZO_ADDRESS || window.location.hostname;
}

export function writeHost(host: string): void {
    localStorage.setItem(HOST_KEY, host);
}

// Famicom models share the game database. Keep their existing save and history keys intact.
function gameDatabase(consoleKey: ConsoleKey) {
    return consoleKey === 'av_famicom' ? 'famicom' : romStorageConsole(consoleKey);
}

export function getOriginalRomMapping(gameId: string, consoleKey: ConsoleKey): string | null {
    try {
        const raw = appStorage.getItem(ROM_MAPPINGS_KEY);
        if (!raw) return null;
        const mappings: Record<string, string> = JSON.parse(raw);
        const group = gameDatabase(consoleKey);
        return mappings[`${gameId}_${group}`] ?? (group === 'famicom' ? mappings[`${gameId}_av_famicom`] : null) ?? null;
    } catch {
        return null;
    }
}

export function setRomMapping(gameId: string, consoleKey: ConsoleKey, romPath: string): void {
    try {
        const raw = appStorage.getItem(ROM_MAPPINGS_KEY);
        const mappings: Record<string, string> = raw ? JSON.parse(raw) : {};
        mappings[`${gameId}_${gameDatabase(consoleKey)}`] = romPath;
        appStorage.setItem(ROM_MAPPINGS_KEY, JSON.stringify(mappings));
    } catch { /* localStorage full or unavailable */ }
}

export function getSaveSlotsValue(gameId: string | number): string | null {
    try {
        return appStorage.getItem(`${SAVE_SLOTS_PREFIX}_${gameId}`);
    } catch {
        return null;
    }
}

export function parseSaveSlots(raw: string | null): (SaveSlot | null)[] {
    try {
        if (!raw) return [...EMPTY_SLOTS];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [...EMPTY_SLOTS];
        return [parsed[0] ?? null, parsed[1] ?? null, parsed[2] ?? null, parsed[3] ?? null];
    } catch {
        return [...EMPTY_SLOTS];
    }
}

export function getSaveSlots(gameId: string | number): (SaveSlot | null)[] {
    return parseSaveSlots(getSaveSlotsValue(gameId));
}

export function isSaveSlotScreenshot(core: string, filename: string): boolean {
    const prefix = `${SAVE_SLOTS_PREFIX}_`;
    return appStorage.keys().some(key => key.startsWith(prefix) &&
        getSaveSlots(key.slice(prefix.length)).some(slot =>
            slot?.screenshotCore === core && slot.screenshotFilename === filename));
}

export function isGalleryScreenshot(core: string, filename: string): boolean {
    return appStorage.keys().some(key => {
        if (!key.startsWith('game_screenshots_')) return false;
        const gallery = JSON.parse(appStorage.getItem(key) ?? 'null');
        return Array.isArray(gallery?.images) && gallery.images.some(
            (image: { core?: string; filename?: string } | null) =>
                image?.core === core && image.filename === filename);
    });
}

export function putSaveSlot(gameId: string | number, slotIndex: number, slot: SaveSlot | null): (SaveSlot | null)[] {
    const slots = getSaveSlots(gameId);
    slots[slotIndex] = slot;
    try {
        appStorage.setItem(`${SAVE_SLOTS_PREFIX}_${gameId}`, JSON.stringify(slots));
    } catch { /* localStorage full */ }
    return slots;
}

export function deleteSaveSlot(gameId: string | number, slotIndex: number): (SaveSlot | null)[] {
    return putSaveSlot(gameId, slotIndex, null);
}

// ── Game overrides ──

export function getGameOverrides(gameId: string, consoleKey: ConsoleKey): GameOverrides {
    try {
        const raw = appStorage.getItem(`${GAME_OVERRIDES_PREFIX}_${gameId}_${collectionKey(consoleKey)}`);
        if (raw) return JSON.parse(raw);
    } catch { /* corrupted */ }
    return {};
}

export function setGameOverrides(gameId: string, consoleKey: ConsoleKey, overrides: GameOverrides): void {
    try {
        appStorage.setItem(`${GAME_OVERRIDES_PREFIX}_${gameId}_${collectionKey(consoleKey)}`, JSON.stringify(overrides));
    } catch { /* localStorage full */ }
}

export function deleteGameOverrides(gameId: string, consoleKey: ConsoleKey): void {
    try {
        appStorage.removeItem(`${GAME_OVERRIDES_PREFIX}_${gameId}_${collectionKey(consoleKey)}`);
    } catch { /* ignore */ }
}

// ── Collection ──

function collectionKey(consoleKey: ConsoleKey): ConsoleKey {
    return PLATFORMS[consoleKey].collectionGroup ?? consoleKey;
}

export function getCollectionIds(consoleKey: ConsoleKey): string[] {
    try {
        const raw = appStorage.getItem(`${COLLECTION_PREFIX}_${collectionKey(consoleKey)}`);
        return raw ? JSON.parse(raw) : [];
    } catch { return []; }
}

export function addCollectionId(consoleKey: ConsoleKey, gameId: string): string[] {
    const key = collectionKey(consoleKey);
    const ids = getCollectionIds(key);
    if (!ids.includes(gameId)) ids.push(gameId);
    try {
        appStorage.setItem(`${COLLECTION_PREFIX}_${key}`, JSON.stringify(ids));
    } catch { /* localStorage full */ }
    return ids;
}

export function removeCollectionId(consoleKey: ConsoleKey, gameId: string): string[] {
    const key = collectionKey(consoleKey);
    const ids = getCollectionIds(key).filter(id => id !== gameId);
    try {
        appStorage.setItem(`${COLLECTION_PREFIX}_${key}`, JSON.stringify(ids));
    } catch { /* localStorage full */ }
    return ids;
}

// ── Favorites ──

export function getFavoriteIds(consoleKey: ConsoleKey): string[] {
    try {
        return parseFavoriteIds(appStorage.getItem(`favorites_${collectionKey(consoleKey)}`));
    } catch { return []; }
}

export function setFavorite(consoleKey: ConsoleKey, gameId: string, favorite: boolean): string[] {
    const key = `favorites_${collectionKey(consoleKey)}`;
    if (queueFavoriteChange(key, gameId, favorite)) return getFavoriteIds(consoleKey);
    const ids = new Set(getFavoriteIds(consoleKey));
    if (favorite) ids.add(gameId);
    else ids.delete(gameId);
    const updated = [...ids];
    try {
        appStorage.setItem(key, JSON.stringify(updated));
    } catch { /* localStorage unavailable */ }
    return updated;
}

// ── Beaten games ──

export function getBeatenIds(consoleKey: ConsoleKey): string[] {
    try {
        const raw = appStorage.getItem(`${BEATEN_PREFIX}_${collectionKey(consoleKey)}`);
        return raw ? JSON.parse(raw) : [];
    } catch { return []; }
}

export function addBeatenId(consoleKey: ConsoleKey, gameId: string): string[] {
    const key = collectionKey(consoleKey);
    const ids = getBeatenIds(key);
    if (!ids.includes(gameId)) ids.push(gameId);
    try {
        appStorage.setItem(`${BEATEN_PREFIX}_${key}`, JSON.stringify(ids));
    } catch { /* localStorage full */ }
    return ids;
}

export function removeBeatenId(consoleKey: ConsoleKey, gameId: string): string[] {
    const key = collectionKey(consoleKey);
    const ids = getBeatenIds(key).filter(id => id !== gameId);
    try {
        appStorage.setItem(`${BEATEN_PREFIX}_${key}`, JSON.stringify(ids));
    } catch { /* localStorage full */ }
    return ids;
}

// ── Custom games ──

export function getCustomGames(consoleKey: ConsoleKey): LaunchBoxGame[] {
    try {
        const raw = appStorage.getItem(`${CUSTOM_GAMES_PREFIX}_${collectionKey(consoleKey)}`);
        return raw ? JSON.parse(raw) : [];
    } catch { return []; }
}

export function addCustomGame(consoleKey: ConsoleKey, game: LaunchBoxGame): void {
    const key = collectionKey(consoleKey);
    const games = getCustomGames(key as ConsoleKey);
    if (!games.some(g => g.id === game.id)) games.push(game);
    try {
        appStorage.setItem(`${CUSTOM_GAMES_PREFIX}_${key}`, JSON.stringify(games));
    } catch { /* localStorage full */ }
}

export function removeCustomGame(consoleKey: ConsoleKey, gameId: string): void {
    const key = collectionKey(consoleKey);
    const games = getCustomGames(key as ConsoleKey).filter(g => g.id !== gameId);
    try {
        appStorage.setItem(`${CUSTOM_GAMES_PREFIX}_${key}`, JSON.stringify(games));
    } catch { /* localStorage full */ }
}

// ── Active console ──

export function readActiveConsole(): ConsoleKey | null {
    const val = appStorage.getItem(ACTIVE_CONSOLE_KEY);
    return CONSOLE_KEYS.includes(val as ConsoleKey) ? val as ConsoleKey : null;
}

export function writeActiveConsole(key: ConsoleKey): void {
    if (CONSOLE_KEYS.includes(key)) appStorage.setItem(ACTIVE_CONSOLE_KEY, key);
}

// ── Collection and store sorting ──

const COLLECTION_SORT_KEY = 'collection_sort';

export function readCollectionSort(): SortMode | null {
    try {
        const mode = localStorage.getItem(COLLECTION_SORT_KEY);
        return mode === 'popular' || mode === 'year' || mode === 'title' ? mode : null;
    } catch { return null; }
}

export function writeCollectionSort(mode: SortMode | null): void {
    try {
        if (mode) localStorage.setItem(COLLECTION_SORT_KEY, mode);
        else localStorage.removeItem(COLLECTION_SORT_KEY);
    } catch { /* localStorage unavailable */ }
}

const VALID_SORT_MODES: Set<string> = new Set(['az', 'za', 'recent', 'most', 'popular', 'year', 'title']);

export function readStoreSort(): SortMode | null {
    try {
        const val = localStorage.getItem(STORE_SORT_KEY);
        return val && VALID_SORT_MODES.has(val) ? val as SortMode : null;
    } catch { return null; }
}

export function writeStoreSort(sort: SortMode): void {
    try { localStorage.setItem(STORE_SORT_KEY, sort); } catch { /* localStorage unavailable */ }
}

// ── Wallet ──

export function getWalletBalance(): number {
    try {
        const raw = appStorage.getItem(WALLET_BALANCE_KEY);
        return raw ? Number(raw) : 0;
    } catch { return 0; }
}

export function setWalletBalance(amount: number): void {
    try {
        appStorage.setItem(WALLET_BALANCE_KEY, String(amount));
    } catch { /* localStorage full */ }
}

export function getLastTopupDate(): string | null {
    return appStorage.getItem(WALLET_LAST_TOPUP_KEY);
}

export function setLastTopupDate(date: string): void {
    appStorage.setItem(WALLET_LAST_TOPUP_KEY, date);
}

export function getBeatenRewardedMap(): Record<string, true> {
    try {
        const raw = appStorage.getItem(WALLET_REWARDED_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
}

export function addBeatenRewardedId(gameId: string): Record<string, true> {
    const map = getBeatenRewardedMap();
    map[gameId] = true;
    try {
        appStorage.setItem(WALLET_REWARDED_KEY, JSON.stringify(map));
    } catch { /* localStorage full */ }
    return map;
}

export interface RomTranslation { language: string; path: string; title?: string }
interface RomVersions { selected: string | null; translations: RomTranslation[] }
export function getShelfLanguage(consoleKey: ConsoleKey) {
    const group = gameDatabase(consoleKey);
    return appStorage.getItem('shelf_language_' + group)
        ?? (group === 'famicom' ? appStorage.getItem('shelf_language_av_famicom') : null);
}

export function setShelfLanguage(consoleKey: ConsoleKey, language: string) {
    appStorage.setItem('shelf_language_' + gameDatabase(consoleKey), language);
}

// Keep legacy per-game choices intact until a shelf preference is set.
function storedVersions(gameId: string, group: ConsoleKey): RomVersions & { mergedAV?: boolean } {
    try {
        const data = JSON.parse(appStorage.getItem('game_rom_versions_' + gameId + '_' + group) || '{}');
        const translations: RomTranslation[] = Array.isArray(data.translations) ? data.translations.filter(
            (v: RomTranslation) => typeof v?.language === 'string' && typeof v.path === 'string' && v.path.trim()) : [];
        for (const translation of translations) {
            if (typeof translation.title !== 'string' || !translation.title.trim()) delete translation.title;
            else translation.title = translation.title.trim();
        }
        return { translations, selected: translations.some(v => v.path === data.selected) ? data.selected : null,
            mergedAV: data.mergedAV === true };
    } catch { return { selected: null, translations: [] }; }
}
function readRomVersions(gameId: string, consoleKey: ConsoleKey): RomVersions {
    const group = gameDatabase(consoleKey);
    const { translations, selected, mergedAV } = storedVersions(gameId, group);
    if (group !== 'famicom' || mergedAV) return { translations, selected };

    const av = storedVersions(gameId, 'av_famicom');
    for (const entry of av.translations) {
        const match = translations.find(item => item.path === entry.path);
        if (match) {
            if (!match.title && entry.title && match.language === entry.language) match.title = entry.title;
        } else if (!translations.some(item => item.language === entry.language)) {
            translations.push(entry);
        }
    }
    return { translations, selected: selected ?? (translations.some(item => item.path === av.selected) ? av.selected : null) };
}
function writeRomVersions(gameId: string, consoleKey: ConsoleKey, versions: RomVersions) {
    const group = gameDatabase(consoleKey);
    // Once edited, never re-import a deleted translation from the legacy AV record.
    const data = group === 'famicom' ? { ...versions, mergedAV: true } : versions;
    appStorage.setItem('game_rom_versions_' + gameId + '_' + group, JSON.stringify(data));
}
export function getRomVersions(gameId: string, consoleKey: ConsoleKey): RomVersions {
    const versions = readRomVersions(gameId, consoleKey);
    const language = getShelfLanguage(consoleKey);
    if (!language) return versions;
    const match = language === 'original' ? undefined : versions.translations.find(v => v.language === language);
    return { ...versions, selected: match?.path ?? null };
}

export function getShelfLanguages(ids: string[], consoleKey: ConsoleKey) {
    const counts = new Map<string, number>();
    let hasLegacySelection = false;
    for (const id of ids) {
        const { translations, selected } = readRomVersions(id, consoleKey);
        if (selected) hasLegacySelection = true;
        for (const language of new Set(translations.map(v => v.language))) {
            counts.set(language, (counts.get(language) ?? 0) + 1);
        }
    }
    return { counts, hasLegacySelection };
}

export function setTranslationTitle(gameId: string, consoleKey: ConsoleKey, path: string, title: string, originalTitle: string) {
    const versions = readRomVersions(gameId, consoleKey);
    const translation = versions.translations.find(v => v.path === path);
    if (!translation) return;
    const value = title.trim();
    const nextTitle = value && value !== originalTitle.trim() ? value : undefined;
    if (translation.title === nextTitle) return;
    translation.title = nextTitle;
    writeRomVersions(gameId, consoleKey, versions);
}
export function addRomTranslation(gameId: string, consoleKey: ConsoleKey, language: string, path: string) {
    const versions = readRomVersions(gameId, consoleKey);
    if (!language.trim() || !path.trim()) throw new Error('Choose a language and a ROM.');
    if (path === getOriginalRomMapping(gameId, consoleKey) || versions.translations.some(v => v.path === path)) {
        throw new Error('This ROM is already linked. Choose a different file.');
    }
    const filename = (value: string) => value.replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]+$/, '').toLowerCase();
    const existing = [getOriginalRomMapping(gameId, consoleKey), ...versions.translations.map(v => v.path)];
    if (existing.some(value => value && filename(value) === filename(path))) {
        throw new Error('Use a distinct filename for each translation so MiSTer keeps saves separate.');
    }
    if (versions.translations.some(v => v.language === language.trim())) throw new Error('This language is already linked.');
    writeRomVersions(gameId, consoleKey, { ...versions, translations: [...versions.translations, { language: language.trim(), path }] });
}
export function removeRomTranslation(gameId: string, consoleKey: ConsoleKey, path: string) {
    const versions = readRomVersions(gameId, consoleKey);
    const translations = versions.translations.filter(version => version.path !== path);
    if (translations.length === versions.translations.length) return;
    writeRomVersions(gameId, consoleKey, {
        translations,
        selected: versions.selected === path ? null : versions.selected,
    });
}

export function getRomMapping(gameId: string, consoleKey: ConsoleKey): string | null {
    return getRomVersions(gameId, consoleKey).selected ?? getOriginalRomMapping(gameId, consoleKey);
}
export function romStorageConsole(consoleKey: ConsoleKey): ConsoleKey {
    return PLATFORMS[consoleKey].romGroup ?? consoleKey;
}

export function getTranslationGameSaveKey(gameId: string, consoleKey: ConsoleKey, path: string): string {
    return gameId + '_translation_' + romStorageConsole(consoleKey) + '_' + encodeURIComponent(path);
}

export function getOriginalGameSaveKey(gameId: string, consoleKey: ConsoleKey): string {
    const path = getOriginalRomMapping(gameId, consoleKey);
    return gameId + '_original_' + romStorageConsole(consoleKey) + '_' + encodeURIComponent(path ?? '');
}

export function getGameSaveKey(gameId: string, consoleKey: ConsoleKey): string {
    const path = getRomVersions(gameId, consoleKey).selected;
    return path ? getTranslationGameSaveKey(gameId, consoleKey, path) : getOriginalGameSaveKey(gameId, consoleKey);
}

export function getSelectedTranslation(gameId: string, consoleKey: ConsoleKey) {
    const versions = getRomVersions(gameId, consoleKey);
    return versions.translations.find(version => version.path === versions.selected);
}

export function getGameArtworkLanguage(gameId: string, consoleKey: ConsoleKey): string {
    return getSelectedTranslation(gameId, consoleKey)?.language ?? 'original';
}

export function getDisplayGameOverrides(gameId: string, consoleKey: ConsoleKey): GameOverrides {
    const overrides = getGameOverrides(gameId, consoleKey);
    const translation = getSelectedTranslation(gameId, consoleKey);
    return {
        ...overrides,
        ...resolveGameArtwork(overrides, translation?.language ?? 'original'),
        ...(translation?.title && { title: translation.title }),
    };
}

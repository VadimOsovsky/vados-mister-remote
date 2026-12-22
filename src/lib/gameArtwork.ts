import type { GameArtwork, GameOverrides } from '../types';
import { coverImageUrl, isUploadedCover } from '../services/coverUploads';

export const COVER_KEYS = {
    boxFrontUrl: 'boxFrontPreviewUrl',
    boxBackUrl: 'boxBackPreviewUrl',
    boxSpineUrl: 'boxSpinePreviewUrl',
    boxTopUrl: 'boxTopPreviewUrl',
    cartridgeUrl: 'cartridgePreviewUrl',
} as const;

export type CoverKey = keyof typeof COVER_KEYS;

/** Replacing an original also retires its old local thumbnail. Keep a newly chosen preview. */
export function refreshShelfPreviews(draft: GameOverrides, previous: GameOverrides) {
    function refresh(next: GameArtwork, old?: GameArtwork) {
        if (!old) return;
        for (const key of ['boxFrontUrl', 'cartridgeUrl', 'boxSpineUrl', 'boxTopUrl'] as const) {
            const preview = COVER_KEYS[key];
            const path = next[preview];
            if (next[key] && next[key] !== old[key] && path && path === old[preview] && isUploadedCover(path)) {
                delete next[preview];
            }
        }
    }
    refresh(draft, previous);
    for (const [language, artwork] of Object.entries(draft.artworkByLanguage ?? {})) {
        refresh(artwork, previous.artworkByLanguage?.[language]);
    }
}

export const ARTWORK_KEYS = [
    'boxFrontUrl', 'boxFrontPreviewUrl', 'boxBackUrl', 'boxBackPreviewUrl',
    'boxSpineUrl', 'boxSpinePreviewUrl', 'boxTopUrl', 'boxTopPreviewUrl',
    'cartridgeUrl', 'cartridgePreviewUrl', 'manualPhotoUrl', 'manualUrl',
] as const;

export function getCoverSources(overrides: GameOverrides, language: string, cover: CoverKey,
    version: 'preview' | 'full', defaults: (string | undefined)[] = []): string[] {
    const preview = COVER_KEYS[cover];
    const localized = language === 'original' ? undefined : overrides.artworkByLanguage?.[language];
    function sourcesFor(artwork?: GameArtwork) {
        const full = artwork?.[cover]?.trim();
        const small = artwork?.[preview]?.trim();
        if (version === 'preview') return [small, full];
        if (full && !isSmallBucketImage(full)) return [full];
        const candidate = full || small;
        if (!candidate || !isSmallBucketImage(candidate) || /[?#]/.test(candidate)) return [];
        return [candidate.replace(/_s\./i, '_l.')];
    }
    const sources = [...sourcesFor(localized), ...sourcesFor(overrides), ...defaults];
    return [...new Set(sources.flatMap(value => {
        const url = value?.trim();
        if (!url || (cover === 'boxBackUrl' && isRetiredBackPreview(url))) return [];
        if (version === 'full' && isSmallBucketImage(url)) return [];
        return [coverImageUrl(url)];
    }))];
}

function isSmallBucketImage(url: string) {
    return /^https:\/\/(?:mister-remote-assets\.s3\.cloud\.ru|s3\.cloud\.ru\/mister-remote-assets)\/[^?#]*_s\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(url);
}

function isRetiredBackPreview(url: string) {
    return /^https:\/\/(?:mister-remote-assets\.s3\.cloud\.ru|s3\.cloud\.ru\/mister-remote-assets)\/[^?#]*_box_back(?:_[a-z]{2})?_s\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(url);
}

/** Missing translated materials always fall back to the original, field by field. */
export function resolveGameArtwork(overrides: GameOverrides, language = 'original'): GameArtwork {
    const localized = language === 'original' ? undefined : overrides.artworkByLanguage?.[language];
    return Object.fromEntries(ARTWORK_KEYS.flatMap(key => {
        const value = localized?.[key]?.trim() || overrides[key];
        const optional = key.endsWith('PreviewUrl') || key === 'boxSpineUrl' || key === 'boxTopUrl';
        return value === undefined && optional ? [] : [[key, value]];
    }));
}

export function resolveGameManualUrl(overrides: GameOverrides, language = 'original'): string | undefined {
    const original = overrides.manualUrl?.trim();
    const web = overrides.webManualUrl?.trim();
    if (language === 'original') return original || web || undefined;

    const translated = overrides.artworkByLanguage?.[language]?.manualUrl?.trim();
    return translated || web || original || undefined;
}

/** Keep only explicit edits, without losing other language sets when editing one. */
export function cleanGameOverrides(draft: GameOverrides, defaults: GameOverrides = {}): GameOverrides {
    const cleaned: GameOverrides = {};
    for (const key of ['title', 'romName', 'webManualUrl', ...ARTWORK_KEYS] as const) {
        const value = draft[key]?.trim();
        if (value && value !== defaults[key]) cleaned[key] = value;
    }
    const localized: Record<string, GameArtwork> = {};
    for (const [language, artwork] of Object.entries(draft.artworkByLanguage ?? {})) {
        const set: GameArtwork = {};
        for (const key of ARTWORK_KEYS) {
            const value = artwork[key]?.trim();
            if (value) set[key] = value;
        }
        if (Object.keys(set).length) localized[language] = set;
    }
    if (Object.keys(localized).length) cleaned.artworkByLanguage = localized;
    return cleaned;
}

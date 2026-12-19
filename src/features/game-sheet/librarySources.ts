import { coverImageUrl } from '../../services/coverUploads';
import type { GameOverrides } from '../../types';

export function manualSources(overrides: GameOverrides, language: string, preview?: string) {
    const translated = language === 'original' ? undefined : overrides.artworkByLanguage?.[language]?.manualPhotoUrl;
    const urls = [translated, overrides.manualPhotoUrl, preview]
        .flatMap(url => url?.trim() ? [coverImageUrl(url.trim())] : []);
    return [...new Set(urls)];
}

export function librarySources(previews: string[], originals: string[], failed: string[]) {
    const src = previews.find(url => !failed.includes(url));
    if (!src) return { src, fullSources: [] };
    const fullSources = originals.filter(url => !failed.includes(url));
    if (!fullSources.includes(src)) fullSources.push(src);
    return { src, fullSources };
}

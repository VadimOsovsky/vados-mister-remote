import { coverImageUrl } from '../../services/coverUploads';
import type { GameOverrides } from '../../types';

export function manualSources(overrides: GameOverrides, language: string, preview?: string) {
    const translated = language === 'original' ? undefined : overrides.artworkByLanguage?.[language]?.manualPhotoUrl;
    const urls = [translated, overrides.manualPhotoUrl, preview]
        .flatMap(url => url?.trim() ? [coverImageUrl(url.trim())] : []);
    return [...new Set(urls)];
}

export function librarySources(originals: string[], failed: string[]) {
    const fullSources = originals.filter(url => !failed.includes(url));
    return { src: fullSources[0], fullSources };
}

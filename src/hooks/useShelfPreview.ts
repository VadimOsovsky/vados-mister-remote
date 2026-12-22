import { useStore } from 'zustand';
import { useEffect, useSyncExternalStore } from 'react';
import { canCacheArtwork, subscribeToSync, subscribeToValues } from '../lib/sharedStorage';
import { cachedPreview, previewVisit, queuePreview, type shelfSources } from '../services/shelfPreviews';
import { collectionCoverUrl, coverImageUrl } from '../services/coverUploads';

export function useShelfPreview({ sources, source, ready }: ReturnType<typeof shelfSources>, demo: boolean) {
    const visit = useStore(previewVisit);
    const enabled = useSyncExternalStore(subscribeToSync, canCacheArtwork);
    const cached = useSyncExternalStore(subscribeToValues, () => cachedPreview(source));
    useEffect(() => {
        if (enabled && !demo) queuePreview(source);
    }, [enabled, demo, source, visit]);

    const path = ready || cached;
    const preview = path && collectionCoverUrl(coverImageUrl(path));
    const urls = sources.map(collectionCoverUrl);
    if (cached && preview && !urls.includes(preview)) urls.unshift(preview);
    return { urls, preview };
}

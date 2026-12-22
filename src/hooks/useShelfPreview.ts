import { useStore } from 'zustand';
import { useEffect } from 'react';
import { previewVisit, queuePreview, restorePreview, shelfImages, type shelfSources } from '../services/shelfPreviews';
import { collectionCoverUrl, coverImageUrl, isUploadedCover } from '../services/coverUploads';

export function useShelfPreview({ sources, thumbnails, source, ready }: ReturnType<typeof shelfSources>, demo: boolean,
    thumbnailsOnly = false) {
    const visit = useStore(previewVisit);
    const candidate = ready ?? source;
    const key = !demo && candidate && (isUploadedCover(candidate) || /^https:\/\//i.test(candidate)) ? candidate : undefined;
    const image = useStore(shelfImages, state => key ? state[key] : undefined);
    useEffect(() => {
        if (!key) return;
        void restorePreview(key);
        queuePreview(key, !!ready);
    }, [key, ready, visit]);

    if (key && image === undefined) return { urls: [], preview: undefined };
    const preview = image || (ready && collectionCoverUrl(coverImageUrl(ready)));
    const urls = (thumbnailsOnly ? thumbnails : sources).map(collectionCoverUrl);
    if (preview && !urls.includes(preview)) urls.unshift(preview);
    return { urls, preview };
}

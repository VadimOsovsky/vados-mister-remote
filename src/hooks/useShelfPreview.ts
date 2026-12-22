import { useStore } from 'zustand';
import { useEffect, useState } from 'react';
import { previewVisit, queuePreview, restorePreview, shelfImages, type shelfSources } from '../services/shelfPreviews';
import { collectionCoverUrl, coverImageUrl, isUploadedCover } from '../services/coverUploads';

export function useShelfPreview({ sources, source, ready }: ReturnType<typeof shelfSources>, demo: boolean) {
    const visit = useStore(previewVisit);
    const candidate = ready ?? source;
    const key = !demo && candidate && (isUploadedCover(candidate) || /^https:\/\//i.test(candidate)) ? candidate : undefined;
    const image = useStore(shelfImages, state => key ? state[key] : undefined);
    const [local, setLocal] = useState<{ image: Blob; url: string }>();
    useEffect(() => {
        if (!key) return;
        void restorePreview(key);
        queuePreview(key, !!ready);
    }, [key, ready, visit]);

    useEffect(() => {
        if (!image) return;
        const url = URL.createObjectURL(image);
        const img = new Image();
        img.src = url;
        let active = true;
        void img.decode().then(() => {
            if (active) setLocal({ image, url });
        }).catch(() => {
            if (active) setLocal({ image, url: '' });
        });
        return () => {
            active = false;
            URL.revokeObjectURL(url);
        };
    }, [image]);

    if (key && (image === undefined || (image && local?.image !== image))) {
        return { urls: [], preview: undefined };
    }
    const preview = local && local.image === image ? local.url : ready && collectionCoverUrl(coverImageUrl(ready));
    const urls = sources.map(collectionCoverUrl);
    if (preview && !urls.includes(preview)) urls.unshift(preview);
    return { urls, preview };
}

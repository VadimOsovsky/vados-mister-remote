const route = '/api/playroom/artwork';
const uploadPath = /^\/api\/playroom\/artwork\/[a-f0-9]{64}\.webp$/;
const apiOrigin = import.meta.env?.VITE_PLAYROOM_API_ORIGIN?.trim().replace(/\/+$/, '') ?? '';

export function isUploadedCover(value: string) {
    return uploadPath.test(value);
}

export function coverImageUrl(value: string) {
    return isUploadedCover(value) ? apiOrigin + value : value;
}

export function collectionCoverUrl(src: string) {
    if (isUploadedCover(src) || isRemoteUploadedCover(src)) return `${src}?collection-cover=1`;
    // The worker sees the fragment, but the CDN receives the exact signed URL.
    if (!/^https?:\/\//i.test(src) || src.includes('#')) return src;
    return `${src}#collection-cover`;
}

function isRemoteUploadedCover(src: string) {
    return Boolean(apiOrigin && src.startsWith(apiOrigin) && isUploadedCover(src.slice(apiOrigin.length)));
}

export function coverImageCrossOrigin(src: string) {
    return src.startsWith('https://wsrv.nl/') || isRemoteUploadedCover(src.replace(/\?collection-cover=1$/, ''))
        ? 'anonymous' as const : undefined;
}

export async function prepareCover(file: Blob, version: 'preview' | 'full') {
    let image: Blob;
    try {
        const bitmap = await createImageBitmap(file);
        try {
            const maxSide = version === 'preview' ? 440 : 3200;
            const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext('2d');
            if (!context) throw new Error();
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const quality = version === 'preview' ? 0.78 : 0.92;
            const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
            if (blob?.type !== 'image/webp') throw new Error();
            image = blob;
        } finally {
            bitmap.close();
        }
    } catch {
        throw new Error('Could not open this image. Try a JPEG, PNG, or WebP file.');
    }

    return image;
}

export async function uploadCover(file: Blob, version: 'preview' | 'full') {
    return uploadWebp(await prepareCover(file, version));
}

async function uploadWebp(image: Blob) {
    try {
        const response = await fetch(apiOrigin + route, {
            method: 'POST', body: image, signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error();
        const { path } = await response.json();
        if (typeof path !== 'string' || !isUploadedCover(path)) throw new Error();
        return path;
    } catch {
        throw new Error('Could not upload the image to MiSTer. Check the connection and try again.');
    }
}

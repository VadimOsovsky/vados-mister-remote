import { useState } from 'react';
import './LazyImage.css';

export function LazyImage({ src, fallbackSrc, fallbackSrcs = [], placeholder, alt, className, style, priority = false, preloaded = false, crossOrigin, onRatio }: {
    placeholder?: React.ReactNode;
    onRatio?: (ratio: number) => void;
    src?: string;
    fallbackSrc?: string;
    fallbackSrcs?: string[];
    alt: string;
    className?: string;
    style?: React.CSSProperties;
    priority?: boolean;
    preloaded?: boolean;
    crossOrigin?: React.ImgHTMLAttributes<HTMLImageElement>['crossOrigin'] | ((src: string) => React.ImgHTMLAttributes<HTMLImageElement>['crossOrigin']);
}) {
    const [loadedSource, setLoadedSource] = useState<string>();
    const [failedSources, setFailedSources] = useState<string[]>([]);
    const imageSrc = [src, fallbackSrc, ...fallbackSrcs].find(source => source && !failedSources.includes(source));

    if (!imageSrc) {
        return placeholder ?? <span className="card-art-placeholder" aria-hidden="true">🎮</span>;
    }

    const ready = preloaded && imageSrc === src;
    return (
        <img
            key={imageSrc}
            crossOrigin={typeof crossOrigin === 'function' ? crossOrigin(imageSrc) : imageSrc === src ? crossOrigin : undefined}
            src={imageSrc}
            alt={alt}
            className={`lazy-image ${className || ''}`}
            data-loaded={ready || loadedSource === imageSrc}
            style={style}
            loading={ready || priority || onRatio ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            decoding={ready ? 'sync' : 'async'}
            onLoad={({ currentTarget }) => {
                setLoadedSource(imageSrc);
                if (currentTarget.naturalHeight) onRatio?.(currentTarget.naturalWidth / currentTarget.naturalHeight);
            }}
            onError={() => setFailedSources(sources => [...sources, imageSrc])}
        />
    );
}

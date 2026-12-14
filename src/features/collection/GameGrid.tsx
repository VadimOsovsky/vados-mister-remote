import { TrophyIcon } from '../../lib/icons';
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ConsoleKey, LaunchBoxGame } from '../../types';
import { useCollectionState } from '../../state/collectionState';
import { useIsGamePlaying } from '../../state/misterState';
import { FavoriteBookmark } from './FavoriteBookmark';
import { LazyImage } from '../../kit/LazyImage';
import { getImageUrl, resolveImages, resolveTitle } from '../../services/launchbox';
import { PLATFORMS } from '../../constants';
import { getSelectedTranslation, getGameOverrides, getSaveSlots, getGameSaveKey } from '../../lib/storage';
import { getCoverSources } from '../../lib/gameArtwork';
import { collectionCoverUrl, coverImageCrossOrigin, coverImageUrl, isUploadedCover } from '../../services/coverUploads';
import { getPreviewCover } from './previewCovers';
import './GameGrid.css';

const PAGE_SIZE = 50;
const shelfBreakpoints = ['(max-width: 520px)', '(max-width: 900px)', '(max-width: 1100px)'];
const tabletQuery = '(any-pointer: coarse) and (min-width: 700px) and (max-width: 1400px) and (min-height: 600px)';

function subscribeShelfWidth(callback: () => void) {
    const queries = [...shelfBreakpoints, tabletQuery].map(query => window.matchMedia(query));
    queries.forEach(query => query.addEventListener('change', callback));
    return () => queries.forEach(query => query.removeEventListener('change', callback));
}

function getShelfColumns() {
    const index = shelfBreakpoints.findIndex(query => window.matchMedia(query).matches);
    return index === -1 ? 6 : index + 2;
}

function getCollectionColumns() {
    const columns = getShelfColumns();
    return window.matchMedia(tabletQuery).matches ? Math.round(columns / 1.6) : columns;
}

function getStoreColumns() {
    return Math.min(getShelfColumns(), 4);
}

export function GameCard({ game, regions, activeConsole, onSelect, preview, recent, showMedia }: {
    showMedia?: boolean;
    game: LaunchBoxGame;
    regions: string[];
    activeConsole: ConsoleKey;
    onSelect: (game: LaunchBoxGame) => void;
    recent?: { selected: boolean; time: ReactNode; mockSaves?: number };
    preview?: boolean;
}) {
    const beatenIds = useCollectionState(state => state.beatenIds);
    const favoriteIds = useCollectionState(state => state.favoriteIds);
    const playing = useIsGamePlaying(game.id, activeConsole);
    const overrides = getGameOverrides(game.id, activeConsole);
    const images = resolveImages(game, regions);
    const translation = getSelectedTranslation(game.id, activeConsole);
    const displayTitle = translation?.title || overrides.title || resolveTitle(game, PLATFORMS[activeConsole].nameRegions);
    const localCover = preview ? getPreviewCover(activeConsole, game.id) : undefined;
    const language = translation?.language ?? 'original';
    const covers = getCoverSources(overrides, language, 'boxFrontUrl', 'preview', [
        localCover, images.front ? getImageUrl(images.front, 300) : undefined,
        images.front ? getImageUrl(images.front) : undefined,
    ]).map(collectionCoverUrl);
    const media = getCoverSources(overrides, language, 'cartridgeUrl', 'preview').map(collectionCoverUrl);
    if (showMedia) {
        const file = regions.map(region => game.images[region]?.media).find(Boolean)
            ?? Object.values(game.images).find(item => item.media)?.media;
        if (file) media.push(collectionCoverUrl(getImageUrl(file, 300)), collectionCoverUrl(getImageUrl(file)));
    }
    const displayMedia = showMedia && media.length > 0;
    const [frontSrc, ...fallbacks] = displayMedia ? [...media, ...covers] : covers;
    // Warm only explicit MiSTer previews, never a full-size or external fallback.
    const previewKey = displayMedia ? 'boxFrontPreviewUrl' : 'cartridgePreviewUrl';
    const otherPreview = (translation && overrides.artworkByLanguage?.[language]?.[previewKey]) || overrides[previewKey];
    const alternate = otherPreview && isUploadedCover(otherPreview) ? collectionCoverUrl(coverImageUrl(otherPreview)) : undefined;
    const coverScale = displayMedia ? undefined : PLATFORMS[activeConsole].coverScale;
    const slots = getSaveSlots(getGameSaveKey(game.id, activeConsole));
    const playerCount = game.maxPlayers.trim();
    const isBeaten = beatenIds.includes(game.id) || (preview && game.id === '112');
    return (
        <button type="button" aria-label={`${recent ? `Open ${displayTitle}` : displayTitle}${translation ? ' \u00b7 ' + translation.language : ''}${isBeaten ? ' · Completed' : ''}${playing ? ' · Now playing' : ''}`} aria-pressed={recent?.selected}
            className={`game-card${isBeaten ? ' beaten' : ''}`}
            onClick={() => onSelect(game)}
        >
            <span className="card-frame">
                <span className="card-art-wrap">
                    <LazyImage src={frontSrc} fallbackSrcs={fallbacks} crossOrigin={coverImageCrossOrigin} alt="" className={displayMedia ? 'card-art card-media' : 'card-art'}
                        priority={frontSrc?.endsWith('?collection-cover=1')}
                        style={coverScale === undefined ? undefined : { scale: coverScale }} />
                    {alternate && alternate === (displayMedia ? covers[0] : media[0]) && alternate !== frontSrc && (
                        <img hidden alt="" crossOrigin={coverImageCrossOrigin(alternate)} fetchPriority="low" src={alternate} />
                    )}
                    {favoriteIds.includes(game.id) && <FavoriteBookmark />}
                    {isBeaten && <span className="card-beaten" aria-hidden="true">
                        {TrophyIcon}
                    </span>}
                </span>
                <span className="card-status">
                    <span className="save-dots" role="img" aria-label={(recent?.mockSaves ?? slots.filter(Boolean).length) + ' of 4 save slots used'}>
                        {slots.map((slot, index) => <i key={index} className={slot?.beaten ? 'complete' : slot || index < (recent?.mockSaves ?? 0) ? 'used' : ''} />)}
                    </span>
                    <span className="card-player-status">
                        {playing && <span className="now-playing-dot" aria-hidden="true" />}
                        {/^[1-9]\d*$/.test(playerCount) && <span className="player-badge">{playerCount}P</span>}
                    </span>
                </span>
            </span>
            <span className="card-badge">
                <span className="card-title">{displayTitle}</span>
                <span className="card-year">{translation && <b>{translation.language} &middot; </b>}{recent ? recent.time : [game.year, game.publisher].filter(Boolean).join(' · ')}</span>
            </span>
        </button>
    );
}

export function GameGrid({ games, regions, activeConsole, onSelect, scrollRef, renderStoreCard, preview, restore, showMedia }: {
    showMedia?: boolean;
    games: LaunchBoxGame[];
    regions: string[];
    activeConsole: ConsoleKey;
    onSelect: (game: LaunchBoxGame) => void;
    scrollRef?: RefObject<HTMLDivElement | null>;
    renderStoreCard?: (game: LaunchBoxGame) => ReactNode;
    preview?: boolean;
    restore?: { gameIndex: number; rowOffset: number };
}) {
    const [visibleCount, setVisibleCount] = useState(() =>
        restore ? Math.ceil((restore.gameIndex + 1) / PAGE_SIZE) * PAGE_SIZE + PAGE_SIZE : PAGE_SIZE,
    );
    const previousGames = useRef(games);
    const restored = useRef(false);
    const gridRef = useRef<HTMLDivElement>(null);

    // Reset pagination when games list changes (console switch / search)
    useEffect(() => {
        if (previousGames.current === games) return;
        previousGames.current = games;
        setVisibleCount(PAGE_SIZE);
    }, [games]);

    const visibleGames = useMemo(
        () => games.slice(0, visibleCount),
        [games, visibleCount],
    );
    const columns = useSyncExternalStore(subscribeShelfWidth, renderStoreCard ? getStoreColumns : getCollectionColumns);
    const rowCount = Math.ceil(visibleGames.length / columns);

    const [measuredMargin, setScrollMargin] = useState<number>();
    const scrollMargin = measuredMargin ?? 0;
    useLayoutEffect(() => {
        const grid = gridRef.current;
        const scroller = scrollRef?.current;
        if (!grid || !scroller) return;
        const measure = () => setScrollMargin(
            grid.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop + scroller.scrollTop,
        );
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(scroller);
        // The store grid is nested inside <main>; its intro is a sibling of
        // that ancestor, so measuring only the grid's siblings misses it.
        for (let element: Element | null = grid; element && element !== scroller; element = element.parentElement) {
            for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
                observer.observe(sibling);
            }
        }
        return () => observer.disconnect();
    }, [games, scrollRef]);

    const virtualizer = useVirtualizer({
        count: rowCount,
        getScrollElement: () => scrollRef?.current ?? null,
        estimateSize: () => 200,
        overscan: 3,
        scrollMargin,
        scrollPaddingStart: restore?.rowOffset ?? 0,
    });

    useLayoutEffect(() => {
        if (!restore || restored.current || measuredMargin === undefined || !rowCount) return;
        restored.current = true;
        virtualizer.scrollToIndex(Math.floor(restore.gameIndex / columns), { align: 'start' });
    }, [restore, measuredMargin, rowCount, virtualizer, columns]);

    // Load more when scrolling near the end
    const virtualItems = virtualizer.getVirtualItems();
    const lastItemIndex = virtualItems[virtualItems.length - 1]?.index;

    useEffect(() => {
        if (lastItemIndex == null) return;
        if (lastItemIndex >= rowCount - 3 && visibleCount < games.length) {
            setVisibleCount(prev => Math.min(prev + PAGE_SIZE, games.length));
        }
    }, [lastItemIndex, rowCount, visibleCount, games.length]);

    return (
        <div
            ref={gridRef}
            className={renderStoreCard ? "game-grid shop-grid" : "game-grid shelf-grid"}
            style={{ height: virtualizer.getTotalSize() }}
        >
            {virtualItems.map(virtualRow => {
                const startIndex = virtualRow.index * columns;
                return (
                    <div
                        key={virtualRow.key}
                        ref={virtualizer.measureElement}
                        data-index={virtualRow.index}
                        className="game-grid-row"
                        style={{
                            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                            transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                        }}
                    >
                        {Array.from({ length: columns }, (_, col) => {
                            const game = visibleGames[startIndex + col];
                            if (!game) return null;
                            if (renderStoreCard) return renderStoreCard(game);
                            return (
                                <GameCard
                                    showMedia={showMedia}
                                    key={game.id}
                                    game={game}
                                    regions={regions}
                                    activeConsole={activeConsole}
                                    onSelect={onSelect}
                                    preview={preview}
                                />
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );
}

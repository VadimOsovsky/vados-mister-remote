import { useShelfPreview } from '../../hooks/useShelfPreview';
import { shelfSources } from '../../services/shelfPreviews';
import { getCoverSources } from '../../lib/gameArtwork';
import { TrophyIcon } from '../../lib/icons';
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ConsoleKey, LaunchBoxGame } from '../../types';
import { useCollectionState } from '../../state/collectionState';
import { useIsGamePlaying } from '../../state/misterState';
import { FavoriteBookmark } from './FavoriteBookmark';
import { LazyImage } from '../../kit/LazyImage';
import { getImageUrl, resolveImages, resolveTitle } from '../../services/launchbox';
import { shelfBoxSize, spineFile } from './shelfView';
import './SpineShelf.css';
import { PLATFORMS } from '../../constants';
import { getSelectedTranslation, getGameOverrides, getSaveSlots, getGameSaveKey } from '../../lib/storage';
import { coverImageCrossOrigin } from '../../services/coverUploads';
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

function getSpineColumns() {
    return Math.min(14, getShelfColumns() * 3 + 1);
}

function useBoxArt(game: LaunchBoxGame, regions: string[], activeConsole: ConsoleKey, preview?: boolean) {
    const overrides = getGameOverrides(game.id, activeConsole);
    const translation = getSelectedTranslation(game.id, activeConsole);
    const displayTitle = translation?.title || overrides.title || resolveTitle(game, PLATFORMS[activeConsole].nameRegions);
    const localCover = preview ? getPreviewCover(activeConsole, game.id) : undefined;
    const language = translation?.language ?? 'original';
    const front = useShelfPreview(shelfSources(game, regions, overrides, language, 'boxFrontUrl', localCover), !!preview);
    return { overrides, translation, displayTitle, language, front };
}

type ScanRatios = { front?: number; spine?: number; top?: number };

function SpineRow({ games, columns, activeConsole, selectedId, setExpanded, ...props }: {
    games: LaunchBoxGame[];
    columns: number;
    activeConsole: ConsoleKey;
    selectedId?: string;
    setExpanded: (id: string) => void;
    regions: string[];
    preview?: boolean;
    onSelect: (game: LaunchBoxGame, card: HTMLButtonElement) => void;
}) {
    const [scans, setScans] = useState<Record<string, ScanRatios>>({});
    const sizes = games.map(({ id }) => shelfBoxSize(activeConsole, scans[id]?.front, scans[id]?.spine, scans[id]?.top));
    const fallback = shelfBoxSize(activeConsole);
    // Reserve room for the widest open box so selecting a game never rescales the row.
    const extent = Math.max(fallback.width, fallback.height);
    const closed = sizes.reduce((sum, size) => sum + size.depth, (columns - games.length) * fallback.depth);
    const extra = Math.max(...sizes.map(size => size.width * 1.1 - size.depth));
    const scale = extent / (closed + extra);
    return <div className="spine-row" style={{ fontSize: `min(${extent * 1.8}px, calc((min(100cqw - 24px, 940px)) * ${scale}))` }}>
        {games.map((game, i) => {
            const { width, height, depth } = sizes[i];
            const selected = selectedId === game.id;
            return <SpineBox {...props} key={game.id} game={game} activeConsole={activeConsole}
                style={{ '--width': width / extent + 'em', '--height': height / extent + 'em', '--depth': depth / extent + 'em' } as CSSProperties}
                scans={scans[game.id]} standOnEnd={sizes[i].standOnEnd}
                measure={ratio => setScans(prev => ({ ...prev, [game.id]: { ...prev[game.id], ...ratio } }))}
                selected={selected} toggle={() => setExpanded(selected ? '' : game.id)} />;
        })}
    </div>;
}

function SpineBox({ game, regions, activeConsole, preview, selected, toggle, onSelect, style, scans, standOnEnd, measure }: {
    standOnEnd: boolean;
    style: CSSProperties;
    scans?: ScanRatios;
    measure: (ratio: ScanRatios) => void;
    game: LaunchBoxGame;
    regions: string[];
    activeConsole: ConsoleKey;
    preview?: boolean;
    selected: boolean;
    toggle: () => void;
    onSelect: (game: LaunchBoxGame, card: HTMLButtonElement) => void;
}) {
    const [interacted, setInteracted] = useState(selected);
    const { displayTitle, front, overrides, language } = useBoxArt(game, regions, activeConsole, preview);
    const [src, ...fallbacks] = front.urls;
    const sideFile = spineFile(game, regions);
    const topFile = spineFile(game, regions, 'top');
    const [side, ...sideFallbacks] = getCoverSources(overrides, language, 'boxSpineUrl', 'preview', [sideFile && getImageUrl(sideFile)]);
    const [top, ...topFallbacks] = getCoverSources(overrides, language, 'boxTopUrl', 'preview', [topFile && getImageUrl(topFile)]);
    const logo = standOnEnd && (resolveImages(game, regions).clearLogo
        || Object.values(game.images).find(images => images.clearLogo)?.clearLogo);
    const logoUrl = logo && (logo.startsWith('r2_') ? 'https://gamesdb-images.launchbox.gg/' + logo : getImageUrl(logo));
    return <>
        <button type="button" className="spine-slot" data-on-end={standOnEnd} data-interacted={interacted}
            style={style} aria-label={displayTitle} aria-pressed={selected}
            onClick={() => { setInteracted(true); toggle(); }}>
            <span className="spine-box" aria-hidden="true">
                {standOnEnd && <span className="spine-top">
                    <LazyImage src={top} fallbackSrcs={topFallbacks} crossOrigin={coverImageCrossOrigin} alt=""
                        className={(scans?.top ?? 0) > 1 ? 'horizontal' : ''} onRatio={top => measure({ top })}
                        placeholder={<>
                            {(side || src) && <img className="spine-tint" src={side || src} alt="" />}
                            <span>{displayTitle}</span>
                            {logoUrl && <LazyImage className="spine-logo" src={logoUrl} alt="" />}
                        </>} />
                </span>}
                <span className="spine-side">
                    <LazyImage src={side} fallbackSrcs={sideFallbacks} crossOrigin={coverImageCrossOrigin} alt=""
                        className={(scans?.spine ?? 0) > 1 ? 'horizontal' : ''} onRatio={spine => measure({ spine })}
                        placeholder={<span>{displayTitle}</span>} />
                </span>
                <span className="spine-front">
                    <span>{displayTitle}</span>
                    <LazyImage src={src} fallbackSrcs={fallbacks} crossOrigin={coverImageCrossOrigin} alt=""
                        onRatio={front => measure({ front })} />
                </span>
            </span>
        </button>
        {selected && <button type="button" className="spine-caption" aria-label={`Open ${displayTitle}`}
            onClick={event => onSelect(game, event.currentTarget)}>
            <strong>{displayTitle} ›</strong>
            <small>{[game.publisher, game.year].filter(Boolean).join(' · ')}</small>
        </button>}
    </>;
}

export function GameCard({ game, regions, activeConsole, onSelect, preview, recent, showMedia }: {
    showMedia?: boolean;
    game: LaunchBoxGame;
    regions: string[];
    activeConsole: ConsoleKey;
    onSelect: (game: LaunchBoxGame, card?: HTMLButtonElement) => void;
    recent?: { selected: boolean; time: ReactNode; mockSaves?: number };
    preview?: boolean;
}) {
    const beatenIds = useCollectionState(state => state.beatenIds);
    const favoriteIds = useCollectionState(state => state.favoriteIds);
    const playing = useIsGamePlaying(game.id, activeConsole);
    const { overrides, translation, displayTitle, language, front } = useBoxArt(game, regions, activeConsole, preview);
    const media = useShelfPreview(shelfSources(game, regions, overrides, language, 'cartridgeUrl'), !!preview);
    const displayMedia = showMedia && media.urls.length > 0;
    const [frontSrc, ...fallbacks] = displayMedia ? [...media.urls, ...front.urls] : front.urls;
    const alternate = displayMedia ? front.preview : media.preview;
    const coverScale = displayMedia ? undefined : PLATFORMS[activeConsole].coverScale;
    const slots = getSaveSlots(getGameSaveKey(game.id, activeConsole));
    const playerCount = game.maxPlayers.trim();
    const isBeaten = beatenIds.includes(game.id) || (preview && game.id === '112');
    return (
        <button type="button" aria-label={`${recent ? `Open ${displayTitle}` : displayTitle}${translation ? ' \u00b7 ' + translation.language : ''}${isBeaten ? ' · Completed' : ''}${playing ? ' · Now playing' : ''}`} aria-pressed={recent?.selected}
            className={`game-card${isBeaten ? ' beaten' : ''}`}
            onClick={event => onSelect(game, event.currentTarget)}
        >
            <span className="card-frame">
                <span className="card-art-wrap">
                    <LazyImage src={frontSrc} fallbackSrcs={fallbacks} crossOrigin={coverImageCrossOrigin} alt="" className={displayMedia ? 'card-art card-media' : 'card-art'}
                        preloaded={frontSrc?.startsWith('blob:')} priority={frontSrc?.endsWith('?collection-cover=1')}
                        style={coverScale === undefined ? undefined : { scale: coverScale }} />
                    {alternate && alternate !== frontSrc && (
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

export function GameGrid({ games, regions, activeConsole, onSelect, scrollRef, renderStoreCard, preview, restore, showMedia, showSpines }: {
    showSpines?: boolean;
    showMedia?: boolean;
    games: LaunchBoxGame[];
    regions: string[];
    activeConsole: ConsoleKey;
    onSelect: (game: LaunchBoxGame, card?: HTMLButtonElement) => void;
    scrollRef?: RefObject<HTMLDivElement | null>;
    renderStoreCard?: (game: LaunchBoxGame) => ReactNode;
    preview?: boolean;
    restore?: { gameIndex: number; rowOffset: number; position?: { width: number; scrollTop: number } };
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
        const previous = previousGames.current;
        previousGames.current = games;
        if (games.length === previous.length && games.every((game, i) => game.id === previous[i].id)) return;
        setVisibleCount(PAGE_SIZE);
    }, [games]);

    const visibleGames = useMemo(
        () => games.slice(0, visibleCount),
        [games, visibleCount],
    );
    const columns = useSyncExternalStore(subscribeShelfWidth, renderStoreCard ? getStoreColumns : showSpines ? getSpineColumns : getCollectionColumns);
    const [expanded, setExpanded] = useState<string>();
    const selectedId = expanded ?? (restore && games[restore.gameIndex]?.id);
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

    const totalSize = virtualizer.getTotalSize();
    useLayoutEffect(() => {
        if (!restore || restored.current || measuredMargin === undefined || !rowCount) return;
        const scroller = scrollRef?.current;
        if (scroller && restore.position?.width === scroller.clientWidth) {
            // Wait for the first measured rows before clamping to the bottom of the list.
            if (!virtualizer.getVirtualItems().length) return;
            scroller.scrollTop = restore.position.scrollTop;
            if (Math.abs(scroller.scrollTop - restore.position.scrollTop) < 1) {
                restored.current = true;
                return;
            }
        }
        restored.current = true;
        virtualizer.scrollToIndex(Math.floor(restore.gameIndex / columns), { align: 'start' });
    }, [restore, measuredMargin, rowCount, virtualizer, columns, scrollRef, totalSize]);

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
            className={renderStoreCard ? "game-grid shop-grid" : showSpines ? "game-grid spine-grid" : "game-grid shelf-grid"}
            style={{ height: totalSize }}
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
                            gridTemplateColumns: showSpines ? undefined : `repeat(${columns}, minmax(0, 1fr))`,
                            transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                        }}
                    >
                        {showSpines ? <SpineRow games={visibleGames.slice(startIndex, startIndex + columns)}
                            columns={columns} regions={regions} activeConsole={activeConsole} preview={preview}
                            selectedId={selectedId} setExpanded={setExpanded} onSelect={onSelect} />
                            : Array.from({ length: columns }, (_, col) => {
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

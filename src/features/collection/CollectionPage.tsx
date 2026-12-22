import { useLayoutEffect, useRef, useState } from 'react';
import { useCollectionState, usePlatform } from '../../state/collectionState';
import { useMisterWritable } from '../../state/misterState';
import { useCollection } from '../../hooks/useCollection';
import { useLocation, useNavigate } from 'react-router';
import { DiskIcon, PlusIcon } from '../../lib/icons';
import { PlayroomConsoleHeader } from '../../kit/PlayroomConsoleHeader';
import { GameSortButtons } from './GameSortButtons';
import { SORT_FNS } from '../../services/sorting';
import { readCollectionSort, writeCollectionSort } from '../../lib/storage';
import { SearchBar } from './SearchBar';
import { ShelfLanguage } from './ShelfLanguage';
import { FavoriteStar } from './FavoriteBookmark';
import { GameGrid } from './GameGrid';
import { RecentlyPlayed } from './RecentlyPlayed';
import { AddGameSheet } from './AddGameSheet';
import { CollectionEmptyArt } from './CollectionEmptyArt';
import { nextShelfView, readShelfView, writeShelfView } from './shelfView';
import type { ConsoleKey, LaunchBoxGame, SortMode } from '../../types';
import './CollectionPage.css';

type CollectionVisit = {
    consoleKey: ConsoleKey;
    search: string;
    sort: SortMode | null;
    filter: 'all' | 'favorites' | 'completed';
    scrollTop: number;
    width: number;
    row?: { gameId: string; gameIndex: number; rowOffset: number };
};

function readVisit(key: string, consoleKey: ConsoleKey): CollectionVisit | undefined {
    try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
        if (saved?.consoleKey === consoleKey && ['all', 'favorites', 'completed'].includes(saved.filter)
            && typeof saved.search === 'string' && Number.isFinite(saved.scrollTop)) return saved;
    } catch { /* Session storage may be unavailable. */ }
}

export function CollectionPage({ onSelectGame }: { onSelectGame: (game: LaunchBoxGame) => void }) {
    const navigate = useNavigate();
    const activeConsole = useCollectionState(state => state.activeConsole);
    const location = useLocation();
    const storageKey = 'collection.visit.' + location.key + location.search;
    const [visit, setVisit] = useState(() => readVisit(storageKey, activeConsole));
    const [sort, setSort] = useState(readCollectionSort);
    const [filter, setFilter] = useState<CollectionVisit['filter']>(visit?.filter ?? 'all');
    const setActiveConsole = useCollectionState(state => state.setActiveConsole);
    const platform = usePlatform();
    const beatenIds = useCollectionState(state => state.beatenIds);
    const favoriteIds = useCollectionState(state => state.favoriteIds);
    const { language, games, recentGames, mockRecent, loading, loadError, preview, search, setSearch, filteredGames } = useCollection(activeConsole, visit?.search);
    const writable = useMisterWritable() || preview;
    const completedGames = filteredGames.filter(game => beatenIds.includes(game.id));
    const favoriteGames = filteredGames.filter(game => favoriteIds.includes(game.id));
    const [, setHistoryVersion] = useState(0);
    const matchingGames = { all: filteredGames, favorites: favoriteGames, completed: completedGames }[filter];
    const displayedGames = sort ? matchingGames.toSorted(SORT_FNS[sort]) : matchingGames;
    const isFiltered = Boolean(search) || filter !== 'all';
    const scrollRef = useRef<HTMLDivElement>(null);
    const [addSheetOpen, setAddSheetOpen] = useState(false);
    const [view, setView] = useState(readShelfView);
    const showMedia = view === 'media';
    const nextView = nextShelfView(view);
    const viewAction = nextView === 'boxes' ? 'Show boxes' : nextView === 'spines' ? 'Show box spines'
        : `Show ${platform.mediaLabel.toLowerCase()}s`;

    function openGame(game: LaunchBoxGame, card?: HTMLButtonElement) {
        const scroller = scrollRef.current;
        if (scroller) {
            const saved: CollectionVisit = {
                consoleKey: activeConsole, filter, sort, search, scrollTop: scroller.scrollTop, width: scroller.clientWidth,
            };
            const row = card?.closest('.game-grid-row');
            if (row) {
                saved.row = {
                    gameId: game.id,
                    gameIndex: displayedGames.indexOf(game),
                    rowOffset: row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop,
                };
            }
            try { sessionStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* Optional navigation state. */ }
        }
        onSelectGame(game);
    }

    const anchor = visit?.consoleKey === activeConsole && visit.sort === sort && visit.filter === filter && visit.search === search
        ? visit.row : undefined;
    const index = anchor ? displayedGames.findIndex(game => game.id === anchor.gameId) : -1;
    const restore = anchor && displayedGames.length ? {
        gameIndex: index >= 0 ? index : Math.min(anchor.gameIndex, displayedGames.length - 1),
        rowOffset: anchor.rowOffset,
        position: index === anchor.gameIndex ? visit : undefined,
    } : undefined;

    // Recently played cards sit above the virtualized rows.
    useLayoutEffect(() => {
        if (visit && !visit.row && !loading && visit.consoleKey === activeConsole && scrollRef.current) {
            scrollRef.current.scrollTop = visit.scrollTop;
        }
    }, [visit, loading, activeConsole]);

    function changeSort(mode: SortMode | null) {
        setVisit(undefined);
        setSort(mode);
        writeCollectionSort(mode);
    }

    function toggleView() {
        setVisit(undefined);
        setView(nextView);
        writeShelfView(nextView);
    }

    function switchConsole(key: ConsoleKey) {
        setVisit(undefined);
        scrollRef.current?.scrollTo(0, 0);
        setActiveConsole(key);
        setSearch('');
        setFilter('all');
    }

    return (
        <div className="page-layout collection-page">
            <PlayroomConsoleHeader onSwitch={switchConsole} />

            <div className="page-scroll" ref={scrollRef}>
                {!loading && recentGames.length > 0 && (
                    <RecentlyPlayed key={activeConsole} games={recentGames} consoleKey={activeConsole} showMedia={showMedia}
                        preview={preview} mock={mockRecent} onSelect={openGame} onHistoryChange={() => setHistoryVersion(version => version + 1)} />
                )}
                <div className="shelf-tools">
                    <div className="shelf-heading">
                        <h1>Your shelf</h1>
                        <div className="shelf-actions">
                            <button type="button" className="shelf-view playroom-press" onClick={toggleView}
                                aria-label={viewAction} title={viewAction}>
                                {nextView === 'spines' ? <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3 3h4v18H3zM10 3h4v18h-4zM17 3h4v18h-4z" />
                                </svg> : nextView === 'boxes' ? <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M4 5 8 2h12v17l-4 3H4zM4 5h12l4-3M16 5v17M7 9h6" />
                                </svg> : platform.mediaLabel === 'Disc' ? <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="12" r="2.5" /><path d="m6 11 1-3 3-2m4 12 3-2 1-3" />
                                </svg> : platform.mediaLabel === 'Disk' ? DiskIcon : <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3 4h18v13h-2v3H5v-3H3zM7 4v9h10V4M8 17h8" />
                                </svg>}
                            </button>
                            <ShelfLanguage key={activeConsole} games={games} consoleKey={activeConsole} preference={language} writable={writable} />
                        </div>
                    </div>
                    <div className="shelf-search-row">
                        <SearchBar value={search} onChange={setSearch} />
                        <button className="add-game-btn playroom-press playroom-field-action" aria-label="Add a game" disabled={!writable} onClick={() => setAddSheetOpen(true)}>
                            {PlusIcon}
                        </button>
                    </div>
                    <div className="shelf-filters" role="group" aria-label="Filter collection">
                        <button className="playroom-press" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                            All games <span>{filteredGames.length}</span>
                        </button>
                        <button className="playroom-press" aria-pressed={filter === 'favorites'} onClick={() => setFilter('favorites')}>
                            <FavoriteStar /> Favorites <span>{favoriteGames.length}</span>
                        </button>
                        <button className="playroom-press" aria-pressed={filter === 'completed'} onClick={() => setFilter('completed')}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
                            Completed <span>{completedGames.length}</span>
                        </button>
                    </div>
                    <div className="shelf-filters shelf-sorts" role="group" aria-label="Sort collection">
                        <button type="button" className="playroom-press" aria-pressed={sort === null} onClick={() => changeSort(null)}>
                            Default
                        </button>
                        <GameSortButtons sort={sort} onChange={changeSort} />
                    </div>
                </div>

                <div className="loading-bar-wrap">
                    {loading && <div className="loading-bar" role="status" aria-label="Loading collection" />}
                </div>

                {!loading && loadError && <p className="shelf-empty" role="alert">Could not load your collection.</p>}
                {!loading && !loadError && !displayedGames.length && (
                    isFiltered ? (
                        <p className="shelf-no-results" role="status">No games found. Try another search or filter.</p>
                    ) : (
                        <section className="shelf-empty">
                            <CollectionEmptyArt />
                            <h2>Your shelf is waiting</h2>
                            <p>Find your first game for {platform.name}.</p>
                            <button className="playroom-primary playroom-press" onClick={() => navigate(preview ? '/store?preview=1' : '/store')}>Find your first game</button>
                        </section>
                    )
                )}
                <GameGrid games={displayedGames} regions={platform.imageRegions} activeConsole={activeConsole} showMedia={showMedia}
                    showSpines={view === 'spines'} key={view === 'spines' ? `spines:${activeConsole}` : 'cards'}
                    onSelect={openGame} restore={restore} scrollRef={scrollRef} preview={preview} />
            </div>

            {writable && <AddGameSheet open={addSheetOpen} onOpenChange={setAddSheetOpen} />}
        </div>
    );
}

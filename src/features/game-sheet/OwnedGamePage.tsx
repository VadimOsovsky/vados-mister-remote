import { useShelfPreview } from '../../hooks/useShelfPreview';
import { mediaFile, shelfSources } from '../../services/shelfPreviews';
import { Link } from 'react-router';
import { appStorage, getSyncStatus, isSharedStorageReady, subscribeToValues, syncSharedStorage } from '../../lib/sharedStorage';
import { FavoriteStar } from '../collection/FavoriteBookmark';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import * as Dialog from '@radix-ui/react-dialog';
import { GameFormDrawer } from './GameFormDrawer';
import { PhotoViewer } from '../../kit/PhotoViewer';
import { GameBackdrop } from '../../kit/GameBackdrop';

import { gameResalePrice, useCollectionState } from '../../state/collectionState';
import { PLATFORMS } from '../../constants';
import { formatPrice } from '../../lib/pricing';
import { useMisterState, useIsGamePlaying, useMisterWritable } from '../../state/misterState';
import { useRomPicker } from '../../hooks/useRomPicker';
import { useSaveSlots } from '../../hooks/useSaveSlots';
import type { LaunchBoxGame } from '../../types';
import { KEYBOARD_KEYS, type WizzoGameSearchResult } from '../../services/wizzoApi';
import { captureScreenshot } from '../../services/misterScreenshots';
import { BackArrowIcon, FlipDiskIcon, FileIcon, PencilIcon, PlayIcon, ResetIcon, TrophyIcon } from '../../lib/icons';
import { getImageUrl, resolveImages, resolveScreenshots, resolveTitle } from '../../services/launchbox';
import { getShelfLanguage, getSelectedTranslation, getGameOverrides, deleteGameOverrides, getRomMapping, isSaveSlotScreenshot, removeCustomGame, setRomMapping } from '../../lib/storage';
import { readCheatSelection } from '../../services/gameCheats';
import { isRomPlaying } from '../../services/nowPlaying';
import { getCoverSources, resolveGameManualUrl } from '../../lib/gameArtwork';
import { librarySources, manualSources } from './librarySources';
import { coverImageCrossOrigin } from '../../services/coverUploads';
import { EditGameForm } from './EditGameForm';
import { StoreRomDialog } from '../store/StoreRomDialog';
import { GameLanguages } from './GameLanguages';
import { OwnedGameAbout, OwnedGameSaves } from './OwnedGamePanels';
import { OwnedGameCheats } from './OwnedGameCheats';
import { OwnedGameScreenshots, type GameScreenshotGallery } from './OwnedGameScreenshots';
import { slotLabel } from './slotLabel';
import { getPreviewCover, getPreviewScreenshot } from '../collection/previewCovers';
import { PlayroomHeader } from '../../kit/PlayroomHeader';
import { LazyImage } from '../../kit/LazyImage';
import { libraryDimensions } from './libraryDimensions';
import { readShelfMediaMode } from '../collection/shelfView';
import { PreviewBox } from './PreviewBox';
import './OwnedGamePage.css';

const tabs = [
    { key: 'main', label: 'About' },
    { key: 'library', label: 'Library' },
    { key: 'controls', label: 'Save / Load' },
    { key: 'cheats', label: 'Cheats' },
    { key: 'screenshots', label: 'My screenshots' },
] as const;

type GameTab = typeof tabs[number]['key'];
const GAME_TAB_KEY = 'owned_game_tab';
const stopIcon = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" />
</svg>;

function isGameTab(value: string | null): value is GameTab {
    return tabs.some(tab => tab.key === value);
}

function readGameTab(): GameTab {
    try {
        const value = appStorage.getItem(GAME_TAB_KEY);
        if (isGameTab(value)) return value;
    } catch { /* localStorage unavailable */ }
    return 'main';
}

function readScreenshotGallery(value: string | null): GameScreenshotGallery {
    try {
        const gallery = JSON.parse(value ?? 'null') as GameScreenshotGallery | null;
        if (Array.isArray(gallery?.images)) return gallery;
    } catch {
        // A missing or unreadable gallery starts empty.
    }
    return { images: [] };
}

export function OwnedGamePage(props: { selectedGame: LaunchBoxGame; onClose: () => void }) {
    const [revision, setRevision] = useState(0);
    const activeConsole = useCollectionState(state => state.activeConsole);
    const language = useSyncExternalStore(subscribeToValues, () => getShelfLanguage(activeConsole));
    return <OwnedGameContent key={activeConsole + props.selectedGame.id + '_' + language + '_' + revision} {...props}
        onVersionChange={() => setRevision(value => value + 1)} />;
}
function OwnedGameContent({ selectedGame, onClose, onVersionChange }: {
    onVersionChange: () => void;
    selectedGame: LaunchBoxGame;
    onClose: () => void;
}) {
    const params = new URLSearchParams(window.location.search);
    const preview = import.meta.env.DEV && params.get('preview') === '1';
    const currentConsole = useCollectionState(state => state.activeConsole);
    const famicomPreview = preview && params.get('library') === 'famicom' && PLATFORMS[currentConsole].lbPlatform === 'nes';
    const activeConsole = famicomPreview ? 'famicom' : currentConsole;
    const platform = PLATFORMS[activeConsole];
    const [activeTab, setActiveTab] = useState<GameTab>(() => famicomPreview ? 'library' : readGameTab());
    const [viewerSlides, setViewerSlides] = useState<{ src: string; fallbackSrcs: string[]; alt: string }[]>([]);
    const [boxOpen, setBoxOpen] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [flippingDisk, setFlippingDisk] = useState(false);
    const [flipError, setFlipError] = useState<string>();
    const [gameAction, setGameAction] = useState<'exit' | 'restart' | 'start' | number | null>(null);
    const actionTrigger = useRef<HTMLButtonElement | null>(null);
    const starting = gameAction === 'start';
    const restarting = gameAction === 'restart';
    const slotToLoad = typeof gameAction === 'number' ? gameAction : null;
    const [actionPending, setActionPending] = useState(false);
    const [actionError, setActionError] = useState<string>();
    const hasSelectedCheats = useSyncExternalStore(subscribeToValues, () => {
        const rom = getRomMapping(selectedGame.id, activeConsole);
        return Boolean(rom && readCheatSelection(activeConsole, rom).length);
    });
    const api = useMisterState(state => state.api);
    const connected = useMisterWritable();
    const beatenIds = useCollectionState(state => state.beatenIds);
    const favoriteIds = useCollectionState(state => state.favoriteIds);
    const toggleFavorite = useCollectionState(state => state.toggleFavorite);
    const removeFromCollection = useCollectionState(state => state.removeFromCollection);
    const sellGame = useCollectionState(state => state.sellGame);
    const economyDisabled = useCollectionState(state => state.economyDisabled);
    const inCollection = useCollectionState(state => state.collectionIds.includes(selectedGame.id));
    const [saleOpen, setSaleOpen] = useState(false);
    const [saleError, setSaleError] = useState(false);
    const saleAmount = gameResalePrice(selectedGame);
    const canSell = inCollection && !economyDisabled && !selectedGame.id.startsWith('custom_');
    const unmarkAsBeaten = useCollectionState(state => state.unmarkAsBeaten);
    const playing = useIsGamePlaying(selectedGame.id, activeConsole);
    const hasFlipDisk = platform.controls?.some(control => control.id === 'flip_disk');
    const romPicker = useRomPicker(api, platform, selectedGame, activeConsole);
    const { romPickerOpen, romSearchError, clearRomSearchError } = romPicker;
    useEffect(() => {
        if (romPickerOpen || !romSearchError) return;
        const timer = window.setTimeout(clearRomSearchError, 3000);
        return () => window.clearTimeout(timer);
    }, [romPickerOpen, romSearchError, clearRomSearchError]);
    const saves = useSaveSlots(api, selectedGame, activeConsole);
    const screenshotKey = `game_screenshots_${activeConsole}:${selectedGame.id}:${api.host}`;
    const galleryValue = useSyncExternalStore(subscribeToValues, () => appStorage.getItem(screenshotKey));
    const screenshotGallery = readScreenshotGallery(galleryValue);
    const backdrop = screenshotGallery.images.find(image => image.path === screenshotGallery.backdropPath);
    const [capturing, setCapturing] = useState(false);
    const [deletingScreenshot, setDeletingScreenshot] = useState<string>();
    const [screenshotError, setScreenshotError] = useState<string>();
    const pendingLoadSlot = useRef<number | null>(null);
    const [editField, setEditField] = useState<'rom' | undefined>();

    const regions = platform.imageRegions;
    const images = resolveImages(selectedGame, regions);
    const overrides = getGameOverrides(selectedGame.id, activeConsole);
    const translation = getSelectedTranslation(selectedGame.id, activeConsole);
    const gameArtworkLanguage = translation?.language ?? 'original';
    const manualUrl = resolveGameManualUrl(overrides, gameArtworkLanguage);
    const [failedImages, setFailedImages] = useState<string[]>([]);
    const manualPhotos = manualSources(overrides, gameArtworkLanguage,
        famicomPreview && selectedGame.id === '112' && gameArtworkLanguage === 'original'
            ? 'https://www.nintendo.co.jp/clv/manuals/ja/img/soft19_2x.jpg' : undefined
    );
    const favorite = favoriteIds.includes(selectedGame.id);
    const localFront = preview ? getPreviewCover(activeConsole, selectedGame.id) : undefined;
    const frontShelf = useShelfPreview(shelfSources(selectedGame, regions, overrides, gameArtworkLanguage, 'boxFrontUrl', localFront), preview);
    const mediaShelf = useShelfPreview(shelfSources(selectedGame, regions, overrides, gameArtworkLanguage, 'cartridgeUrl'), preview);
    function coverSources(cover: 'boxFrontUrl' | 'cartridgeUrl', version: 'preview' | 'full') {
        if (cover === 'boxFrontUrl' && version === 'preview') return frontShelf.urls;
        if (cover === 'cartridgeUrl') {
            if (version === 'preview') return mediaShelf.urls;
            const file = mediaFile(selectedGame, regions);
            return getCoverSources(overrides, gameArtworkLanguage, cover, version, [file && getImageUrl(file)]);
        }
        return getCoverSources(overrides, gameArtworkLanguage, cover, version, [
            localFront,
            images.front && getImageUrl(images.front),
            images.front && getImageUrl(images.front, 300),
        ]);
    }
    const [front, ...frontFallbacks] = coverSources('boxFrontUrl', 'full');
    const [frontPreview, ...frontPreviewFallbacks] = coverSources('boxFrontUrl', 'preview');
    const displayMedia = readShelfMediaMode() && mediaShelf.urls.length > 0;
    const [heroPreview, ...heroFallbacks] = displayMedia
        ? [...mediaShelf.urls, ...frontShelf.urls] : [frontPreview, ...frontPreviewFallbacks];
    const [heroFull, ...heroFullFallbacks] = displayMedia
        ? [...new Set([...coverSources('cartridgeUrl', 'full'), ...mediaShelf.urls, front, ...frontFallbacks].filter(Boolean))]
        : [front, ...frontFallbacks];
    const boxFront = preview && activeConsole === 'nes_ntsc' && selectedGame.id === '112'
        ? getPreviewCover(activeConsole, selectedGame.id) : undefined;
    const previewBack = boxFront ? `${import.meta.env.BASE_URL}playroom/preview/mario3-back.jpg` : undefined;
    const backSources = getCoverSources(overrides, gameArtworkLanguage, 'boxBackUrl', 'full', [
        previewBack,
        images.back && getImageUrl(images.back),
    ]);

    function openViewer([src, ...fallbackSrcs]: string[], alt: string, isBox = false) {
        if (!src) return;
        const slides = [{ src, fallbackSrcs, alt }];
        const [back, ...backFallbacks] = backSources;
        if (isBox && back) slides.push({ src: back, fallbackSrcs: backFallbacks, alt: 'Back cover' });
        setViewerSlides(slides);
    }

    const previewScreenshot = preview && getPreviewScreenshot(selectedGame.id);
    const screenshots = previewScreenshot ? [previewScreenshot] : resolveScreenshots(selectedGame).map(path => getImageUrl(path));
    const originalTitle = overrides.title || resolveTitle(selectedGame, platform.nameRegions);
    const displayTitle = translation?.title || originalTitle;
    const [manualScan, setManualScan] = useState<{ src: string; ratio: number }>();
    const library = [
        { title: 'Box', caption: 'The face of your collection', cover: 'boxFrontUrl', kind: 'front' },
        { title: platform.mediaLabel, caption: 'The original adventure, in hand', cover: 'cartridgeUrl', kind: 'cartridge' },
        { title: 'Manual', caption: 'Keep every little detail', kind: 'manual' },
    ] as const;
    const libraryImages = library.map(item => ({
        ...item,
        ...librarySources(
            'cover' in item ? coverSources(item.cover, 'preview') : manualPhotos,
            'cover' in item ? coverSources(item.cover, 'full') : manualPhotos,
            failedImages,
        ),
    }));
    const manualPhoto = libraryImages.find(item => item.kind === 'manual')?.src;
    const librarySizes = libraryDimensions(activeConsole, selectedGame.id,
        manualScan && manualScan.src === manualPhoto ? manualScan.ratio : undefined);
    const used = saves.saveSlots.filter(Boolean).length;
    const completedIndex = saves.saveSlots.findIndex(slot => slot?.beaten);
    const completed = completedIndex >= 0 || beatenIds.includes(selectedGame.id) || (preview && selectedGame.id === '112');
    const latestIndex = saves.saveSlots.reduce<number | null>((latest, slot, index) =>
        slot && (latest === null || Date.parse(slot.savedAt) > Date.parse(saves.saveSlots[latest]!.savedAt)) ? index : latest, null);
    const selectedIndex = activeTab === 'controls' && saves.saveSlots[saves.selectedSlot]
        ? saves.selectedSlot : null;
    const loadIndex = selectedIndex ?? latestIndex;
    const actionsBusy = !connected || saves.savingSlot || saves.loadingSlot || flippingDisk || capturing;
    const showExit = playing && selectedIndex === null;

    async function takeGameScreenshot() {
        if (actionsBusy || actionPending || !playing) return;
        setCapturing(true);
        setScreenshotError(undefined);
        try {
            const current = await api.getPlaying(AbortSignal.timeout(5000));
            const rom = getRomMapping(selectedGame.id, activeConsole);
            if (!current || useMisterState.getState().api !== api || !isRomPlaying(current, rom, activeConsole)) {
                throw new Error('This game is no longer running on the connected MiSTer.');
            }
            const image = await captureScreenshot(api, current);
            if (!isSharedStorageReady() || useMisterState.getState().api !== api) {
                throw new Error('The screenshot was taken, but the connection changed before it could be added to the gallery.');
            }
            const gallery = readScreenshotGallery(appStorage.getItem(screenshotKey));
            appStorage.setItem(screenshotKey, JSON.stringify({
                ...gallery,
                images: [image, ...gallery.images.filter(saved => saved.path !== image.path)],
            }));
        } catch (error) {
            setScreenshotError(error instanceof Error ? error.message : 'Could not take a screenshot.');
        } finally {
            setCapturing(false);
        }
    }

    function selectScreenshotBackdrop(path?: string) {
        setScreenshotError(undefined);
        try {
            if (!isSharedStorageReady()) throw new Error('Storage unavailable');
            const gallery = readScreenshotGallery(appStorage.getItem(screenshotKey));
            appStorage.setItem(screenshotKey, JSON.stringify({ ...gallery, backdropPath: path }));
        } catch {
            setScreenshotError('Could not save the backdrop selection.');
        }
    }

    async function deleteGameScreenshot(path: string) {
        if (!connected || capturing || deletingScreenshot || saves.savingSlot) return;
        setDeletingScreenshot(path);
        setScreenshotError(undefined);
        try {
            await syncSharedStorage(true);
            if (!isSharedStorageReady() || getSyncStatus() === 'conflict' || useMisterState.getState().api !== api) {
                throw new Error('Reconnect MiSTer and sync your collection before deleting.');
            }
            const gallery = readScreenshotGallery(appStorage.getItem(screenshotKey));
            const image = gallery.images.find(item => item.path === path);
            if (!image) return;
            if (isSaveSlotScreenshot(image.core, image.filename)) {
                throw new Error('This screenshot is used by a save slot and was kept on MiSTer.');
            }
            await api.deleteScreenshot(image.core, image.filename, AbortSignal.timeout(5000));
            if (!isSharedStorageReady()) {
                throw new Error('MiSTer deleted the file. Reconnect and retry to remove it from the gallery.');
            }
            const latest = readScreenshotGallery(appStorage.getItem(screenshotKey));
            appStorage.setItem(screenshotKey, JSON.stringify({
                images: latest.images.filter(item => item.path !== path),
                backdropPath: latest.backdropPath === path ? undefined : latest.backdropPath,
            }));
        } catch (error) {
            setScreenshotError(error instanceof Error ? error.message : 'Could not delete the screenshot.');
        } finally {
            setDeletingScreenshot(undefined);
        }
    }

    async function runGameAction() {
        if (actionsBusy || actionPending || gameAction === null) return;
        if (starting || slotToLoad !== null) {
            setGameAction(null);
            startOrLoadGame(slotToLoad);
            return;
        }
        setActionPending(true);
        setActionError(undefined);
        try {
            const rom = getRomMapping(selectedGame.id, activeConsole);
            const current = await api.getPlaying(AbortSignal.timeout(5000));
            if (useMisterState.getState().api !== api || !rom || !isRomPlaying(current, rom, activeConsole)) {
                setActionError('This game is no longer running on the connected MiSTer.');
                return;
            }
            if (restarting) await api.sendKey(KEYBOARD_KEYS.user);
            else await api.launchMenu();
            setGameAction(null);
        } catch (error) {
            setActionError(restarting
                ? (error instanceof Error ? error.message : 'Could not restart the game. Try again.')
                : 'Could not return to the MiSTer menu. Try again.');
        } finally {
            setActionPending(false);
        }
    }

    function edit(field?: 'rom') {
        setEditField(field);
        setEditMode(true);
    }

    function closeEdit() {
        setEditMode(false);
    }

    function changeTab(value: string) {
        saves.resetSelection();
        if (!isGameTab(value)) return;
        if (value === 'library') setFailedImages([]);
        setActiveTab(value);
        try {
            appStorage.setItem(GAME_TAB_KEY, value);
        } catch { /* localStorage unavailable */ }
    }

    function deleteGame() {
        removeFromCollection(selectedGame.id);
        unmarkAsBeaten(selectedGame.id);
        deleteGameOverrides(selectedGame.id, activeConsole);
        if (selectedGame.id.startsWith('custom_')) removeCustomGame(activeConsole, selectedGame.id);
        onClose();
    }

    async function flipDisk() {
        if (!connected || !playing || flippingDisk || saves.loadingSlot) return;
        setFlippingDisk(true);
        setFlipError(undefined);
        try {
            await api.flipDisk();
            navigator.vibrate?.(10);
        } catch {
            setFlipError('Could not flip the disk. Try again.');
        } finally {
            setFlippingDisk(false);
        }
    }

    function closeGameRomPicker() {
        pendingLoadSlot.current = null;
        romPicker.closeRomPicker();
    }

    function startNewGame() {
        pendingLoadSlot.current = null;
        void romPicker.handleLaunchGame();
    }

    function startOrLoadGame(slot: number | null) {
        if (slot === null) {
            startNewGame();
        } else if (saves.hasRomMapping) {
            void saves.loadSlot(slot);
        } else {
            pendingLoadSlot.current = slot;
            romPicker.openRomPicker(displayTitle);
        }
    }

    function requestStartOrLoad(trigger: HTMLButtonElement, slot: number | null) {
        const current = useMisterState.getState().nowPlaying;
        if (current?.core && current.gameName) {
            actionTrigger.current = trigger;
            setGameAction(slot ?? 'start');
        } else {
            startOrLoadGame(slot);
        }
    }

    async function selectGameRom(result: WizzoGameSearchResult) {
        const slot = pendingLoadSlot.current;
        if (slot === null) {
            await romPicker.selectRom(result);
            return;
        }
        setRomMapping(selectedGame.id, activeConsole, result.path);
        closeGameRomPicker();
        await saves.loadSlot(slot);
    }

    return (
        <>
            <PlayroomHeader>
                <button className="owned-back" aria-label="Back to collection" onClick={onClose}>{BackArrowIcon} Back</button>
                <span className="owned-system" title={platform.branding || platform.name}>{platform.branding || platform.name}</span>
                <button className="owned-button owned-icon owned-edit-button playroom-press" aria-label="Edit game" disabled={!connected} onClick={() => edit()}>{PencilIcon}</button>
            </PlayroomHeader>
            <main className="owned-game-page page-scroll">
                <section className="playroom-stage owned-game-hero">
                    <GameBackdrop src={backdrop ? api.getScreenshotUrl(backdrop.core, backdrop.filename) : undefined}
                        fallbackSrc={screenshots[0]} crossOrigin={api.screenshotCrossOrigin} />
                    <div className="owned-hero-inner">
                        <button type="button" className="owned-cover" data-media={displayMedia || undefined}
                            aria-label={displayMedia ? `View ${platform.mediaLabel.toLowerCase()}` : 'View front cover'}
                            disabled={!heroFull} onClick={() => openViewer(
                                [heroFull, ...heroFullFallbacks], displayMedia ? platform.mediaLabel : 'Front cover', !displayMedia
                            )}>
                            <LazyImage src={heroPreview} fallbackSrcs={heroFallbacks} crossOrigin={coverImageCrossOrigin} alt="" priority />
                            {completed && <span className="card-beaten" aria-label="Completed" role="img">{TrophyIcon}</span>}
                        </button>
                        <div className="owned-hero-copy">
                            <p className="owned-hero-status owned-hero-extra" data-playing={playing || undefined}>{playing ? 'Now playing' : 'In your collection'}</p>
                            <h1>{displayTitle}</h1>
                            {[selectedGame.publisher, selectedGame.year].some(Boolean) && <p className="owned-hero-meta">{[selectedGame.publisher, selectedGame.year].filter(Boolean).join(' · ')}</p>}
                            <div className="owned-hero-facts owned-hero-extra">
                                {!!selectedGame.maxPlayers && <span>{selectedGame.maxPlayers} {selectedGame.maxPlayers === '1' ? 'player' : 'players'}</span>}
                                {selectedGame.genre && <span>{selectedGame.genre}</span>}
                                {completed && <span className="owned-hero-completed">Completed{completedIndex >= 0 && ' · Slot ' + (completedIndex + 1)}</span>}
                            </div>
                            <div className="owned-hero-actions">
                                <GameLanguages game={selectedGame} disabled={!connected || saves.savingSlot || saves.loadingSlot || flippingDisk} onChange={onVersionChange} />
                            <button type="button" className="playroom-button playroom-press owned-favorite"
                                title={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorite} onClick={() => toggleFavorite(selectedGame.id)}>
                                <FavoriteStar filled={favorite} /><span>{favorite ? 'Favorited' : 'Favorite'}</span>
                            </button>
                            </div>
                        </div>
                    </div>
                </section>
                <Tabs.Root value={activeTab} onValueChange={changeTab}>
                    <div className="owned-tabs-bar">
                        <Tabs.List className="owned-tabs" aria-label="Game details">
                            {tabs.map(tab => (
                                <Tabs.Trigger key={tab.key} value={tab.key} className="owned-button owned-tab playroom-press">
                                    {tab.label}{tab.key === 'controls' && <span>{used}/4</span>}
                                    {tab.key === 'cheats' && hasSelectedCheats &&
                                        <span className="owned-cheat-badge" aria-label="Cheats selected">✦</span>}
                                </Tabs.Trigger>
                            ))}
                        </Tabs.List>
                    </div>
                    <Tabs.Content value="main" className="owned-panel">
                        <OwnedGameAbout game={selectedGame} screenshots={screenshots} />
                        {canSell && <Dialog.Root open={saleOpen} onOpenChange={open => {
                            setSaleOpen(open);
                            setSaleError(false);
                        }}>
                            <Dialog.Trigger asChild>
                                <button type="button" className="owned-button owned-sell playroom-press">
                                    Sell game <strong>{formatPrice(saleAmount)}</strong>
                                </button>
                            </Dialog.Trigger>
                            <Dialog.Portal>
                                <Dialog.Overlay className="owned-dialog-overlay" />
                                <Dialog.Content className="owned-dialog owned-confirm owned-exit-dialog">
                                    <Dialog.Title>Sell game?</Dialog.Title>
                                    <Dialog.Description>
                                        <strong>{displayTitle}</strong> will leave your collection. Your saves will be kept.
                                    </Dialog.Description>
                                    {!connected && <p role="status">Connect MiSTer to sell.</p>}
                                    {saleError && <p role="alert" className="owned-exit-error">Could not sell this game. Try again.</p>}
                                    <div className="owned-exit-actions">
                                        <Dialog.Close className="owned-button playroom-press">Cancel</Dialog.Close>
                                        <button type="button" className="owned-button owned-exit-button playroom-press"
                                            disabled={!connected} onClick={() => {
                                                if (sellGame(activeConsole, selectedGame, saleAmount)) onClose();
                                                else setSaleError(true);
                                            }}>
                                            Sell for {formatPrice(saleAmount)}
                                        </button>
                                    </div>
                                </Dialog.Content>
                            </Dialog.Portal>
                        </Dialog.Root>}
                    </Tabs.Content>
                    <Tabs.Content value="library" className="owned-panel">
                        <p className="owned-eyebrow">The little details</p>
                        <h2>In your collection</h2>
                        <div className="owned-library">
                            {libraryImages.map(({ title, caption, src, kind, fullSources }, index) => {
                                const content = <>
                                    <span className="owned-library-top"><span>0{index + 1}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" /></svg></span>
                                    <span className="owned-library-art" data-kind={kind}
                                        onErrorCapture={src ? () => setFailedImages(previous => [...previous, src]) : undefined}
                                        onLoadCapture={kind === 'manual' && src ? event => {
                                            const img = event.target;
                                            if (img instanceof HTMLImageElement && img.naturalHeight) {
                                                setManualScan({ src, ratio: img.naturalWidth / img.naturalHeight });
                                            }
                                        } : undefined}>
                                        {src ? <LazyImage key={src} src={src} crossOrigin={coverImageCrossOrigin}
                                            style={librarySizes[kind]} alt="" /> : <span className={`owned-placeholder owned-placeholder-${kind}`} aria-hidden="true">+</span>}
                                    </span>
                                    <strong>{title}</strong>
                                    <small>{caption}</small>
                                </>;
                                const className = 'owned-library-card owned-button playroom-press';
                                if (kind === 'manual' && manualUrl) {
                                    return <a key={kind} className={className} href={manualUrl} target="_blank" rel="noreferrer">{content}</a>;
                                }
                                return <button key={kind} className={className}
                                    onClick={() => {
                                        if (!src) { edit(); return; }
                                        openViewer(fullSources, kind === 'front' ? 'Front cover' : title, kind === 'front');
                                    }}>{content}</button>;
                            })}
                        </div>
                        <div className="owned-library-tools">
                            {overrides.webManualUrl && <a className="owned-button playroom-press" href={overrides.webManualUrl} target="_blank" rel="noopener noreferrer">{FileIcon}<span><strong>Web manual</strong><small>Read in your browser</small></span><span aria-hidden="true">↗</span></a>}
                            {/*{boxFront && <button type="button" className="owned-button playroom-press" onClick={() => setBoxOpen(true)}>*/}
                            {/*    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">*/}
                            {/*        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9" />*/}
                            {/*    </svg>*/}
                            {/*    <span><strong>View in 3D</strong><small>Rotate and zoom the box</small></span><span aria-hidden="true">↗</span>*/}
                            {/*</button>}*/}
                            <button className="owned-button playroom-press" disabled={!connected} onClick={() => edit('rom')}>{FileIcon}<span><strong>Game file</strong><small>{overrides.romName || 'Link or change ROM'}</small></span><span aria-hidden="true">→</span></button>
                            {platform.lbPlatform === 'nes' && <Link className="owned-button playroom-press" to={'/collection/game/' + encodeURIComponent(selectedGame.id) + '/cover-art' + (preview ? '?preview=1' : '')}>
                                {FileIcon}<span><strong>Create cover art</strong><small>Cassette case or NFC card</small></span><span aria-hidden="true">→</span>
                            </Link>}
                        </div>
                    </Tabs.Content>
                    <Tabs.Content value="controls" className="owned-panel">
                        <OwnedGameSaves gameId={selectedGame.id} title={displayTitle} saves={saves} previewScreenshot={previewScreenshot || undefined} />
                    </Tabs.Content>
                    <Tabs.Content value="cheats" className="owned-panel">
                        {activeTab === 'cheats' && (connected ? <OwnedGameCheats gameId={selectedGame.id} consoleKey={activeConsole} onLink={() => edit('rom')} /> : <p>Connect MiSTer to manage cheats.</p>)}
                    </Tabs.Content>
                    <Tabs.Content value="screenshots" className="owned-panel">
                        <OwnedGameScreenshots key={screenshotKey} gallery={screenshotGallery}
                            getUrl={image => api.getScreenshotUrl(image.core, image.filename)}
                            crossOrigin={api.screenshotCrossOrigin}
                            canCapture={connected && playing} canEdit={connected}
                            busy={!!actionsBusy || actionPending || !!deletingScreenshot}
                            capturing={capturing} deleting={deletingScreenshot} error={screenshotError}
                            onCapture={takeGameScreenshot} onBackdrop={selectScreenshotBackdrop} onDelete={deleteGameScreenshot} />
                    </Tabs.Content>
                </Tabs.Root>
            </main>
            <aside className="owned-dock" aria-label="Game actions" data-has-flip={hasFlipDisk || undefined}>
                {!romPickerOpen && romSearchError && <p className="owned-flip-error" role="alert">{romSearchError}</p>}
                {flipError && <p className="owned-flip-error" role="alert">{flipError}</p>}
                {!showExit && loadIndex !== null && <button className="owned-button owned-new-game playroom-press" aria-label={hasSelectedCheats ? 'Start new game with selected cheats' : 'Start new game'} title="Start new game" disabled={actionsBusy} onClick={event => requestStartOrLoad(event.currentTarget, null)}>{ResetIcon}<span>Start new game</span>
                    {hasSelectedCheats && <span className="owned-cheat-badge" aria-hidden="true">✦</span>}
                </button>}
                <Dialog.Root open={gameAction !== null} onOpenChange={open => {
                    if (actionPending) return;
                    setActionError(undefined);
                    if (!open) setGameAction(null);
                }}>
                    {showExit && <>
                        <button className="owned-button owned-new-game playroom-press"
                            aria-label="Restart game" title="Restart game" disabled={actionsBusy || actionPending}
                            onClick={event => { actionTrigger.current = event.currentTarget; setGameAction('restart'); }}>
                            {ResetIcon}<span>Restart</span>
                        </button>
                        <button className="owned-button owned-primary owned-exit-button playroom-press"
                            disabled={actionsBusy || actionPending} onClick={event => { actionTrigger.current = event.currentTarget; setGameAction('exit'); }}>
                            {stopIcon}<span>Exit game</span>
                        </button>
                    </>}
                    <Dialog.Portal>
                        <Dialog.Overlay className="owned-dialog-overlay" />
                        <Dialog.Content className="owned-dialog owned-confirm owned-exit-dialog"
                            onCloseAutoFocus={event => {
                                if (romPickerOpen) {
                                    event.preventDefault();
                                    return;
                                }
                                if (!actionTrigger.current?.isConnected) return;
                                event.preventDefault();
                                actionTrigger.current.focus();
                            }}>
                            <span className="owned-exit-icon">{gameAction === 'exit' ? stopIcon : ResetIcon}</span>
                            <Dialog.Title>{slotToLoad !== null ? `Load ${slotLabel(slotToLoad)}?` : starting ? 'Start new game?' : restarting ? 'Restart game?' : 'Exit game?'}</Dialog.Title>
                            <Dialog.Description>
                                {slotToLoad !== null ? <>This will load a save for <strong>{displayTitle}</strong>. Unsaved progress in the running game may be lost.</>
                                    : <><strong>{displayTitle}</strong> {starting ? 'will start from the beginning. Unsaved progress in the running game may be lost.' : restarting ? 'will restart from the beginning. Unsaved progress will be lost.' : 'will close and MiSTer will return to its main menu. Unsaved progress will be lost.'}</>}
                            </Dialog.Description>
                            {actionError && <p role="alert" className="owned-exit-error">{actionError}</p>}
                            <div className="owned-exit-actions">
                                <Dialog.Close className="owned-button playroom-press" disabled={actionPending}>Cancel</Dialog.Close>
                                <button className="owned-button owned-exit-button playroom-press"
                                    disabled={!!actionsBusy || actionPending} onClick={runGameAction}>
                                    {slotToLoad !== null ? 'Load save' : starting ? 'Start new game' : restarting ? (actionPending ? 'Restarting…' : 'Restart game') : (actionPending ? 'Exiting…' : 'Exit game')}
                                </button>
                            </div>
                        </Dialog.Content>
                    </Dialog.Portal>
                </Dialog.Root>
                {!showExit && <button className="owned-button owned-gold owned-primary playroom-press"
                    disabled={!!actionsBusy}
                    onClick={event => requestStartOrLoad(event.currentTarget, loadIndex)}>
                    {PlayIcon}
                    <span>
                        {saves.loadingSlot ? 'Loading…' : selectedIndex !== null ? `Load · ${slotLabel(selectedIndex)}` : loadIndex !== null ? 'Continue' : 'Play'}
                    </span>
                    {!playing && hasSelectedCheats && <span className="owned-cheat-badge"
                        title="Cheats selected for next launch" aria-label="Cheats selected">✦</span>}
                </button>}
                {hasFlipDisk && <button className="owned-button owned-flip-disk playroom-press"
                    disabled={!connected || !playing || saves.loadingSlot || flippingDisk || capturing}
                    aria-label="Flip Disk" aria-busy={flippingDisk}
                    title={playing ? 'Flip Disk' : 'Launch this game to flip the disk'} onClick={flipDisk}>
                    {FlipDiskIcon}
                </button>}
            </aside>
            <GameFormDrawer open={connected && editMode} onOpenChange={setEditMode} title="Edit game"
                showClose autoFocus={editField !== 'rom'}>
                <EditGameForm game={selectedGame} regions={regions} activeConsole={activeConsole} initialField={editField}
                    onSave={closeEdit} onCancel={closeEdit} onDelete={canSell ? undefined : deleteGame} />
            </GameFormDrawer>
            <StoreRomDialog
                picker={{ ...romPicker, romPickerOpen: connected && romPickerOpen && !editMode, selectRom: selectGameRom, closeRomPicker: closeGameRomPicker }}
                title={displayTitle} consoleName={platform.name} preview={false}
                launchLabel={pendingLoadSlot.current === null ? 'Play' : 'Load save'} />
            {boxOpen && boxFront && previewBack && <PreviewBox front={boxFront} back={previewBack}
                title={displayTitle} onClose={() => setBoxOpen(false)} />}
            <PhotoViewer index={viewerSlides.length ? 0 : null} onClose={() => setViewerSlides([])}
                slides={viewerSlides} hideSingleSlideNavigation />
        </>
    );
}

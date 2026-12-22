import { queueGamePreviews } from '../../services/shelfPreviews';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConsoleKey, GameArtwork, GameOverrides, LaunchBoxGame } from '../../types';
import type { WizzoGameSearchResult } from '../../services/wizzoApi';
import { usePlatform } from '../../state/collectionState';
import { useMisterState } from '../../state/misterState';
import { SearchIcon, TrashIcon } from '../../lib/icons';
import { batchStorageWrites } from '../../lib/sharedStorage';
import { getSelectedTranslation, setTranslationTitle, getGameOverrides, setGameOverrides, getOriginalRomMapping, setRomMapping } from '../../lib/storage';
import { getImageUrl, resolveImages, resolveTitle } from '../../services/launchbox';
import { PLATFORMS } from '../../constants';
import { GameArtworkEditor } from './GameArtworkEditor';
import { spineFile } from '../collection/shelfView';
import { cleanGameOverrides, refreshShelfPreviews } from '../../lib/gameArtwork';
import './EditGameForm.css';

export function EditGameForm({ game, regions, activeConsole, onSave, onCancel, onDelete, isNew, initialField }: {
    game: LaunchBoxGame;
    regions: string[];
    activeConsole: ConsoleKey;
    onSave: () => void;
    onCancel: () => void;
    onDelete?: () => void;
    isNew?: boolean;
    initialField?: 'rom';
}) {
    const images = resolveImages(game, regions);
    const side = spineFile(game, regions);
    const top = spineFile(game, regions, 'top');
    const defaultCovers = {
        boxFrontUrl: images.front ? getImageUrl(images.front) : undefined,
        boxBackUrl: images.back ? getImageUrl(images.back) : undefined,
        boxSpineUrl: side && getImageUrl(side),
        boxTopUrl: top && getImageUrl(top),
    };
    const [translation] = useState(() => isNew ? undefined : getSelectedTranslation(game.id, activeConsole));
    const [draft, setDraft] = useState<GameOverrides>(() => {
        if (isNew) return getGameOverrides(game.id, activeConsole);
        const overrides = getGameOverrides(game.id, activeConsole);
        return {
            ...overrides,
            title: overrides.title || resolveTitle(game, PLATFORMS[activeConsole].nameRegions),
            romName: overrides.romName || getOriginalRomMapping(game.id, activeConsole)?.split('/').pop() || undefined,
        };
    });
    const [localizedTitle, setLocalizedTitle] = useState(translation?.title ?? draft.title ?? '');
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [uploadingArtwork, setUploadingArtwork] = useState(false);

    // ── ROM autocomplete state ──
    const api = useMisterState(state => state.api);
    const platform = usePlatform();
    const [romResults, setRomResults] = useState<WizzoGameSearchResult[]>([]);
    const [romLoading, setRomLoading] = useState(false);
    const [romDropdownOpen, setRomDropdownOpen] = useState(false);
    const romDebounceRef = useRef<ReturnType<typeof setTimeout>>(null);
    const romFieldRef = useRef<HTMLDivElement>(null);
    const [romHighlight, setRomHighlight] = useState(-1);

    const searchRoms = useCallback(async (query: string) => {
        if (!query.trim()) { setRomResults([]); return; }
        setRomLoading(true);
        try {
            const resp = await api.searchGames(query, platform.wizzoSystemId);
            setRomResults(resp.data ?? []);
        } catch {
            setRomResults([]);
        } finally {
            setRomLoading(false);
        }
    }, [api, platform.wizzoSystemId]);

    function handleRomInputChange(value: string) {
        set('romName', value);
        setRomHighlight(-1);
        if (romDebounceRef.current) clearTimeout(romDebounceRef.current);
        if (!value.trim()) {
            setRomResults([]);
            setRomDropdownOpen(false);
            return;
        }
        setRomDropdownOpen(true);
        romDebounceRef.current = setTimeout(() => searchRoms(value), 400);
    }

    function handleRomSelect(result: WizzoGameSearchResult) {
        const filename = result.path.split('/').pop() ?? result.name;
        setDraft(prev => ({ ...prev, romName: filename }));
        setRomMapping(game.id, activeConsole, result.path);
        setRomDropdownOpen(false);
        setRomResults([]);
    }

    function handleRomKeyDown(e: React.KeyboardEvent) {
        if (!romDropdownOpen || !romResults.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setRomHighlight(i => (i + 1) % romResults.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setRomHighlight(i => (i <= 0 ? romResults.length - 1 : i - 1));
        } else if (e.key === 'Enter' && romHighlight >= 0) {
            e.preventDefault();
            handleRomSelect(romResults[romHighlight]);
        } else if (e.key === 'Escape') {
            setRomDropdownOpen(false);
        }
    }

    // Close dropdown on outside click
    useEffect(() => {
        function onPointerDown(e: PointerEvent) {
            if (romFieldRef.current && !romFieldRef.current.contains(e.target as Node)) {
                setRomDropdownOpen(false);
            }
        }
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, []);

    function set(key: keyof GameArtwork | 'title' | 'romName' | 'webManualUrl', value: string) {
        setDraft(prev => ({ ...prev, [key]: value || undefined }));
    }

    const titleMissing = isNew && !draft.title?.trim();

    function handleSave() {
        if (titleMissing || uploadingArtwork) return;
        if (isNew) {
            setGameOverrides(game.id, activeConsole, cleanGameOverrides(draft));
            queueGamePreviews(game, regions, getGameOverrides(game.id, activeConsole));
            onSave();
            return;
        }
        // Only save fields that differ from defaults to avoid redundant storage
        const defaults: GameOverrides = {
            title: resolveTitle(game, PLATFORMS[activeConsole].nameRegions),
            ...defaultCovers,
            romName: getOriginalRomMapping(game.id, activeConsole)?.split('/').pop() || undefined,
        };
        batchStorageWrites(() => {
            if (translation) setTranslationTitle(game.id, activeConsole, translation.path, localizedTitle, draft.title ?? '');
            const updated = cleanGameOverrides(draft);
            refreshShelfPreviews(updated, getGameOverrides(game.id, activeConsole));
            setGameOverrides(game.id, activeConsole, cleanGameOverrides(updated, defaults));
        });
        queueGamePreviews(game, regions, getGameOverrides(game.id, activeConsole));
        onSave();
    }

    function handleDelete() {
        if (!confirmDelete) {
            setConfirmDelete(true);
            return;
        }
        onDelete?.();
    }

    return (
        <div className="edit-game-form">
            <div className="edit-game-fields">
                <div className="edit-game-section">
                    <div className="edit-game-section-title">Game Info</div>
                    <label className="edit-game-field">
                        <span className="edit-game-label">Title{translation && ` (${translation.language})`}</span>
                        <input
                            className="edit-game-input edit-game-input-title"
                            type="text"
                            placeholder={translation ? draft.title : "Game title"}
                            value={translation ? localizedTitle : draft.title ?? ''}
                            onChange={e => translation ? setLocalizedTitle(e.target.value) : set('title', e.target.value)}
                        />
                    </label>
                    <div className="edit-game-field rom-autocomplete" ref={romFieldRef}>
                        <span className="edit-game-label">ROM (MiSTer)</span>
                        <div className="rom-autocomplete-anchor">
                            <span className="search-icon" aria-hidden="true">{SearchIcon}</span>
                            <input
                                className="edit-game-input"
                                type="text"
                                placeholder="Search ROMs on MiSTer..."
                                autoComplete="off"
                                value={draft.romName ?? ''}
                                autoFocus={initialField === 'rom'}
                                onChange={e => handleRomInputChange(e.target.value)}
                                onFocus={() => { if (romResults.length) setRomDropdownOpen(true); }}
                                onKeyDown={handleRomKeyDown}
                            />
                            {romLoading && <span className="rom-autocomplete-spinner" />}
                            {romDropdownOpen && romResults.length > 0 && (
                                <ul className="rom-autocomplete-dropdown">
                                    {romResults.map((r, i) => (
                                        <li
                                            key={r.path}
                                            className={`rom-autocomplete-item${i === romHighlight ? ' rom-autocomplete-item-active' : ''}`}
                                            onPointerDown={() => handleRomSelect(r)}
                                        >
                                            <span className="rom-autocomplete-name">{r.name}</span>
                                            <span className="rom-autocomplete-path">{r.path}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>

                <GameArtworkEditor draft={draft} defaultCovers={defaultCovers} mediaLabel={platform.mediaLabel} initialLanguage={translation?.language ?? 'original'} uploading={uploadingArtwork} onUploadingChange={setUploadingArtwork} onWebManualChange={value => set('webManualUrl', value)} onChange={(language, key, value) => {
                    if (language === 'original') set(key, value);
                    else setDraft(previous => ({ ...previous, artworkByLanguage: {
                        ...previous.artworkByLanguage,
                        [language]: { ...previous.artworkByLanguage?.[language], [key]: value || undefined },
                    } }));
                }} />
            </div>

            <div className="edit-game-actions">
                <button className="sheet-btn sheet-btn-primary playroom-press" onClick={handleSave} disabled={titleMissing || uploadingArtwork}>{isNew ? 'Save' : 'Save changes'}</button>
                <button className="sheet-btn sheet-btn-secondary playroom-press" onClick={onCancel}>Cancel</button>
            </div>

            {onDelete && (
                <div className="edit-game-danger">
                    <button
                        className={`edit-game-delete-btn${confirmDelete ? ' edit-game-delete-btn-confirm' : ''}`}
                        onClick={handleDelete}
                        onBlur={() => setConfirmDelete(false)}
                    >
                        {TrashIcon}
                        <span>{confirmDelete ? 'Confirm Delete' : 'Delete from Collection'}</span>
                    </button>
                </div>
            )}
        </div>
    );
}

import { useMemo, useRef, useState } from 'react';
import { Drawer } from 'vaul';
import { BottomSheet } from '../../kit/BottomSheet';
import { LanguageIcon } from '../../lib/icons';
import { getShelfLanguages, setShelfLanguage } from '../../lib/storage';
import type { ConsoleKey, LaunchBoxGame } from '../../types';
import '../game-sheet/GameLanguages.css';

export function ShelfLanguage({ games, consoleKey, preference, writable }: {
    games: LaunchBoxGame[];
    consoleKey: ConsoleKey;
    preference: string | null;
    writable: boolean;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const { counts, hasLegacySelection } = useMemo(
        () => getShelfLanguages(games.map(game => game.id), consoleKey), [games, consoleKey]);
    const selected = preference ?? (hasLegacySelection ? null : 'original');
    const languages = [...counts.keys()].sort((a, b) => a.localeCompare(b));
    if (selected && selected !== 'original' && !counts.has(selected)) languages.unshift(selected);
    const label = selected === 'original' ? 'Original' : selected ?? 'Mixed';

    return <>
        <button type="button" ref={trigger} className="shelf-language playroom-press"
            aria-haspopup="dialog" aria-expanded={open} aria-label={`Collection language: ${label}`} onClick={() => setOpen(true)}>
            {LanguageIcon}<span>{label}</span>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        </button>
        <BottomSheet open={open} onOpenChange={setOpen} className="game-language-sheet" overlayClassName="game-language-overlay"
            onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
            <Drawer.Handle className="game-language-handle" />
            <header className="game-language-header">
                <div>
                    <Drawer.Title>Collection language</Drawer.Title>
                    <Drawer.Description>Games without a translation use the original version. Each version keeps its own saves.</Drawer.Description>
                </div>
                <Drawer.Close className="owned-button owned-icon" aria-label="Close languages">×</Drawer.Close>
            </header>
            <div className="game-language-body">
                {!selected && <p className="shelf-language-note">Your games use individual settings. Choose a language to replace them across this collection.</p>}
                <div className="game-language-versions" role="group" aria-label="Preferred language">
                    {['original', ...languages].map(language => {
                        const original = language === 'original';
                        const count = counts.get(language) ?? 0;
                        return <button type="button" key={language} className="game-language-version-row game-language-version"
                            aria-pressed={selected === language} disabled={!writable}
                            onClick={() => { setShelfLanguage(consoleKey, language); setOpen(false); }}>
                            <span className="game-language-check" aria-hidden="true">{selected === language && '✓'}</span>
                            <span className="game-language-version-info">
                                <strong>{original ? 'Original' : language}</strong>
                                <small>{original ? 'Use the original ROM for every game' : `${count} of ${games.length} games translated`}</small>
                            </span>
                        </button>;
                    })}
                </div>
                <p className="game-language-footnote">{writable
                    ? 'To add a language, open a game and choose Manage translations.'
                    : 'Connect to MiSTer to change the collection language.'}</p>
            </div>
        </BottomSheet>
    </>;
}

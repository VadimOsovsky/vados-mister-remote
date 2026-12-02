import type { Ref } from 'react';
import { Drawer } from 'vaul';
import { BottomSheet } from '../BottomSheet';
import { useCollectionState, usePlatform } from '../../state/collectionState';
import { CONSOLE_GROUPS, PLATFORMS } from '../../constants';
import { ChevronDownIcon } from '../../lib/icons';
import { ConsoleControls } from './ConsoleControls';
import type { ConsoleKey } from '../../types';
import nesPhoto from '../../assets/consoles/nes.webp';
import famicomPhoto from '../../assets/consoles/famicom.webp';
import fdsPhoto from '../../assets/consoles/fds.webp';
import dendyPhoto from '../../assets/consoles/dendy.webp';
import avFamicomPhoto from '../../assets/consoles/av-famicom.webp';
import avFamicomFdsPhoto from '../../assets/consoles/av-famicom-fds.webp';
import snesUsPhoto from '../../assets/consoles/snes-us.webp';
import snesPalPhoto from '../../assets/consoles/snes-pal.webp';
import superFamicomPhoto from '../../assets/consoles/super-famicom.webp';
import n64Photo from '../../assets/consoles/n64.webp';
import playStationPhoto from '../../assets/consoles/playstation.png';
import psOnePhoto from '../../assets/consoles/psone.png';
import './ConsoleSheet.css';

const consolePhotos: Partial<Record<ConsoleKey, string>> = {
    nes_ntsc: nesPhoto,
    nes_pal: nesPhoto,
    famicom: famicomPhoto,
    fds: fdsPhoto,
    dendy: dendyPhoto,
    av_famicom: avFamicomPhoto,
    av_famicom_fds: avFamicomFdsPhoto,
    snes_us: snesUsPhoto,
    snes_pal: snesPalPhoto,
    super_famicom: superFamicomPhoto,
    n64: n64Photo,
    ps1: playStationPhoto,
    psone: psOnePhoto,
    ps1_pal: playStationPhoto,
    psone_pal: psOnePhoto,
};

export function ConsoleBadge({ onClick, expanded, buttonRef }: {
    onClick: () => void;
    expanded: boolean;
    buttonRef: Ref<HTMLButtonElement>;
}) {
    const platform = usePlatform();
    const activeConsole = useCollectionState(state => state.activeConsole);
    const photo = consolePhotos[activeConsole];

    return (
        <button ref={buttonRef} type="button" className="console-badge playroom-press" onClick={onClick}
            aria-haspopup="dialog" aria-expanded={expanded} aria-label={`Switch console (${platform.name})`} title={platform.name}>
            {photo && <img className="console-badge-photo" src={photo} alt="" />}
            <span className="console-badge-name">{platform.name}</span>
            <span className="console-badge-chevron" aria-hidden="true">{ChevronDownIcon}</span>
        </button>
    );
}

export function ConsoleSheet({ open, onOpenChange, onSwitch, onCloseAutoFocus }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSwitch: (key: ConsoleKey) => void;
    onCloseAutoFocus: (event: Event) => void;
}) {
    const activeConsole = useCollectionState(state => state.activeConsole);
    const platform = PLATFORMS[activeConsole];

    function selectConsole(key: ConsoleKey) {
        if (key !== activeConsole) onSwitch(key);
        onOpenChange(false);
    }

    return (
        <BottomSheet open={open} onOpenChange={onOpenChange} autoFocus onCloseAutoFocus={onCloseAutoFocus}
            overlayClassName="console-sheet-overlay" className="console-sheet">
            <Drawer.Handle className="console-sheet-handle" />
            <header className="console-sheet-header">
                <Drawer.Title className="console-sheet-title">Switch console</Drawer.Title>
                <Drawer.Close type="button" className="console-sheet-close playroom-press" aria-label="Close">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                </Drawer.Close>
            </header>

            <div className="console-sheet-body" data-vaul-no-drag ref={revealCurrentConsole}>
                {CONSOLE_GROUPS.map(group => (
                    <section key={group.id} className="console-picker-section" aria-label={group.name}>
                        <h3>{group.name}</h3>
                        <ul className="console-picker-grid" role="list">
                            {group.consoles.map(key => (
                                <li key={key}>
                                    <button type="button" className="console-picker-tile playroom-press"
                                        aria-current={key === activeConsole || undefined} onClick={() => selectConsole(key)}>
                                        <ConsoleModel photo={consolePhotos[key]} name={PLATFORMS[key].name} />
                                        {key === activeConsole && <span className="console-picker-current" aria-hidden="true">
                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                                                strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
                                        </span>}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>

            {!!platform.controls?.length && <section className="console-sheet-controls" aria-label={`${platform.name} controls`}>
                <h3>{platform.name} controls</h3>
                <ConsoleControls activeConsole={activeConsole} />
            </section>}
        </BottomSheet>
    );
}

function revealCurrentConsole(scroller: HTMLDivElement | null) {
    const current = scroller?.querySelector('[aria-current="true"]');
    if (!scroller || !current) return;
    const scrollerBounds = scroller.getBoundingClientRect();
    const tileBounds = current.getBoundingClientRect();
    if (tileBounds.bottom > scrollerBounds.bottom) {
        const sectionTop = current.closest('section')?.getBoundingClientRect().top ?? tileBounds.top;
        scroller.scrollTop += Math.max(sectionTop - scrollerBounds.top - 8, tileBounds.bottom - scrollerBounds.bottom + 8);
    }
}

function ConsoleModel({ photo, name }: { photo?: string; name: string }) {
    return <>
        <span className="console-picker-art">{photo && <img src={photo} alt="" />}</span>
        <span className="console-picker-name">{name}</span>
    </>;
}

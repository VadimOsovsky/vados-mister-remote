import { useSyncExternalStore, type ReactNode, type Ref } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Drawer } from 'vaul';
import { BottomSheet } from '../BottomSheet';
import { useCollectionState, usePlatform } from '../../state/collectionState';
import { CONSOLE_GROUPS, CONSOLE_KEYS, PLATFORMS } from '../../constants';
import { ChevronDownIcon, SettingsIcon } from '../../lib/icons';
import { subscribeToValues } from '../../lib/sharedStorage';
import { getCollectionIds } from '../../lib/storage';
import { ConsoleControls } from './ConsoleControls';
import { ConsoleSettings } from './ConsoleSettings';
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

            <ConsolePickerTabs activeConsole={activeConsole} onSelect={selectConsole} />
        </BottomSheet>
    );
}

function getCollectionConsoleKeys() {
    return CONSOLE_KEYS.filter(key => {
        const ids = getCollectionIds(key);
        return Array.isArray(ids) && ids.length > 0;
    }).join(',');
}

function ConsolePickerTabs({ activeConsole, onSelect }: {
    activeConsole: ConsoleKey;
    onSelect: (key: ConsoleKey) => void;
}) {
    const snapshot = useSyncExternalStore(subscribeToValues, getCollectionConsoleKeys);
    const myConsoles = new Set(snapshot ? snapshot.split(',') : []);
    const platform = PLATFORMS[activeConsole];
    const hasPanel = !!platform.controls?.length || !!platform.settings?.length;

    return (
        <Tabs.Root className="console-picker-tabs" defaultValue={myConsoles.has(activeConsole) ? 'mine' : 'all'}>
            <Tabs.List className="console-picker-tab-list" aria-label="Consoles" data-vaul-no-drag>
                <Tabs.Trigger value="mine">My consoles</Tabs.Trigger>
                <Tabs.Trigger value="all">All consoles</Tabs.Trigger>
                {hasPanel && <Tabs.Trigger value="active" className="console-active-tab"
                    aria-label={`Manage ${platform.name}`} title={`Manage ${platform.name}`}>
                    {SettingsIcon}
                </Tabs.Trigger>}
            </Tabs.List>
            <ConsolePickerPanel value="mine">
                {myConsoles.size > 0
                    ? <ConsolePickerGroups activeConsole={activeConsole} onSelect={onSelect} consoles={myConsoles} />
                    : <p className="console-picker-empty">Add a game to your collection to see its console here.</p>}
            </ConsolePickerPanel>
            <ConsolePickerPanel value="all">
                <ConsolePickerGroups activeConsole={activeConsole} onSelect={onSelect} />
            </ConsolePickerPanel>
            {hasPanel && <ConsolePickerPanel value="active">
                <div className="console-panel" key={activeConsole}>
                    <div className="console-panel-model">
                        <img src={consolePhotos[activeConsole]} alt="" />
                        <strong>{platform.name}</strong>
                    </div>
                    {!!platform.controls?.length && <section aria-label={`${platform.name} controls`}>
                        <h3>Controls</h3>
                        <ConsoleControls activeConsole={activeConsole} />
                    </section>}
                    <ConsoleSettings activeConsole={activeConsole} />
                </div>
            </ConsolePickerPanel>}
        </Tabs.Root>
    );
}

function ConsolePickerPanel({ value, children }: { value: 'mine' | 'all' | 'active'; children: ReactNode }) {
    return (
        <Tabs.Content value={value} className="console-picker-panel">
            <div className="console-sheet-body" data-vaul-no-drag ref={revealCurrentConsole}>{children}</div>
        </Tabs.Content>
    );
}

function ConsolePickerGroups({ activeConsole, onSelect, consoles }: {
    activeConsole: ConsoleKey;
    onSelect: (key: ConsoleKey) => void;
    consoles?: ReadonlySet<string>;
}) {
    return CONSOLE_GROUPS.map(group => {
        const models = consoles ? group.consoles.filter(key => consoles.has(key)) : group.consoles;
        if (!models.length) return null;

        return (
            <section key={group.id} className="console-picker-section" aria-label={group.name}>
                <h3>{group.name}</h3>
                <ul className="console-picker-grid" role="list">
                    {models.map(key => (
                        <li key={key}>
                            <button type="button" className="console-picker-tile playroom-press"
                                aria-current={key === activeConsole || undefined} onClick={() => onSelect(key)}>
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
        );
    });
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

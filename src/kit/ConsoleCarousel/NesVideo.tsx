import { useEffect, useState, useSyncExternalStore } from 'react';
import { type FamicomProfile, readFamicomVideo, writeFamicomVideo } from '../../lib/famicomVideo';
import { isSharedStorageReady, subscribeToSync, subscribeToValues } from '../../lib/sharedStorage';
import { PLATFORMS } from '../../constants';
import type { ConsoleKey } from '../../types';
import { useMisterState } from '../../state/misterState';
import { OsdIcon } from '../../lib/icons';
import { ConsoleChoices, ConsoleSettingRow } from './ConsoleSettingRow';

const modes = [{ value: 'rgb', label: 'RGB' }, { value: 'av', label: 'AV' }] as const;
type Mode = typeof modes[number]['value'];
const route = '/api/playroom/nes-video';

async function requestMode(endpoint: string, mode?: Mode): Promise<Mode> {
    const response = await fetch(endpoint, {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
        ...(mode && {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode }),
        }),
    });
    if (!response.ok) throw new Error('NES video unavailable');
    const data = await response.json();
    if (!modes.some(option => option.value === data?.mode)) throw new Error('Invalid NES video mode');
    return data.mode;
}

export function NesVideo({ activeConsole }: { activeConsole: ConsoleKey }) {
    const profile = PLATFORMS[activeConsole].mglConfig?.famicomVideo;
    return profile ? <FamicomButtons profile={profile} /> : <NesButtons />;
}

function FamicomButtons({ profile }: { profile: FamicomProfile }) {
    const mode = useSyncExternalStore(subscribeToValues, () => readFamicomVideo(profile));
    const ready = useSyncExternalStore(subscribeToSync, isSharedStorageReady);
    const options = [
        { value: profile, label: profile === 'rf' ? 'RF' : 'Composite' },
        { value: 'rgb', label: 'RGB' },
    ] as const;
    return <ConsoleSettingRow icon={OsdIcon} label={<span lang="ru">Видеосигнал</span>}>
        <ConsoleChoices options={options} value={mode} disabled={!ready}
            onSelect={next => writeFamicomVideo(profile, next)} />
    </ConsoleSettingRow>;
}

function NesButtons() {
    const api = useMisterState(state => state.api);
    const connected = useMisterState(state => state.connected);
    const proxy = import.meta.env.VITE_PLAYROOM_API_ORIGIN?.trim().replace(/\/+$/, '');
    const target = proxy ? api.origin === proxy
        : api.host === (import.meta.env.DEV && import.meta.env.VITE_WIZZO_ADDRESS || window.location.hostname);
    const endpoint = connected && target ? (proxy || '') + route : '';
    return <VideoButtons key={endpoint} endpoint={endpoint} />;
}

function VideoButtons({ endpoint }: { endpoint: string }) {
    const [mode, setMode] = useState<Mode>();
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!endpoint || mode) return;
        let active = true;
        let retry: number;
        async function read() {
            try {
                const current = await requestMode(endpoint);
                if (active) setMode(current);
            } catch {
                if (active) retry = window.setTimeout(read, 10000);
            }
        }
        void read();
        return () => { active = false; clearTimeout(retry); };
    }, [endpoint, mode]);

    async function select(next: Mode) {
        setSaving(true);
        try {
            setMode(await requestMode(endpoint, next));
        } catch {
            setMode(undefined);
        } finally {
            setSaving(false);
        }
    }

    return <ConsoleSettingRow icon={OsdIcon} label={<span lang="ru">Видеосигнал NES</span>} busy={saving}>
        <ConsoleChoices options={modes} value={mode} disabled={!mode || saving} onSelect={select} />
    </ConsoleSettingRow>;
}

import { useEffect, useState, useSyncExternalStore } from 'react';
import { type FamicomProfile, readFamicomVideo } from '../../lib/famicomVideo';
import { subscribeToValues } from '../../lib/sharedStorage';
import { PLATFORMS } from '../../constants';
import type { ConsoleKey } from '../../types';
import { switchFamicomVideo } from '../../services/collectionLauncher';
import { useMisterState, useMisterWritable } from '../../state/misterState';
import { OsdIcon } from '../../lib/icons';
import { ConsoleChoices, ConsoleSettingRow } from './ConsoleSettingRow';

// List signals from lowest to highest quality, with RGB last.
const modes = [{ value: 'av', label: 'AV' }, { value: 'rgb', label: 'RGB' }] as const;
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
    return profile ? <FamicomButtons key={activeConsole} activeConsole={activeConsole} profile={profile} /> : <NesButtons />;
}

function FamicomButtons({ activeConsole, profile }: { activeConsole: ConsoleKey; profile: FamicomProfile }) {
    const api = useMisterState(state => state.api);
    const ready = useMisterWritable();
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    async function select(next: FamicomProfile | 'rgb') {
        if (busy || next === mode) return;
        setBusy(true);
        setMessage('');
        try {
            const result = await switchFamicomVideo(api, activeConsole, next);
            if (result === 'saved') setMessage('Сигнал сохранён. Запусти игру, чтобы применить его.');
        } catch {
            setMessage('Не удалось подтвердить перезапуск. Проверь подключение к MiSTer.');
        } finally {
            setBusy(false);
        }
    }
    const mode = useSyncExternalStore(subscribeToValues, () => readFamicomVideo(profile));
    const options = [
        { value: profile, label: profile === 'rf' ? 'RF' : 'Composite' },
        { value: 'rgb', label: 'RGB' },
    ] as const;
    return <>
        <ConsoleSettingRow icon={OsdIcon} busy={busy} label={<span lang="ru">Видеосигнал</span>}>
            <ConsoleChoices options={options} value={mode} disabled={!ready || busy} onSelect={select} />
        </ConsoleSettingRow>
        <small role="status" lang="ru">{busy ? 'Переключение…' : message ||
            'Смена сигнала перезапустит игру. Несохранённый прогресс пропадёт.'}</small>
    </>;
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

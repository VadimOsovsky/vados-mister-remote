import type { ComponentType } from 'react';
import { PLATFORMS } from '../../constants';
import type { ConsoleKey, ConsoleSettingId } from '../../types';
import { NesSnac } from './NesSnac';
import { NesVideo } from './NesVideo';
import './ConsoleSettings.css';

type Props = { activeConsole: ConsoleKey };

const settings: Record<ConsoleSettingId, ComponentType<Props>> = {
    nesVideo: NesVideo,
    nesSnac: NesSnac,
};

export function ConsoleSettings({ activeConsole }: Props) {
    const platform = PLATFORMS[activeConsole];
    if (!platform.settings?.length) return null;

    return <section className="console-settings" aria-label={`${platform.name} settings`}>
        <h3>Settings</h3>
        {platform.settings.map(id => {
            const Setting = settings[id];
            return <Setting key={id} activeConsole={activeConsole} />;
        })}
    </section>;
}

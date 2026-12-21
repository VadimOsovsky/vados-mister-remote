import type { ReactNode } from 'react';
import { PLATFORMS } from '../../constants';
import { launchGameForPlatform } from '../../services/zaparooLauncher';
import { useMisterState } from '../../state/misterState';
import { ResetIcon, FlipDiskIcon, PowerIcon } from '../../lib/icons';
import type { ConsoleKey, ConsoleControl } from '../../types';
import './ConsoleControls.css';

const CONTROL_ICONS: Record<string, ReactNode> = {
    launch_core: PowerIcon,
    reset: ResetIcon,
    flip_disk: FlipDiskIcon,
};

export function ConsoleControls({ activeConsole }: { activeConsole: ConsoleKey }) {
    const api = useMisterState(state => state.api);
    const platform = PLATFORMS[activeConsole];
    const controls = platform.controls;

    if (!controls?.length) return null;

    const press = (ctrl: ConsoleControl) => {
        navigator.vibrate?.(10);
        if (ctrl.type === 'launch') {
            if (platform.mglConfig?.famicomVideo && !platform.launchPath) {
                void launchGameForPlatform(platform, undefined, api);
            } else if (platform.launchPath) {
                api.launchGame(platform.launchPath);
            } else {
                api.launchSystem(platform.wizzoSystemId);
            }
        } else if (ctrl.id === 'flip_disk') {
            api.flipDisk();
        } else {
            api.sendKey(ctrl.action);
        }
    };

    return (
        <div className="console-controls">
            {controls.map((ctrl) => (
                <button key={ctrl.id} className="console-ctrl-btn playroom-press" data-control={ctrl.id} onClick={() => press(ctrl)}>
                    {CONTROL_ICONS[ctrl.id] ?? null}
                    <span>{ctrl.label}</span>
                </button>
            ))}
        </div>
    );
}

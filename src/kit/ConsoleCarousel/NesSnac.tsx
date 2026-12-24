import { useId, useState, useSyncExternalStore } from 'react';
import { GamepadIcon } from '../../lib/icons';
import { readNesSnac, writeNesSnac } from '../../lib/nesSnac';
import { subscribeToValues } from '../../lib/sharedStorage';
import { useMisterWritable } from '../../state/misterState';
import '../SettingsSwitch.css';

export function NesSnac() {
    const enabled = useSyncExternalStore(subscribeToValues, readNesSnac);
    const writable = useMisterWritable();
    const [failed, setFailed] = useState(false);
    const hint = useId();

    function toggle() {
        try {
            writeNesSnac(!enabled);
            setFailed(false);
        } catch {
            setFailed(true);
        }
    }

    return <div className="console-snac" lang="ru">
        <button type="button" className="console-setting settings-switch playroom-press"
            role="switch" aria-checked={enabled} aria-describedby={hint} disabled={!writable} onClick={toggle}>
            <span className="console-setting-label">{GamepadIcon}Оригинальные контроллеры (SNAC)</span>
            <span className="settings-switch-track" aria-hidden="true" />
        </button>
        <small id={hint} role="status">{failed ? 'Не удалось сохранить настройку SNAC.' :
            'Для Switch Online и Classic Mini выключи SNAC. Изменение вступит в силу при следующем запуске игры.'}</small>
    </div>;
}

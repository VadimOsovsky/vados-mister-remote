import { appStorage } from './sharedStorage';

const key = 'nes_snac';

export function readNesSnac() {
    try {
        return appStorage.getItem(key) === 'controllers';
    } catch {
        return false;
    }
}

export function writeNesSnac(enabled: boolean) {
    appStorage.setItem(key, enabled ? 'controllers' : 'off');
    if (readNesSnac() !== enabled) throw new Error('SNAC setting not saved');
}

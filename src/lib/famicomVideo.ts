import type { PlatformDef } from '../types';
import { appStorage } from './sharedStorage';

export type FamicomProfile = NonNullable<NonNullable<PlatformDef['mglConfig']>['famicomVideo']>;
const storageKeys = { rf: 'famicom_video', composite: 'av_famicom_video' };
const filters = { rf: 'RF', composite: 'Budget TV', rgb: 'Off' };

export function readFamicomVideo(profile: FamicomProfile) {
    try {
        if (appStorage.getItem(storageKeys[profile]) === 'rgb') return 'rgb';
    } catch {
        // Use the physical console's default if storage is unavailable.
    }
    return profile;
}

export function writeFamicomVideo(profile: FamicomProfile, mode: FamicomProfile | 'rgb') {
    appStorage.setItem(storageKeys[profile], mode === 'rgb' ? mode : profile);
}

export function famicomFilter(profile: FamicomProfile) {
    return filters[readFamicomVideo(profile)];
}

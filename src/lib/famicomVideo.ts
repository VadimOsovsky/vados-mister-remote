import { appStorage } from './sharedStorage';

const key = 'famicom_video';
export type FamicomVideo = 'rf' | 'rgb';

export function readFamicomVideo(): FamicomVideo {
    try {
        return appStorage.getItem(key) === 'rgb' ? 'rgb' : 'rf';
    } catch {
        // Launch with the console default when browser storage is unavailable.
        return 'rf';
    }
}

export function writeFamicomVideo(mode: FamicomVideo) {
    appStorage.setItem(key, mode);
}

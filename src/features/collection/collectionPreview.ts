import { PLATFORMS } from '../../constants';
import type { ConsoleKey } from '../../types';

export function getCollectionPreviewIds(consoleKey: ConsoleKey) {
    const platform = PLATFORMS[consoleKey].lbPlatform;
    if (platform === 'fds') return ['90335', '90377', '91920'];
    if (platform === 'ps1') return ['1006', '5632', '196'];
    return ['135', '121', '361', '123', '112', '113'];
}

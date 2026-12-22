import { PLATFORMS } from '../constants';
import { getRomMapping } from '../lib/storage';
import { readFamicomVideo, writeFamicomVideo, type FamicomProfile } from '../lib/famicomVideo';
import { getRecentGames, recordGameLaunch } from '../lib/recentGames';
import type { ConsoleKey } from '../types';
import type { WizzoApi } from './wizzoApi';
import { launchGameForPlatform } from './zaparooLauncher';
import { isRomPlaying } from './nowPlaying';
import { applyLaunchCheats, assertCheatLaunchTarget, CheatLaunchError, fetchCheats, NES_CHEAT_LIMIT, readCheatSelection } from './gameCheats';

export async function launchCollectionGame(api: WizzoApi, consoleKey: ConsoleKey, gameId: string, romPath: string) {
    const names = readCheatSelection(consoleKey, romPath);
    let previousRevision = '';
    if (names.length) {
        try {
            assertCheatLaunchTarget(api);
            const catalog = await fetchCheats(romPath);
            previousRevision = catalog.revision;
            if (!catalog.supported) throw new Error('Start MiSTer with Zaparoo Main or clear your selection in Cheats.');
            const selected = catalog.entries.filter(entry => names.includes(entry.id));
            if (selected.length !== names.length) throw new Error('The cheat archive changed. Clear your selection in Cheats.');
            if (selected.reduce((total, entry) => total + entry.codes, 0) > NES_CHEAT_LIMIT) {
                throw new Error('Select up to 32 NES codes in Cheats.');
            }
        } catch (error) {
            throw new CheatLaunchError(error instanceof Error ? error.message : 'Could not prepare cheats.');
        }
    }
    await launchGameForPlatform(PLATFORMS[consoleKey], romPath, api);
    recordGameLaunch(consoleKey, gameId, PLATFORMS[consoleKey].mglConfig?.famicomVideo ? romPath : undefined);
    if (names.length) {
        try {
            await applyLaunchCheats(romPath, names, previousRevision);
        } catch (error) {
            throw new CheatLaunchError(`Game launched. ${error instanceof Error ? error.message : 'Could not apply cheats.'}`);
        }
    }
}

// Zaparoo can report a previous cartridge for a generated MGL. Match the
// session start to Playroom's launch, then reuse the exact file it sent.
export async function switchFamicomVideo(api: WizzoApi, consoleKey: ConsoleKey, next: FamicomProfile | 'rgb') {
    const profile = PLATFORMS[consoleKey].mglConfig?.famicomVideo;
    if (!profile || (next !== profile && next !== 'rgb')) return;
    const previous = readFamicomVideo(profile);
    if (previous === next) return;
    const playing = await api.getPlaying(AbortSignal.timeout(4000));
    const recent = getRecentGames(consoleKey)[0];
    const path = recent && (recent.romPath ?? getRomMapping(recent.gameId, consoleKey));
    const mgl = playing.game?.toLowerCase().endsWith('.mgl');
    const matches = playing.core === 'NES' && recent && typeof path === 'string' && path && (mgl
        ? typeof playing.gameSessionTime === 'number' &&
            Math.abs(Date.now() - recent.launchedAt - playing.gameSessionTime * 1000) <= 10000 &&
            !(['famicom', 'av_famicom', 'fds', 'av_famicom_fds'] as const).some(key =>
                (getRecentGames(key)[0]?.launchedAt ?? 0) > recent.launchedAt)
        : isRomPlaying(playing, path, consoleKey));

    writeFamicomVideo(profile, next);
    if (readFamicomVideo(profile) !== next) throw new Error('Signal not saved');
    if (!matches || !path) return 'saved';
    try {
        await launchCollectionGame(api, consoleKey, recent.gameId, path);
        return 'restarted';
    } catch (error) {
        // A post-launch cheat error must not undo the already active signal.
        if (getRecentGames(consoleKey)[0]?.launchedAt === recent.launchedAt && readFamicomVideo(profile) === next)
            writeFamicomVideo(profile, previous);
        throw error;
    }
}

export async function loadCollectionSave(
    api: WizzoApi, consoleKey: ConsoleKey, gameId: string, slot: number, expectedRom?: string,
) {
    const romPath = expectedRom ?? getRomMapping(gameId, consoleKey);
    if (!romPath) throw new Error('No ROM mapping found, cannot auto-launch');
    const matchesGame = (playing: Awaited<ReturnType<WizzoApi['getPlaying']>>) =>
        isRomPlaying(playing, romPath, consoleKey);

    if (!matchesGame(await api.getPlaying())) {
        await launchCollectionGame(api, consoleKey, gameId, romPath);
        for (let attempt = 0; attempt < 30; attempt++) {
            await new Promise(resolve => setTimeout(resolve, 500));
            if (matchesGame(await api.getPlaying())) {
                await api.loadState(slot);
                return;
            }
        }
        throw new Error('Could not confirm the selected game is running');
    }
    await api.loadState(slot);
}

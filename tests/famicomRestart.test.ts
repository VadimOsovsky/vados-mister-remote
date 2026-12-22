import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { appStorage } from '../src/lib/sharedStorage';
import { recordGameLaunch } from '../src/lib/recentGames';
import { launchCollectionGame, switchFamicomVideo } from '../src/services/collectionLauncher';
import { WizzoApi } from '../src/services/wizzoApi';

const path = '/media/fat/games/NES/Super Mario Bros. (World).nes';

function setup(t: TestContext) {
    const values = new Map<string, string>();
    t.mock.method(appStorage, 'getItem', (key: string) => values.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key: string, value: string) => { values.set(key, value); });
    const api = new WizzoApi('mister');
    const playing = { core: 'NES', system: 'NES', systemName: 'NES', game: 'NES/123.mgl',
        gameName: '123', gameSessionTime: 1, romPath: '/media/fat/games/NES/Old.nes' };
    t.mock.method(api, 'getPlaying', async () => playing);
    const launches: string[] = [];
    const original = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')!;
    t.after(() => Object.defineProperty(globalThis, 'WebSocket', original));
    class Socket {
        onopen?: () => void;
        onmessage?: (event: { data: string }) => void;
        constructor() { queueMicrotask(() => this.onopen?.()); }
        send(data: string) {
            launches.push(JSON.parse(data).params.text.replaceAll('^"', '"'));
            const error = values.has('fail') ? { message: 'Rejected' } : undefined;
            this.onmessage?.({ data: JSON.stringify({ id: 1, result: null, error }) });
        }
        close() {}
    }
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: Socket });
    return { api, playing, launches, values };
}

for (const key of ['famicom', 'av_famicom', 'fds', 'av_famicom_fds'] as const) {
    test(key + ' relaunches the exact file with new video despite stale Zaparoo metadata', async t => {
        const { api, launches } = setup(t);
        const rom = key.endsWith('fds') ? '/media/fat/games/NES/test.fds' : path;
        await launchCollectionGame(api, key, '112', rom);
        await switchFamicomVideo(api, key, 'rgb');
        await switchFamicomVideo(api, key, 'rgb');
        await switchFamicomVideo(api, key, key.startsWith('av_') ? 'composite' : 'rf');
        assert.equal(launches.length, 3);
        assert.ok(launches[1].includes('Composite Filter" value="Off"'));
        assert.ok(launches[1].includes('path="' + rom + '"'));
        assert.equal(launches[0], launches[2]);
    });
}

test('a different session, console or core is never reset', async t => {
    const { api, launches, playing, values } = setup(t);
    recordGameLaunch('famicom', '112', path);
    await switchFamicomVideo(api, 'av_famicom', 'rgb');
    playing.gameSessionTime = 500;
    await switchFamicomVideo(api, 'famicom', 'rgb');
    playing.core = 'SNES';
    playing.gameSessionTime = 1;
    await switchFamicomVideo(api, 'famicom', 'rf');
    assert.equal(values.get('famicom_video'), 'rf');
    assert.equal(launches.length, 0);
});

test('failed restart restores the prior choice for retry', async t => {
    const { api, values } = setup(t);
    recordGameLaunch('famicom', '112', path);
    values.set('fail', '1');
    await assert.rejects(switchFamicomVideo(api, 'famicom', 'rgb'), /Rejected/);
    assert.equal(values.get('famicom_video'), 'rf');
});

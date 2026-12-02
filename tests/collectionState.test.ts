import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORMS } from '../src/constants';
import { gameResalePrice, useCollectionState, initializeCollectionState } from '../src/state/collectionState';
import {
    appStorage, confirmSharedStorageWrites, getSyncStatus, initializeSharedStorage, isSharedStorageReady, setSharedStorageOnline,
    subscribeToSync, subscribeToValues, syncSharedStorage,
} from '../src/lib/sharedStorage';
import { addCustomGame, getFavoriteIds, getGameSaveKey, getRomMapping, readActiveConsole, setFavorite } from '../src/lib/storage';
import { hasImageInRegions, loadCollectionGames, resolveImages } from '../src/services/launchbox';
import type { LaunchBoxGame } from '../src/types';

test('all supported consoles can be selected with a legacy inventory and wallet', async t => {
    let server = { revision: 1, values: {
        active_console: 'famicom',
        owned_consoles: '["nes_ntsc"]',
        wallet_balance: '30',
        wallet_game_coupons: '{"famicom":"available"}',
        collection_famicom: '["old-game"]',
        collection_n64: '["n64-game"]',
    } as Record<string, string> };
    const initialValues = server.values;
    const writes: typeof server[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
            const snapshot = JSON.parse(String(init.body)) as typeof server;
            writes.push(snapshot);
            server = { revision: server.revision + 1, values: snapshot.values };
        }
        return Response.json(server);
    });
    await initializeSharedStorage();
    const stop = initializeCollectionState();
    t.after(stop);
    const state = useCollectionState.getState;

    assert.equal(state().activeConsole, 'famicom');
    assert.deepEqual(state().collectionIds, ['old-game']);
    assert.equal(writes.length, 0);
    state().setActiveConsole('n64');
    assert.equal(state().activeConsole, 'n64');
    assert.deepEqual(state().collectionIds, ['n64-game']);
    assert.equal(await confirmSharedStorageWrites(), true);
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].values, { ...initialValues, active_console: 'n64' });

    assert.equal(state().purchaseGame('expensive-game', 55, '/expensive.n64'), false);
    assert.equal(writes.length, 1);
    assert.equal(state().balance, 30);

    setSharedStorageOnline(false);
    assert.equal(isSharedStorageReady(), false);
    appStorage.setItem('wallet_balance', '999');
    state().setActiveConsole('famicom');
    assert.equal(state().activeConsole, 'famicom');
    assert.deepEqual(state().collectionIds, ['old-game']);
    assert.equal(state().purchaseGame('offline', 0, '/offline.nes'), false);
    assert.equal(state().balance, 30);
    assert.equal(writes.length, 1);

    server = { revision: server.revision + 1, values: { ...server.values, wallet_balance: '25' } };
    setSharedStorageOnline(true);
    await syncSharedStorage();
    assert.equal(isSharedStorageReady(), true);
    assert.equal(state().balance, 25);
    assert.equal(readActiveConsole(), 'n64');

    state().setActiveConsole('famicom');
    const game: LaunchBoxGame = {
        id: 'resale-test', title: 'Resale test', year: '', genre: '', desc: '', developer: '',
        publisher: '', maxPlayers: '', rating: 5, ratingCount: 1, images: {},
    };
    assert.equal(state().purchaseGame(game.id, 9.99, '/resale.nes'), true);
    assert.equal(gameResalePrice(game), 38.5);
    assert.equal(state().sellGame('famicom', game, 6.99), false);
    assert.equal(state().sellGame('famicom', game, 38.5), true);
    assert.equal(state().sellGame('famicom', game, 38.5), false);
    assert.equal(state().balance, 53.51);
    assert.equal(getRomMapping(game.id, 'famicom'), '/resale.nes');
    assert.deepEqual(state().collectionIds, ['old-game']);
    assert.equal(await confirmSharedStorageWrites(), true);

    server = { revision: server.revision + 1, values: { ...server.values, active_console: 'unknown-console' } };
    await syncSharedStorage(true);
    assert.equal(readActiveConsole(), null);
    assert.equal(state().activeConsole, 'nes_ntsc');
});

test('PlayStation models share a catalog and keep PAL and standard collections separate', async t => {
    const crash: LaunchBoxGame = {
        id: '1006', title: 'Crash Bandicoot', year: '', genre: '', desc: '', developer: '',
        publisher: '', maxPlayers: '', rating: 0, ratingCount: 0,
        images: { 'North America': { front: 'usa.png' }, Europe: { front: 'europe.png' } },
    };
    const disc = '/media/fat/games/PSX/Crash Bandicoot (USA).chd';
    const palDisc = '/media/fat/games/PSX/Crash Bandicoot (Europe).chd';
    let server = { revision: 1, values: { wallet_balance: '30' } as Record<string, string> };
    const catalogRequests: string[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
        if (url.endsWith('/launchbox/ps1.json')) {
            catalogRequests.push(url);
            return Response.json([crash]);
        }
        assert.equal(url, '/api/playroom/state');
        if (init?.method === 'PUT') {
            const snapshot = JSON.parse(String(init.body)) as typeof server;
            server = { revision: server.revision + 1, values: snapshot.values };
        }
        return Response.json(server);
    });
    await initializeSharedStorage();
    t.after(initializeCollectionState());
    const state = useCollectionState.getState;

    state().setActiveConsole('psone');
    assert.equal(state().activeConsole, 'psone');
    assert.equal(state().purchaseGame(crash.id, 9.99, disc), true);
    assert.deepEqual(await loadCollectionGames('psone', state().collectionIds, { requireCatalog: true }), [crash]);

    state().setActiveConsole('ps1');
    assert.deepEqual(state().collectionIds, [crash.id]);
    assert.deepEqual(await loadCollectionGames('ps1', state().collectionIds, { requireCatalog: true }), [crash]);
    assert.equal(getRomMapping(crash.id, 'ps1'), disc);
    assert.equal(getGameSaveKey(crash.id, 'psone'), getGameSaveKey(crash.id, 'ps1'));
    assert.equal(state().purchaseGame(crash.id, 9.99, disc), false);
    state().setActiveConsole('psone_pal');
    assert.deepEqual(state().collectionIds, []);
    assert.equal(getRomMapping(crash.id, 'psone_pal'), null);
    assert.equal(state().purchaseGame(crash.id, 9.99, palDisc), true);

    state().setActiveConsole('ps1_pal');
    assert.deepEqual(await loadCollectionGames('ps1_pal', state().collectionIds, { requireCatalog: true }), [crash]);
    assert.equal(catalogRequests.length, 1);
    assert.equal(getRomMapping(crash.id, 'ps1_pal'), palDisc);
    assert.equal(getRomMapping(crash.id, 'ps1'), disc);
    assert.equal(getGameSaveKey(crash.id, 'psone_pal'), getGameSaveKey(crash.id, 'ps1_pal'));
    assert.notEqual(getGameSaveKey(crash.id, 'ps1_pal'), getGameSaveKey(crash.id, 'ps1'));
    assert.equal(state().balance, 10.02);

    const pal = PLATFORMS.ps1_pal;
    assert.equal(pal.showFullCatalog, false);
    assert.equal(resolveImages(crash, pal.imageRegions).front, 'europe.png');
    assert.equal(hasImageInRegions({ ...crash, images: { 'North America': { front: 'usa.png' } } }, pal.imageRegions), false);
    assert.equal(await confirmSharedStorageWrites(), true);
});

test('collection actions publish grouped writes and pick up remote changes', async t => {
    const base = { revision: 1, values: { wallet_balance: '100', owned_consoles: '["nes_ntsc","famicom"]', collection_famicom: '["another-game"]' } };
    let server: { revision: number; values: Record<string, string> } = base;
    const writes: typeof server[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
        if (init?.method !== 'PUT') return Response.json(server);
        const sent = JSON.parse(String(init.body)) as typeof server;
        writes.push(sent);
        if (sent.revision !== server.revision) return new Response(null, { status: 409 });
        server = { revision: server.revision + 1, values: sent.values };
        return Response.json(server);
    });

    const settled = () => new Promise<void>(resolve => {
        const unsubscribe = subscribeToSync(() => {
            if (getSyncStatus() === 'saving') return;
            unsubscribe();
            resolve();
        });
    });

    await initializeSharedStorage();
    const unsubscribe = initializeCollectionState();
    t.after(unsubscribe);
    const state = useCollectionState.getState;
    const key = state().activeConsole;

    // A second client has changed favorites since this client loaded the shared revision.
    const favoriteSettled = settled();
    setFavorite(key, 'remote-game', true);
    await favoriteSettled;
    const favoriteKey = Object.keys(server.values).find(name => name.startsWith('favorites_'));
    assert.ok(favoriteKey);
    server = { revision: server.revision + 1, values: { ...server.values, [favoriteKey]: '["new-remote-game"]' } };
    writes.length = 0;

    let changes = 0;
    const stop = subscribeToValues(() => { changes++; });
    t.after(stop);
    assert.equal(state().purchaseGame('zelda', 101, '/zelda.nes'), false);
    assert.equal(writes.length, 0);
    const purchaseSettled = settled();
    assert.equal(state().purchaseGame('zelda', 25, '/zelda.nes'), true);
    assert.equal(state().purchaseGame('zelda', 25, '/zelda.nes'), false);
    assert.equal(state().balance, 75);
    assert.equal(getRomMapping('zelda', key), '/zelda.nes');
    assert.deepEqual(state().collectionIds, ['zelda']);
    assert.equal(changes, 1);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].values.wallet_balance, '75');
    assert.match(writes[0].values.rom_mappings, /zelda/);
    assert.ok(Object.entries(writes[0].values).some(([name, value]) =>
        name.startsWith('collection_') && value === '["zelda"]'));
    const ids = state().collectionIds;
    await purchaseSettled;
    assert.equal(getSyncStatus(), 'saved');
    assert.equal(writes.length, 2);
    assert.equal(changes, 2);
    assert.deepEqual(state().favoriteIds, ['new-remote-game']);
    assert.strictEqual(state().collectionIds, ids);

    const completionSettled = settled();
    state().markAsBeaten('zelda', 'Zelda');
    const completionWrite = writes.at(-1)?.values;
    assert.equal(completionWrite?.wallet_balance, '150');
    assert.equal(completionWrite?.wallet_beaten_rewarded, '{"zelda":true}');
    assert.ok(Object.entries(completionWrite ?? {}).some(([name, value]) =>
        name.startsWith('beaten_') && value === '["zelda"]'));
    assert.deepEqual(state().completion, { title: 'Zelda', balance: 150 });
    state().unmarkAsBeaten('zelda');
    state().markAsBeaten('zelda', 'Zelda');
    assert.deepEqual(state().beatenIds, ['zelda']);
    assert.equal(state().balance, 150);
    await completionSettled;
    const freeSettled = settled();
    state().setEconomyDisabled(true);
    assert.equal(state().purchaseGame('mario', 999, '/mario.nes'), true);
    assert.equal(state().balance, 150);
    await freeSettled;

    state().setEconomyDisabled(false);
    assert.equal(await confirmSharedStorageWrites(), true);
    const remoteValues = { ...server.values, wallet_balance: '167.5', collection_famicom: '[]' };
    server = { revision: server.revision + 1, values: remoteValues };
    const conflictSettled = settled();
    const zelda: LaunchBoxGame = {
        id: 'zelda', title: 'Zelda', year: '', genre: '', desc: '', developer: '',
        publisher: '', maxPlayers: '', rating: 0, ratingCount: 0, images: {},
    };
    assert.equal(state().sellGame(key, zelda, 17.5), true);
    await conflictSettled;
    assert.equal(getSyncStatus(), 'conflict');
    assert.deepEqual(server.values, remoteValues);
    assert.deepEqual(state().favoriteIds, ['new-remote-game']);
    assert.deepEqual(getFavoriteIds(key), state().favoriteIds);
    const writeCount = writes.length;
    await syncSharedStorage();
    assert.equal(writes.length, writeCount);

    const custom: LaunchBoxGame = {
        id: 'custom-test', title: 'Custom test', year: '', genre: '', desc: '', developer: '',
        publisher: '', maxPlayers: '', rating: 0, ratingCount: 0, images: {},
    };
    addCustomGame(key, custom);
    assert.deepEqual(await loadCollectionGames(key, [custom.id], { requireCatalog: true }), [custom]);
});

test('collection route loader distinguishes unavailable catalog and missing ID', async t => {
    const catalog = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
    await assert.rejects(loadCollectionGames('nes_ntsc', ['existing-id'], { requireCatalog: true }));
    catalog.mock.mockImplementation(async () => Response.json([{ id: 'existing-id', title: 'Existing game' }]));
    assert.equal((await loadCollectionGames('nes_ntsc', ['existing-id'], { requireCatalog: true }))[0]?.id, 'existing-id');
    assert.deepEqual(await loadCollectionGames('nes_ntsc', ['unknown-id'], { requireCatalog: true }), []);
});

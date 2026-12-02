import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    confirmSharedStorageWrites, getSyncStatus, handleSharedStorageChange, initializeSharedStorage,
    setSharedStorageOnline, syncSharedStorage,
} from '../src/lib/sharedStorage';
import { getFavoriteIds } from '../src/lib/storage';
import { initializeCollectionState, useCollectionState } from '../src/state/collectionState';

test('favorites changed with MiSTer off survive a failed sync and merge with remote favorites', async t => {
    const stored: Record<string, string> = {};
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const storage = new Proxy(stored, {
        get(target, key, receiver) {
            if (key === 'getItem') return (name: string) => target[name] ?? null;
            if (key === 'setItem') return (name: string, value: string) => { target[name] = value; };
            if (key === 'removeItem') return (name: string) => { delete target[name]; };
            return Reflect.get(target, key, receiver);
        },
    });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    t.after(() => {
        if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
        else Reflect.deleteProperty(globalThis, 'localStorage');
    });

    let server = { revision: 1, values: {
        active_console: 'nes_ntsc',
        favorites_famicom: '["remove-me","keep-me"]',
    } as Record<string, string> };
    let writes = 0;
    let loseResponse = true;
    let undoInFlight = false;
    const state = useCollectionState.getState;
    t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
        if (init?.method !== 'PUT') return Response.json(server);
        const update = JSON.parse(String(init.body)) as typeof server;
        if (++writes === 1) {
            server = { revision: 2, values: { ...server.values, favorites_famicom: '["remove-me","keep-me","remote"]' } };
            return new Response(null, { status: 409 });
        }
        assert.equal(update.revision, server.revision);
        if (undoInFlight) {
            undoInFlight = false;
            state().toggleFavorite('quick-toggle');
        }
        server = { revision: server.revision + 1, values: update.values };
        if (loseResponse) throw new Error('Connection lost after write');
        return Response.json(server);
    });

    await initializeSharedStorage();
    t.after(initializeCollectionState());
    setSharedStorageOnline(false);
    state().setActiveConsole('av_famicom');
    state().toggleFavorite('remove-me');
    state().toggleFavorite('new-like');
    assert.equal(state().activeConsole, 'av_famicom');
    assert.deepEqual(state().favoriteIds, ['keep-me', 'new-like']);
    assert.equal(writes, 0);

    // Drop the in-memory cache to verify another session can read the queued changes.
    handleSharedStorageChange(null);
    assert.deepEqual(getFavoriteIds('famicom'), ['keep-me', 'new-like']);

    setSharedStorageOnline(true);
    await syncSharedStorage();
    assert.equal(getSyncStatus(), 'offline');
    assert.equal(Object.keys(stored).filter(key => key.includes(':favorite:')).length, 2);

    loseResponse = false;
    await syncSharedStorage();
    assert.equal(getSyncStatus(), 'saved');
    assert.equal(writes, 2);
    assert.equal(server.values.favorites_famicom, '["keep-me","remote","new-like"]');
    assert.deepEqual(getFavoriteIds('av_famicom'), ['keep-me', 'remote', 'new-like']);
    assert.equal(Object.keys(stored).filter(key => key.includes(':favorite:')).length, 0);

    state().setActiveConsole('av_famicom');
    assert.equal(await confirmSharedStorageWrites(), true);
    undoInFlight = true;
    state().toggleFavorite('quick-toggle');
    assert.equal(await confirmSharedStorageWrites(), true);
    assert.deepEqual(state().favoriteIds, ['keep-me', 'remote', 'new-like']);
    assert.equal(server.values.favorites_famicom, '["keep-me","remote","new-like"]');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appStorage } from '../src/lib/sharedStorage';
import { readCollectionGameCache, writeCollectionGameCache } from '../src/lib/collectionGameCache';
import { loadCollectionGames } from '../src/services/launchbox';

test('Lost Levels survives custom removal on Pages and appears once on both Famicom shelves', async t => {
    const id = '900000001';
    const ids = ['140', id];
    t.mock.method(globalThis, 'fetch', async () => Response.json([{ id: '140', title: 'Super Mario Bros.' }]));
    let custom = JSON.stringify([{ id, title: 'Duplicate' }]);
    t.mock.method(appStorage, 'getItem', (key: string) => key === 'custom_games_famicom' ? custom : null);
    for (const key of ['famicom', 'av_famicom'] as const) {
        const games = await loadCollectionGames(key, ids, { requireCatalog: true });
        assert.deepEqual(games.map(game => game.id), ids);
        assert.equal(games[1].title, 'Super Mario Bros.: The Lost Levels');
        writeCollectionGameCache(key, [...games, games[1]]);
        assert.deepEqual(readCollectionGameCache(key, ids), games);
        custom = '[]';
    }
});

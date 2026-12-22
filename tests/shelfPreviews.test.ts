import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { initializeSharedStorage, confirmSharedStorageWrites, setSharedStorageOnline } from '../src/lib/sharedStorage';
import { refreshShelfPreviews } from '../src/lib/gameArtwork';
import { beginPreviewVisit, cachedPreview, previewProxy, queueGamePreviews, queuePreview, shelfSources } from '../src/services/shelfPreviews';
import type { LaunchBoxGame } from '../src/types';

const game = { images: { Japan: { front: 'front.jpg' }, World: { media: 'cart.png' } } } as LaunchBoxGame;
const regions = ['Japan'];
const path = (letter: string) => '/api/playroom/artwork/' + letter.repeat(64) + '.webp';
const front = 'https://images.launchbox-app.com/front.jpg';
const cart = 'https://images.launchbox-app.com/cart.png';
const localized = 'https://mister-remote-assets.s3.cloud.ru/nes/test/cart_ru.png';

test('only public catalog and bucket URLs are sent to the resizer', () => {
    for (const url of [front, cart, localized]) {
        const proxy = new URL(previewProxy(url)!);
        assert.equal(proxy.hostname, 'wsrv.nl');
        assert.equal(proxy.searchParams.get('url'), url);
        assert.equal(proxy.searchParams.get('output'), 'webp');
    }
    for (const url of [localized + '?signature=secret', 'https://example.com/image.jpg',
        'https://private@images.launchbox-app.com/image.jpg', path('a'), 'data:image/png;base64,abc']) {
        assert.equal(previewProxy(url), undefined);
    }
});

test('shelf follows language and region, keeps original fallbacks and skips explicit local thumbnails', () => {
    const overrides = { cartridgePreviewUrl: path('a'), artworkByLanguage: { Русский: { cartridgeUrl: localized } } };
    const ru = shelfSources(game, regions, overrides, 'Русский', 'cartridgeUrl');
    assert.equal(ru.source, localized);
    assert.deepEqual(ru.sources, [previewProxy(localized), localized, path('a'), cart]);
    const original = shelfSources(game, regions, overrides, 'original', 'cartridgeUrl');
    assert.equal(original.source, undefined);
    assert.equal(original.ready, path('a'));
    assert.equal(shelfSources(game, regions, {}, 'original', 'cartridgeUrl').source, cart);
    assert.equal(shelfSources(game, regions, {}, 'original', 'boxFrontUrl').source, front);
});

test('replacing a full image retires only its unchanged local preview', () => {
    const old = { boxFrontUrl: front, boxFrontPreviewUrl: path('a'), artworkByLanguage: {
        Русский: { cartridgeUrl: localized, cartridgePreviewUrl: path('b') },
    } };
    const next = structuredClone(old);
    next.boxFrontUrl = 'https://example.com/new.jpg';
    next.artworkByLanguage.Русский.cartridgeUrl = cart;
    next.artworkByLanguage.Русский.cartridgePreviewUrl = path('c');
    refreshShelfPreviews(next, old);
    assert.equal(next.boxFrontPreviewUrl, undefined);
    assert.equal(next.artworkByLanguage.Русский.cartridgePreviewUrl, path('c'));
    assert.equal(old.boxFrontPreviewUrl, path('a'));
});

test('automatic previews deduplicate jobs, persist across reloads and isolate failures and stale responses', async t => {
    let state = { revision: 1, values: { collection_famicom: '["1"]' } as Record<string, string> };
    const requests: string[] = [];
    const visits: string[] = [];
    const pending = new Map<string, (response: Response) => void>();
    t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
        if (url === '/api/playroom/state') {
            if (init?.method === 'PUT') state = { revision: state.revision + 1, values: JSON.parse(String(init.body)).values };
            return Response.json(state);
        }
        if (url === '/api/playroom/artwork') {
            assert.equal(init?.method, 'POST');
            return Response.json({ path: path(await (init.body as Blob).text()) });
        }
        assert.equal(init?.cache, 'no-cache');
        const original = new URL(new URL(url).searchParams.get('url')!);
        visits.push(original.searchParams.get('visit')!);
        const source = original.origin + original.pathname;
        requests.push(source);
        return new Promise<Response>(resolve => pending.set(source, resolve));
    });
    const finish = async (source: string, id: string) => {
        pending.get(source)!(new Response(id, { headers: { 'Content-Type': 'image/webp' } }));
        await setImmediate();
    };
    await initializeSharedStorage();
    const artwork = { artworkByLanguage: { Русский: { cartridgeUrl: localized } } };
    queueGamePreviews(game, regions, artwork);
    queueGamePreviews(game, regions, artwork);
    assert.deepEqual(requests, [front, cart]);
    await finish(cart, 'b');
    assert.deepEqual(requests, [front, cart, localized]);
    await finish(localized, 'c');
    await finish(front, 'a');
    assert.equal(await confirmSharedStorageWrites(), true);
    await initializeSharedStorage();
    assert.equal(cachedPreview(front), path('a'));
    assert.equal(cachedPreview(cart), path('b'));
    assert.equal(cachedPreview(localized), path('c'));
    assert.equal(cachedPreview(localized + '2'), undefined);
    assert.equal(state.values.collection_famicom, '["1"]');
    queueGamePreviews(game, regions, artwork);
    const broken = front + '2';
    queuePreview(broken);
    pending.get(broken)!(new Response(null, { status: 503 }));
    await setImmediate();
    queuePreview(broken);
    assert.equal(cachedPreview(broken), undefined);
    beginPreviewVisit();
    queuePreview(front);
    queuePreview(front);
    queuePreview(cart);
    assert.equal(cachedPreview(front), path('a'));
    assert.ok(visits[0] && visits[4] && visits[0] !== visits[4]);
    pending.get(cart)!(new Response(null, { status: 503 }));
    await finish(front, 'd');
    queuePreview(front);
    assert.equal(await confirmSharedStorageWrites(), true);
    await initializeSharedStorage();
    assert.equal(cachedPreview(front), path('d'));
    assert.equal(cachedPreview(cart), path('b'));
    beginPreviewVisit();
    queuePreview(front);
    beginPreviewVisit();
    queuePreview(front);
    await finish(front, 'e');
    assert.equal(cachedPreview(front), path('d'));
    await finish(front, 'f');
    assert.equal(cachedPreview(front), path('f'));
    await confirmSharedStorageWrites();
    setSharedStorageOnline(false);
    queuePreview(front + '3');
    assert.deepEqual(requests, [front, cart, localized, broken, front, cart, front, front]);
});

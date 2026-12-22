import { resolveObjectURL } from 'node:buffer';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { refreshShelfPreviews } from '../src/lib/gameArtwork';
import { beginPreviewVisit, shelfImages, restorePreview, previewProxy, queueGamePreviews, queuePreview, shelfSources } from '../src/services/shelfPreviews';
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

test('hero thumbnails exclude full box and cartridge files even as fallbacks', () => {
    const root = 'https://mister-remote-assets.s3.cloud.ru/nes/test/';
    const small = root + 'test_box_front_ru_s.jpg';
    const full = root + 'test_box_front_ru_l.jpg';
    const overrides = { artworkByLanguage: { Русский: {
        boxFrontUrl: full, boxFrontPreviewUrl: small, cartridgeUrl: localized,
    } } };
    const box = shelfSources(game, regions, overrides, 'Русский', 'boxFrontUrl');
    const media = shelfSources(game, regions, overrides, 'Русский', 'cartridgeUrl');
    assert.deepEqual(box.thumbnails, [previewProxy(small), small]);
    assert.deepEqual(media.thumbnails, [previewProxy(localized)]);
    assert.ok(box.sources.includes(full));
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

test('shelf refreshes on device without uploads or state writes', async t => {
    const decoded: string[] = [];
    Object.defineProperty(globalThis, 'Image', { configurable: true, value: class {
        src = '';
        async decode() { decoded.push(this.src); }
    } });
    t.after(() => Reflect.deleteProperty(globalThis, 'Image'));
    const requests: string[] = [];
    const visits: string[] = [];
    const pending = new Map<string, (response: Response) => void>();
    const webp = (id: string) => new Response(id, { headers: { 'Content-Type': 'image/webp' } });
    t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
        if (url.startsWith('/api/') || init?.method) requests.push(url);
        assert.equal(init?.cache, 'no-cache');
        const original = new URL(new URL(url).searchParams.get('url')!);
        visits.push(original.searchParams.get('visit')!);
        const source = original.origin + original.pathname;
        requests.push(source);
        return new Promise<Response>(resolve => pending.set(source, resolve));
    });
    const cached = (source: string) => resolveObjectURL(shelfImages.getState()[source]!)?.text();
    const finish = async (source: string, id: string) => {
        pending.get(source)!(webp(id));
        await setImmediate();
    };
    const artwork = { artworkByLanguage: { Русский: { cartridgeUrl: localized } } };
    queueGamePreviews(game, regions, artwork);
    queueGamePreviews(game, regions, artwork);
    await setImmediate();
    assert.deepEqual(requests, [front, cart]);
    await finish(cart, 'b');
    await finish(localized, 'c');
    await finish(front, 'a');
    assert.equal(await cached(front), 'a');
    assert.equal(await cached(cart), 'b');
    assert.equal(await cached(localized), 'c');
    // Remount the collection without starting a new app visit.
    const url = shelfImages.getState()[front]!;
    await restorePreview(front);
    queuePreview(front);
    assert.equal(shelfImages.getState()[front], url);
    assert.equal(decoded.length, 3);
    beginPreviewVisit();
    queuePreview(front);
    queuePreview(front);
    queuePreview(cart);
    await setImmediate();
    assert.ok(visits[0] && visits[3] && visits[0] !== visits[3]);
    pending.get(cart)!(new Response(null, { status: 503 }));
    await finish(front, 'd');
    queuePreview(front);
    assert.equal(await cached(front), 'd');
    assert.equal(resolveObjectURL(url), undefined);
    assert.equal(await cached(cart), 'b');
    beginPreviewVisit();
    queuePreview(front);
    await setImmediate();
    beginPreviewVisit();
    queuePreview(front);
    await finish(front, 'e');
    assert.equal(await cached(front), 'd');
    await finish(front, 'f');
    assert.equal(await cached(front), 'f');
    assert.deepEqual(requests, [front, cart, localized, front, cart, front, front]);
});

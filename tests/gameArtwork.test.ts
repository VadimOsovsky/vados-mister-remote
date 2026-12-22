import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanGameOverrides, getCoverSources, resolveGameArtwork, resolveGameManualUrl } from '../src/lib/gameArtwork';
import { getDisplayGameOverrides } from '../src/lib/storage';
import { appStorage } from '../src/lib/sharedStorage';
import { collectionCoverUrl } from '../src/services/coverUploads';
import type { GameOverrides } from '../src/types';

test('side and top scans are stored separately and inherit language overrides independently', () => {
    const artwork = cleanGameOverrides({
        boxSpineUrl: ' side.jpg ', boxTopUrl: 'top.jpg', boxTopPreviewUrl: 'top-small.jpg',
        artworkByLanguage: { Japanese: { boxTopUrl: 'jp-top.jpg', boxSpinePreviewUrl: 'jp-side-small.jpg' } },
    });
    assert.equal(resolveGameArtwork(artwork, 'Japanese').boxSpineUrl, 'side.jpg');
    assert.deepEqual(getCoverSources(artwork, 'Japanese', 'boxTopUrl', 'preview', ['catalog-top.jpg']),
        ['jp-top.jpg', 'top-small.jpg', 'top.jpg', 'catalog-top.jpg']);
    assert.deepEqual(getCoverSources(artwork, 'Japanese', 'boxSpineUrl', 'preview', ['catalog-side.jpg']),
        ['jp-side-small.jpg', 'side.jpg', 'catalog-side.jpg']);
    assert.deepEqual(getCoverSources({ boxSpineUrl: 'side.jpg' }, 'original', 'boxTopUrl', 'preview'), []);
});

test('S3 back thumbnails are skipped while full back covers and front thumbnails still work', () => {
    const root = 'https://mister-remote-assets.s3.cloud.ru/nes/smb1/';
    const original = 'https://s3.cloud.ru/mister-remote-assets/nes/smb1/smb1_box_back_s.png';
    const full = root + 'smb1_box_back_ru_l.jpg';
    const front = root + 'smb1_box_front_ru_s.jpg';
    const artwork: GameOverrides = {
        boxBackUrl: original,
        boxBackPreviewUrl: original,
        boxFrontPreviewUrl: front,
        artworkByLanguage: { 'Русский': { boxBackUrl: full, boxBackPreviewUrl: root + 'smb1_box_back_ru_s.jpg' } },
    };
    assert.deepEqual(getCoverSources(artwork, 'Русский', 'boxBackUrl', 'preview'), [full]);
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxBackUrl', 'full', ['/launchbox.jpg']), [original.replace('_s.', '_l.'), '/launchbox.jpg']);
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxFrontUrl', 'preview'), [front]);
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxFrontUrl', 'full'), [front.replace('_s.', '_l.')]);
    assert.deepEqual(getCoverSources({ boxFrontUrl: front }, 'original', 'boxFrontUrl', 'full', ['/catalog.jpg']), [front.replace('_s.', '_l.'), '/catalog.jpg']);
});

const original: GameOverrides = {
    title: 'Cats', boxFrontUrl: '/original-front.jpg', boxBackUrl: '/original-back.jpg',
    cartridgeUrl: '/original-cart.jpg', manualPhotoUrl: '/original-manual.jpg', manualUrl: 'https://example.org/original.pdf',
    artworkByLanguage: {
        English: { boxFrontUrl: '/english.jpg', manualUrl: 'https://example.org/english.pdf' },
        'Русский': { cartridgeUrl: '/russian-cart.jpg', manualPhotoUrl: '   ' },
    },
};

test('translated artwork falls back to originals for each missing field', () => {
    assert.deepEqual(resolveGameArtwork(original, 'English'), {
        boxFrontUrl: '/english.jpg', boxBackUrl: '/original-back.jpg', cartridgeUrl: '/original-cart.jpg',
        manualPhotoUrl: '/original-manual.jpg', manualUrl: 'https://example.org/english.pdf',
    });
    assert.equal(resolveGameArtwork(original, 'Русский').cartridgeUrl, '/russian-cart.jpg');
    assert.equal(resolveGameArtwork(original, 'Русский').manualPhotoUrl, '/original-manual.jpg');
});

test('original and unconfigured languages preserve the original materials', () => {
    for (const language of ['original', 'Deutsch']) assert.equal(resolveGameArtwork(original, language).boxFrontUrl, '/original-front.jpg');
    assert.equal(resolveGameArtwork({}).boxFrontUrl, undefined);
});

test('saving edits preserves all languages and omits empty language sets', () => {
    const draft = { ...original, artworkByLanguage: { ...original.artworkByLanguage, Deutsch: { boxFrontUrl: '  ' } } };
    const cleaned = cleanGameOverrides(draft, { title: 'Cats', boxFrontUrl: '/original-front.jpg' });
    assert.equal(cleaned.title, undefined);
    assert.equal(cleaned.boxFrontUrl, undefined);
    assert.deepEqual(cleaned.artworkByLanguage, {
        English: original.artworkByLanguage!.English, 'Русский': { cartridgeUrl: '/russian-cart.jpg' },
    });
    assert.equal(draft.artworkByLanguage['Русский'].manualPhotoUrl, '   ', 'draft is not mutated');
});

test('clearing the last translated image restores the original and removes the empty set', () => {
    const cleaned = cleanGameOverrides({ ...original, artworkByLanguage: { English: { boxFrontUrl: '' } } });
    assert.equal(cleaned.artworkByLanguage, undefined);
    assert.equal(resolveGameArtwork(cleaned, 'English').boxFrontUrl, '/original-front.jpg');
});

test('legacy original overrides round-trip without migration', () => {
    const legacy = { title: 'Cats', cartridgeUrl: '/cart.jpg', manualUrl: 'https://example.org/manual.pdf' };
    assert.deepEqual(cleanGameOverrides(legacy), legacy);
});

test('front and back covers prefer the requested version and fall back within the selected language', () => {
    const artwork: GameOverrides = {
        boxFrontUrl: '/front.webp', boxFrontPreviewUrl: '/front-small.webp', boxBackPreviewUrl: '/back-small.webp',
        artworkByLanguage: { English: { boxFrontPreviewUrl: '/english-small.webp', boxBackUrl: '/english-back.webp' } },
    };
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxFrontUrl', 'preview'), ['/front-small.webp', '/front.webp']);
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxFrontUrl', 'full'), ['/front.webp']);
    assert.deepEqual(getCoverSources(artwork, 'original', 'boxBackUrl', 'full'), []);
    assert.deepEqual(getCoverSources(artwork, 'English', 'boxFrontUrl', 'full', ['/front.webp', '/catalog.webp']),
        ['/front.webp', '/catalog.webp']);
    assert.deepEqual(getCoverSources(artwork, 'English', 'boxBackUrl', 'preview'), ['/english-back.webp', '/back-small.webp']);
    assert.deepEqual(cleanGameOverrides(artwork), artwork);
});

test('cartridge thumbnails stay with their language and fullscreen prefers the original file', () => {
    const artwork = {
        ...original, cartridgePreviewUrl: '/small.webp',
        artworkByLanguage: { Русский: { cartridgeUrl: '/ru.png', cartridgePreviewUrl: '/ru-small.webp' } },
    };
    assert.deepEqual(getCoverSources(artwork, 'Русский', 'cartridgeUrl', 'preview'),
        ['/ru-small.webp', '/ru.png', '/small.webp', '/original-cart.jpg']);
    assert.equal(getCoverSources(artwork, 'Русский', 'cartridgeUrl', 'full')[0], '/ru.png');
    assert.equal(getCoverSources(original, 'Русский', 'cartridgeUrl', 'preview')[0], '/russian-cart.jpg');
    assert.deepEqual(cleanGameOverrides(artwork), artwork);
});

test('collection previews mark external images without changing the signed network request', () => {
    const upload = '/api/playroom/artwork/' + 'a'.repeat(64) + '.webp';
    assert.equal(collectionCoverUrl(upload), upload + '?collection-cover=1');
    const signedLink = 'https://example.org/cover.webp?signature=abc';
    const marked = collectionCoverUrl(signedLink);
    assert.equal(marked, signedLink + '#collection-cover');
    assert.equal(collectionCoverUrl(marked), marked);
    assert.equal(marked.split('#')[0], signedLink);
    assert.equal(collectionCoverUrl('data:image/png;base64,abc'), 'data:image/png;base64,abc');
    assert.equal(collectionCoverUrl('https://example.org/art.svg#front'), 'https://example.org/art.svg#front');
});

test('web manual is saved once for the game alongside independent localized PDFs', () => {
    const cleaned = cleanGameOverrides({ ...original, webManualUrl: '  https://example.org/nes/mario/  ' });
    assert.equal(cleaned.webManualUrl, 'https://example.org/nes/mario/');
    assert.equal(cleaned.manualUrl, original.manualUrl);
    assert.equal(cleaned.artworkByLanguage?.English.manualUrl, original.artworkByLanguage?.English.manualUrl);
    assert.equal(cleanGameOverrides({ ...cleaned, webManualUrl: '' }).webManualUrl, undefined);
});

test('manual links prefer the translated document, then the web manual, then the original document', () => {
    const webManualUrl = 'https://example.org/nes/mario/';
    const overrides = { ...original, webManualUrl };

    assert.equal(resolveGameManualUrl(overrides, 'English'), original.artworkByLanguage!.English.manualUrl);
    assert.equal(resolveGameManualUrl(overrides, 'Русский'), webManualUrl);
    assert.equal(resolveGameManualUrl({ manualUrl: original.manualUrl, webManualUrl }, 'Русский'), webManualUrl);
    assert.equal(resolveGameManualUrl({ ...overrides, webManualUrl: '  ' }, 'Русский'), original.manualUrl);
    assert.equal(resolveGameManualUrl(overrides, 'original'), original.manualUrl);
    assert.equal(resolveGameManualUrl({ webManualUrl }, 'original'), webManualUrl);
    assert.equal(resolveGameManualUrl({}), undefined);
});

test('collection artwork follows selected ROM language while keeping other fields original', t => {
    t.mock.method(appStorage, 'getItem', key => key.startsWith('game_overrides_') ? JSON.stringify(original)
        : key.startsWith('game_rom_versions_') ? JSON.stringify({ selected: '/English.nes', translations: [{ language: 'English', path: '/English.nes' }] }) : null);
    const displayed = getDisplayGameOverrides('cats', 'famicom');
    assert.equal(displayed.boxFrontUrl, '/english.jpg');
    assert.equal(displayed.cartridgeUrl, '/original-cart.jpg');
    assert.equal(displayed.title, 'Cats');
});

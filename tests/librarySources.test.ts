import assert from 'node:assert/strict';
import test from 'node:test';
import { librarySources, manualSources } from '../src/features/game-sheet/librarySources';

test('a failed translated scan falls back to the original and skips duplicate URLs', () => {
    const scans = manualSources({
        manualPhotoUrl: '/original.jpg',
        artworkByLanguage: { English: { manualPhotoUrl: ' /english.jpg ' } },
    }, 'English', '/original.jpg');
    assert.deepEqual(scans, ['/english.jpg', '/original.jpg']);
    assert.deepEqual(librarySources(scans, ['/english.jpg']), {
        src: '/original.jpg', fullSources: ['/original.jpg'],
    });
});

test('missing and exhausted library images have no gallery entry', () => {
    const missing = { src: undefined, fullSources: [] };
    assert.deepEqual(librarySources([], []), missing);
    assert.deepEqual(librarySources(['a', 'b'], ['a', 'b']), missing);
});

test('library and viewer share the same working full-size sources', () => {
    assert.deepEqual(librarySources(['bad', 'translated', 'original'], ['bad']), {
        src: 'translated', fullSources: ['translated', 'original'],
    });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { librarySources, manualSources } from '../src/features/game-sheet/librarySources';

test('a failed translated scan falls back to the original and skips duplicate URLs', () => {
    const scans = manualSources({
        manualPhotoUrl: '/original.jpg',
        artworkByLanguage: { English: { manualPhotoUrl: ' /english.jpg ' } },
    }, 'English', '/original.jpg');
    assert.deepEqual(scans, ['/english.jpg', '/original.jpg']);
    assert.deepEqual(librarySources(scans, scans, ['/english.jpg']), {
        src: '/original.jpg', fullSources: ['/original.jpg'],
    });
});

test('missing and exhausted library images have no gallery entry', () => {
    const missing = { src: undefined, fullSources: [] };
    assert.deepEqual(librarySources([], [], []), missing);
    assert.deepEqual(librarySources(['a', 'b'], ['original'], ['a', 'b']), missing);
});

test('library keeps a working preview as the last gallery fallback', () => {
    assert.deepEqual(librarySources(['bad', 'preview'], ['original'], ['bad']), {
        src: 'preview', fullSources: ['original', 'preview'],
    });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { libraryDimensions } from '../src/features/game-sheet/libraryDimensions';

test('library uses one scale for the NES cartridge and manual', () => {
    const sizes = libraryDimensions('nes_ntsc');
    assert.equal(sizes.cartridge?.height, `${13400 / 179}%`);
    assert.equal(sizes.manual?.width, `${12400 / 179}%`);
    assert.deepEqual(libraryDimensions('nes_pal'), sizes);
});

test('both Famicom models preserve the height of different shells at a common width', () => {
    for (const key of ['famicom', 'av_famicom'] as const) {
        assert.deepEqual(libraryDimensions(key).cartridge, { width: `${10800 / 129}%`, height: 'auto' });
    }
});

test('landscape, portrait and disc editions use their respective box sizes', () => {
    assert.equal(libraryDimensions('snes_us').cartridge?.width, `${12800 / 180}%`);
    assert.equal(libraryDimensions('super_famicom').cartridge?.width, `${12800 / 191}%`);
    assert.equal(libraryDimensions('psone_pal').cartridge?.height, `${12000 / 142}%`);
});

test('unknown manual or box dimensions use 80% without resizing the media', () => {
    const fallback = { width: '80%', height: '80%' };
    assert.deepEqual(libraryDimensions('fds').manual, fallback);
    assert.equal(libraryDimensions('fds').cartridge?.height, `${8950 / 98}%`);
    assert.deepEqual(libraryDimensions('dendy').manual, fallback);
    assert.equal(libraryDimensions('dendy').cartridge, undefined);
});

test('Famicom booklet scale follows the scan proportions regardless of resolution', () => {
    const manual = (ratio: number) => libraryDimensions('famicom', 'other', ratio).manual;
    assert.equal(manual(1050 / 620)?.width, `${10500 / 129}%`);
    assert.equal(manual(100 / 65)?.width, `${10000 / 129}%`);
    assert.equal(manual(399 / 512)?.height, `${11050 / 129}%`);
    assert.deepEqual(manual(399 / 512), manual(798 / 1024));
    assert.equal(manual(1)?.height, `${8800 / 129}%`);
    assert.deepEqual(manual(NaN), manual(0));
});

test('game-specific manual dimensions apply only within the matching console profile', () => {
    assert.equal(libraryDimensions('av_famicom', '112').manual?.height, `${11050 / 129}%`);
    assert.equal(libraryDimensions('nes_ntsc', '112').manual?.height, `${12400 / 179}%`);
    assert.equal(libraryDimensions('fds', '112', 1).manual.height, '80%');
});

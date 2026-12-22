import assert from 'node:assert/strict';
import test from 'node:test';
import { nextShelfView, shelfBoxSize, spineFile } from '../src/features/collection/shelfView';

test('boxes start at library dimensions and preserve mixed scan orientations', () => {
    assert.equal(shelfBoxSize('nes_ntsc').height, 179);
    assert.equal(shelfBoxSize('famicom').height, 88);
    const horizontal = shelfBoxSize('famicom', 512 / 351, 241 / 1132);
    assert.equal(horizontal.width, 129);
    assert.equal(horizontal.height, 129 * 351 / 512);
    assert.equal(horizontal.depth, horizontal.height * (241 / 1132));
    const vertical = shelfBoxSize('av_famicom', 512 / 731, 1080 / 149);
    assert.equal(vertical.height, 129);
    assert.ok(Math.abs(vertical.width - 129 * 512 / 731) < 1e-8);
    assert.ok(Math.abs(vertical.depth - 129 * 149 / 1080) < 1e-8);
});

test('Famicom edges give the same shelf geometry before and after the cover loads', () => {
    for (const [front, side, top] of [[414 / 600, 84 / 600, 414 / 84], [600 / 414, 84 / 414, 84 / 600]]) {
        const early = shelfBoxSize('famicom', undefined, side, top);
        const loaded = shelfBoxSize('famicom', front, side, top);
        assert.equal(early.standOnEnd, front > 1);
        for (const key of ['width', 'height', 'depth'] as const) {
            assert.ok(Math.abs(early[key] - loaded[key]) < 1e-8);
        }
        assert.ok(Math.abs(early.depth - 129 * .14) < 1e-8);
        assert.equal(shelfBoxSize('famicom', undefined, side).depth, 129 * .14);
        assert.equal(shelfBoxSize('famicom', undefined, undefined, top).depth, 129 * .14);
    }
});

test('only landscape Famicom boxes stand on the short end', () => {
    assert.equal(shelfBoxSize('famicom', 1.46).standOnEnd, true);
    assert.equal(shelfBoxSize('av_famicom', 1.46).standOnEnd, true);
    assert.equal(shelfBoxSize('famicom', .71).standOnEnd, false);
    assert.equal(shelfBoxSize('snes_us', 1.46).standOnEnd, false);
    assert.equal(shelfBoxSize('fds', 1.46).standOnEnd, false);
});
import type { LaunchBoxGame } from '../src/types';

test('the collection view cycles through media and spines back to boxes', () => {
    assert.equal(nextShelfView('boxes'), 'media');
    assert.equal(nextShelfView('media'), 'spines');
    assert.equal(nextShelfView('spines'), 'boxes');
});

test('spines respect the console region order, then use an available scan', () => {
    const game = { images: {
        Japan: { spine: 'jp.jpg' },
        Europe: { front: 'cover.jpg' },
        World: { spine: 'world.jpg' },
    } } as LaunchBoxGame;
    assert.equal(spineFile(game, ['Europe', 'World']), 'world.jpg');
    assert.equal(spineFile(game, ['Europe']), 'jp.jpg');
    assert.equal(spineFile({ ...game, images: {} }, ['World']), undefined);
    assert.equal(spineFile(game, ['Japan'], 'top'), undefined);
    assert.equal(spineFile({ ...game, images: { Japan: { top: 'jp-top.jpg' } } }, ['Japan'], 'top'), 'jp-top.jpg');
    assert.equal(shelfBoxSize('famicom', 1.5, undefined, 6).depth, 21.5);
});

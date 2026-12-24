import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONSOLE_KEYS, PLATFORMS } from '../src/constants';

test('only consoles sharing the NTSC NES configuration offer RGB and AV', () => {
    assert.deepEqual(CONSOLE_KEYS.filter(key => PLATFORMS[key].settings?.includes('nesVideo')).sort(),
        ['av_famicom', 'av_famicom_fds', 'famicom', 'fds', 'nes_ntsc']);
});

test('settings are optional, unique and independent of control buttons', () => {
    for (const key of CONSOLE_KEYS) {
        const settings = PLATFORMS[key].settings ?? [];
        assert.equal(new Set(settings).size, settings.length, key);
    }
    assert.ok(PLATFORMS.nes_pal.controls?.length);
    assert.ok(!PLATFORMS.snes_us.settings?.length);
});

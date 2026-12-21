import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORMS } from '../src/constants';
import { appStorage } from '../src/lib/sharedStorage';
import { buildMglXml } from '../src/services/zaparooLauncher';

test('Famicom and FDS request RF by default and RGB on demand without replacing NES identity', t => {
    let choice: string | null = null;
    t.mock.method(appStorage, 'getItem', (key: string) => {
        assert.equal(key, 'famicom_video');
        return choice;
    });
    for (const key of ['famicom', 'fds'] as const) {
        const profile = PLATFORMS[key].mglConfig!;
        for (choice of [null, 'rf', 'rgb', 'invalid']) {
            const xml = buildMglXml(profile, '/NES/A & B.nes');
            assert.ok(xml.includes('<rbf>_Console/NES</rbf>'));
            assert.ok(xml.includes('<option name="System Type" value="NTSC"/>'));
            assert.ok(xml.includes('<option name="Composite Filter" value="' + (choice === 'rgb' ? 'Off' : 'RF') + '"/>'));
            assert.ok(xml.includes('path="/NES/A &amp; B.nes"'));
            assert.ok(xml.includes('type="f" index="0"'));
            assert.ok(!xml.includes('setname'));
        }
        assert.ok(!buildMglXml(profile).includes('<file'));
    }
    for (const key of ['nes_ntsc','av_famicom','av_famicom_fds','nes_pal','dendy'] as const)
        assert.ok(!buildMglXml(PLATFORMS[key].mglConfig!, 'game').includes('Composite Filter'));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORMS } from '../src/constants';
import { writeFamicomVideo } from '../src/lib/famicomVideo';
import { appStorage } from '../src/lib/sharedStorage';
import { buildMglXml } from '../src/services/zaparooLauncher';

test('Famicom and FDS request RF by default and RGB on demand without replacing NES identity', t => {
    let choice: string | null = null;
    t.mock.method(appStorage, 'getItem', (key: string) => {
        if (key === 'nes_snac') return null;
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
    for (const key of ['nes_ntsc', 'nes_pal', 'dendy'] as const)
        assert.ok(!buildMglXml(PLATFORMS[key].mglConfig!, 'game').includes('Composite Filter'));
});

test('AV Famicom uses independent Composite/RGB presets, shared with its disk system', t => {
    const storage = new Map<string, string>([['famicom_video', 'rgb']]);
    t.mock.method(appStorage, 'getItem', (key: string) => storage.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key: string, value: string) => { storage.set(key, value); });

    function check(fc: string, av: string) {
        for (const key of ['famicom', 'fds', 'av_famicom', 'av_famicom_fds'] as const) {
            const profile = PLATFORMS[key];
            const expected = key.startsWith('av_') ? av : fc;
            for (const path of [profile.launchPath, 'game.nes']) {
                const xml = buildMglXml(profile.mglConfig!, path);
                assert.ok(xml.includes('<option name="Composite Filter" value="' + expected + '"/>'), key);
                assert.equal(xml.includes('index="0"'), !!path);
                assert.ok(!xml.includes('setname'));
            }
        }
    }

    check('Off', 'Budget TV');
    storage.set('av_famicom_video', 'rf');
    check('Off', 'Budget TV');
    writeFamicomVideo('composite', 'rgb');
    check('Off', 'Off');
    writeFamicomVideo('rf', 'rf');
    check('RF', 'Off');
    writeFamicomVideo('composite', 'composite');
    check('RF', 'Budget TV');
});

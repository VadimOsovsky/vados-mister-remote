import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONSOLE_KEYS, PLATFORMS } from '../src/constants';
import { writeNesSnac } from '../src/lib/nesSnac';
import { appStorage } from '../src/lib/sharedStorage';
import { buildMglXml } from '../src/services/zaparooLauncher';

test('SNAC follows the shared controller switch for NES core and game launches only', t => {
    const storage = new Map<string, string>();
    t.mock.method(appStorage, 'getItem', (key: string) => storage.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key: string, value: string) => { storage.set(key, value); });

    for (const enabled of [undefined, true, false]) {
        if (enabled !== undefined) writeNesSnac(enabled);
        for (const key of CONSOLE_KEYS) {
            const { settings, mglConfig, launchPath } = PLATFORMS[key];
            const nes = mglConfig?.rbf === '_Console/NES';
            assert.equal(!!settings?.includes('nesSnac'), nes, key);
            if (!mglConfig) continue;
            for (const path of [launchPath, 'game.nes']) {
                const xml = buildMglXml(mglConfig, path);
                const option = `<option name="SNAC" value="${enabled ? 'Controllers' : 'Off'}"/>`;
                assert.deepEqual(xml.match(/<option name="SNAC"[^>]*>/g) ?? [], nes ? [option] : [], key);
            }
        }
    }
});

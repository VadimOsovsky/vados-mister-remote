import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appStorage } from '../src/lib/sharedStorage';
import { addRomTranslation, getSelectedTranslation, setTranslationTitle, getDisplayGameOverrides, getGameSaveKey, getOriginalRomMapping, getRomMapping, getRomVersions, getSaveSlots, putSaveSlot, getShelfLanguages, setShelfLanguage, removeRomTranslation, setRomMapping } from '../src/lib/storage';

test('Famicom models combine legacy languages and share edits without reviving removed ROMs', t => {
    const ru = { language: 'Русский', path: '/ru.nes', title: 'Коты' };
    const en = { language: 'English', path: '/en.nes' };
    const data = new Map([
        ['rom_mappings', JSON.stringify({ cats_av_famicom: '/jp.nes' })],
        ['game_rom_versions_cats_famicom', JSON.stringify({ translations: [en] })],
        ['game_rom_versions_cats_av_famicom', JSON.stringify({ translations: [ru, { ...en, path: '/other.nes' }] })],
        ['shelf_language_av_famicom', 'Русский'],
    ]);
    t.mock.method(appStorage, 'getItem', key => data.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key, value) => { data.set(key, value); });
    for (const model of ['famicom', 'av_famicom'] as const) {
        assert.deepEqual(getRomVersions('cats', model), { translations: [en, ru], selected: ru.path });
        assert.equal(getOriginalRomMapping('cats', model), '/jp.nes');
        assert.equal(getDisplayGameOverrides('cats', model).title, 'Коты');
        assert.deepEqual([...getShelfLanguages(['cats'], model).counts], [['English', 1], ['Русский', 1]]);
    }
    setTranslationTitle('cats', 'av_famicom', ru.path, 'Котики', 'Cats');
    assert.equal(getSelectedTranslation('cats', 'famicom')?.title, 'Котики');
    removeRomTranslation('cats', 'famicom', ru.path);
    assert.deepEqual(getRomVersions('cats', 'av_famicom').translations, [en]);
    setShelfLanguage('famicom', 'English');
    assert.equal(getRomMapping('cats', 'av_famicom'), en.path);
    setRomMapping('cats', 'av_famicom', '/new.nes');
    setShelfLanguage('av_famicom', 'original');
    assert.equal(getRomMapping('cats', 'famicom'), '/new.nes');
    assert.equal(getRomMapping('cats', 'nes_ntsc'), null);
});

test('translations preserve original mapping and saves and remember the selected version', t => {
    const data = new Map<string, string>();
    t.mock.method(appStorage, 'getItem', key => data.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key, value) => { data.set(key, value); });
    setRomMapping('cats', 'famicom', '/NES/Cats (Japan).nes');
    const original = { slotIndex: 0, savedAt: '2026-11-06', gameName: 'Cats' };
    const originalKey = getGameSaveKey('cats', 'famicom');
    putSaveSlot(originalKey, 0, original);
    addRomTranslation('cats', 'famicom', 'English', '/NES/Cats (English).nes');
    assert.equal(getRomMapping('cats', 'famicom'), '/NES/Cats (Japan).nes');
    setShelfLanguage('famicom', 'English');
    assert.equal(getRomMapping('cats', 'famicom'), '/NES/Cats (English).nes');
    assert.equal(getOriginalRomMapping('cats', 'famicom'), '/NES/Cats (Japan).nes');
    const key = getGameSaveKey('cats', 'famicom');
    assert.deepEqual(getSaveSlots(key), [null, null, null, null]);
    putSaveSlot(key, 1, { ...original, slotIndex: 1 });
    assert.deepEqual(getSaveSlots(originalKey), [original, null, null, null]);
    setShelfLanguage('famicom', 'original');
    assert.equal(getGameSaveKey('cats', 'famicom'), originalKey);
    setShelfLanguage('famicom', 'English');
    assert.ok(getSaveSlots(getGameSaveKey('cats', 'famicom'))[1]);
    assert.equal(getRomMapping('cats', 'nes_ntsc'), null);
    assert.throws(() => addRomTranslation('cats', 'famicom', 'English', '/NES/Cats (English).nes'), /already linked/);
    assert.throws(() => addRomTranslation('cats', 'famicom', 'English', '/Other/Cats (Japan).nes'), /distinct filename/);
    assert.throws(() => addRomTranslation('cats', 'famicom', '  ', '/Other.nes'), /Choose/);
    assert.throws(() => addRomTranslation('cats', 'famicom', 'English', '/other.nes'), /language is already linked/);
});

test('localized titles follow the selected ROM and clearing a title restores the original', t => {
    const data = new Map<string, string>();
    t.mock.method(appStorage, 'getItem', key => key.startsWith('game_overrides_')
        ? JSON.stringify({ title: 'Rockman' }) : data.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key, value) => { data.set(key, value); });
    const game = ['360', 'av_famicom'] as const;
    const path = '/NES/Mega Man (RU).nes';
    const title = () => getDisplayGameOverrides(...game).title;
    const other = '/NES/Mega Man (EN).nes';
    addRomTranslation(...game, 'Russian', path);
    addRomTranslation(...game, 'English', other);
    assert.equal(title(), 'Rockman');
    setShelfLanguage(game[1], 'Russian');
    const saveKey = getGameSaveKey(...game);
    assert.equal(title(), 'Rockman');
    setTranslationTitle(...game, path, '  Local title  ', 'Rockman');
    assert.equal(title(), 'Local title');
    assert.equal(getGameSaveKey(...game), saveKey);
    assert.equal(getRomMapping(...game), path);
    setShelfLanguage(game[1], 'English');
    assert.equal(title(), 'Rockman');
    setTranslationTitle(...game, other, 'Mega Man', 'Rockman');
    assert.equal(title(), 'Mega Man');
    setShelfLanguage(game[1], 'original');
    assert.equal(title(), 'Rockman');
    setShelfLanguage(game[1], 'Russian');
    assert.equal(title(), 'Local title');
    setTranslationTitle(...game, path, '   ', 'Rockman');
    assert.equal(title(), 'Rockman');
    assert.deepEqual(getSelectedTranslation(...game), { language: 'Russian', path });
    setShelfLanguage(game[1], 'English');
    assert.equal(title(), 'Mega Man');
    setTranslationTitle(...game, other, 'Rockman', 'Rockman');
    assert.equal(getSelectedTranslation(...game)?.title, undefined);
});

test('invalid stored selection falls back to original without borrowing translation slots', t => {
    t.mock.method(appStorage, 'getItem', key => key.startsWith('game_rom_versions_')
        ? JSON.stringify({ selected: '/missing.nes', translations: [{ language: 'English', path: '/English.nes' }] })
        : key === 'rom_mappings' ? JSON.stringify({ cats_famicom: '/Japan.nes' }) : null);
    assert.equal(getRomVersions('cats', 'famicom').selected, null);
    assert.equal(getRomMapping('cats', 'famicom'), '/Japan.nes');
    assert.equal(getGameSaveKey('cats', 'famicom'), 'cats_original_famicom_' + encodeURIComponent('/Japan.nes'));
});

test('shelf language replaces legacy selections, follows additions and falls back per game', t => {
    const data = new Map<string, string>();
    t.mock.method(appStorage, 'getItem', key => data.get(key) ?? null);
    t.mock.method(appStorage, 'setItem', (key, value) => { data.set(key, value); });
    const legacy = JSON.stringify({ selected: '/a-en.nes', translations: [{ language: 'English', path: '/a-en.nes' }] });
    data.set('game_rom_versions_a_famicom', legacy);
    setRomMapping('a', 'famicom', '/a.nes');
    setRomMapping('b', 'famicom', '/b.nes');
    addRomTranslation('b', 'famicom', 'French', '/b-fr.nes');
    assert.equal(getRomMapping('a', 'famicom'), '/a-en.nes');
    const shelf = getShelfLanguages(['a', 'b'], 'famicom');
    assert.equal(shelf.hasLegacySelection, true);
    assert.deepEqual([...shelf.counts], [['English', 1], ['French', 1]]);
    setShelfLanguage('famicom', 'French');
    assert.equal(data.get('game_rom_versions_a_famicom'), legacy);
    assert.equal(getRomMapping('a', 'famicom'), '/a.nes');
    assert.equal(getRomMapping('b', 'famicom'), '/b-fr.nes');
    addRomTranslation('a', 'famicom', 'French', '/a-fr.nes');
    assert.equal(getRomMapping('a', 'famicom'), '/a-fr.nes');
    setShelfLanguage('nes_ntsc', 'original');
    assert.equal(getRomMapping('a', 'famicom'), '/a-fr.nes');
    removeRomTranslation('a', 'famicom', '/a-fr.nes');
    assert.equal(getRomMapping('a', 'famicom'), '/a.nes');
    setShelfLanguage('famicom', 'original');
    assert.equal(getRomMapping('a', 'famicom'), '/a.nes');
    assert.equal(getRomMapping('b', 'famicom'), '/b.nes');
});

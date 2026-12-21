import type { LaunchBoxGame } from '../types';

// The MiSTer NES catalog includes the cartridge port separately from the FDS release.
const lostLevels: LaunchBoxGame = {
    id: '900000001', title: 'Super Mario Bros.: The Lost Levels', year: '1986', genre: 'Platform',
    desc: 'Марио и Луиджи вновь спешат на помощь принцессе Пич. Впереди 13 миров и 52 уровня. Берегитесь ядовитых грибов и порывов ветра!',
    developer: 'Nintendo', publisher: 'Nintendo', maxPlayers: '1',
    rating: 0, ratingCount: 0, images: {}, alternateNames: {},
};

export function completeNesCatalog(games: LaunchBoxGame[]) {
    if (games.some(game => game.id === lostLevels.id)) return games;
    const mario = games.findIndex(game => game.id === '140');
    const position = mario < 0 ? games.length : mario + 1;
    return [...games.slice(0, position), lostLevels, ...games.slice(position)];
}

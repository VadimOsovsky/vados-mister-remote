import { createWriteStream, createReadStream, mkdirSync, existsSync } from 'fs';
import { rename, rm, writeFile } from 'fs/promises';
import { pipeline } from 'stream/promises';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { join } from 'path';
import { SaxesParser } from 'saxes';

// ── Platform mapping ──
const PLATFORM_MAP: Record<string, string> = {
  'Nintendo Entertainment System': 'nes',
  'Super Nintendo Entertainment System': 'snes',
  'Nintendo 64': 'n64',
  'Sega Genesis': 'genesis',
  'Sega Mega Drive': 'genesis',
  'Nintendo Game Boy': 'gb',
  'Nintendo Game Boy Advance': 'gba',
  'Sony Playstation': 'ps1',
  'Sony PlayStation': 'ps1',
  'NEC TurboGrafx-16': 'tg16',
  'SNK Neo Geo AES': 'neogeo',
  'SNK Neo Geo MVS': 'neogeo',
  'Nintendo Famicom Disk System': 'fds',
};

const WANTED_IMAGE_TYPES = new Set(['Box - Front', 'Box - Spine', 'Box - Top', 'Box - Back', 'Cart - Front', 'Disc', 'Screenshot - Gameplay', 'Clear Logo']);

interface RawGame {
  DatabaseID: string;
  Name: string;
  Platform: string;
  ReleaseDate: string;
  Genres: string;
  Overview: string;
  Developer: string;
  Publisher: string;
  MaxPlayers: string;
  CommunityRating: string;
  CommunityRatingCount: string;
  ReleaseType: string;
}

interface RawGameImage {
  DatabaseID: string;
  FileName: string;
  Type: string;
  Region: string;
}

interface RawGameAlternateName {
  DatabaseID: string;
  AlternateName: string;
  Region: string;
}

interface RegionImages {
  media?: string;
  front?: string;
  spine?: string;
  top?: string;
  back?: string;
  screenshot?: string;
  clearLogo?: string;
}

interface OutputGame {
  id: string;
  title: string;
  year: string;
  genre: string;
  desc: string;
  developer: string;
  publisher: string;
  maxPlayers: string;
  rating: number;
  ratingCount: number;
  images: Record<string, RegionImages>;
  alternateNames?: Record<string, string>;
}

const OUTPUT_DIR = join(import.meta.dirname, '..', 'public', 'launchbox');
const METADATA_ZIP = join(import.meta.dirname, '..', '.cache', 'Metadata.zip');
const METADATA_URL = 'https://gamesdb.launchbox-app.com/Metadata.zip';

// ── Download ──
async function downloadMetadata() {
  const cacheDir = join(import.meta.dirname, '..', '.cache');
  mkdirSync(cacheDir, { recursive: true });

  if (existsSync(METADATA_ZIP)) {
    console.log('Using cached Metadata.zip');
    return;
  }

  console.log('Downloading Metadata.zip...');
  const res = await fetch(METADATA_URL);
  if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status}`);

  const partialZip = METADATA_ZIP + '.part';
  try {
    await pipeline(Readable.fromWeb(res.body as ReadableStream<Uint8Array>), createWriteStream(partialZip));
    await rename(partialZip, METADATA_ZIP);
  } finally {
    await rm(partialZip, { force: true });
  }
}

// ── Extract and parse XML from ZIP ──
async function parseMetadataZip(): Promise<{ games: Map<string, RawGame>; images: RawGameImage[]; altNames: RawGameAlternateName[] }> {
  console.log('Parsing Metadata.zip...');

  const games = new Map<string, RawGame>();
  const images: RawGameImage[] = [];
  const altNames: RawGameAlternateName[] = [];

  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const extract = promisify(execFile);

  const extractDir = join(import.meta.dirname, '..', '.cache', 'metadata');
  mkdirSync(extractDir, { recursive: true });

  console.log('  Extracting ZIP...');
  if (process.platform === 'win32') {
    await extract('tar.exe', ['-xf', METADATA_ZIP, '-C', extractDir]);
  } else {
    await extract('unzip', ['-oq', METADATA_ZIP, '-d', extractDir]);
  }

  // Find the XML file
  const { readdirSync } = await import('fs');
  const files = readdirSync(extractDir);
  const xmlFile = files.find(f => f === 'Metadata.xml') || files.find(f => f.endsWith('.xml'));
  if (!xmlFile) throw new Error('No XML file found in Metadata.zip');

  const xmlPath = join(extractDir, xmlFile);
  console.log(`  Parsing ${xmlFile}...`);

  return new Promise((resolve, reject) => {
    const parser = new SaxesParser();

    let textBuffer = '';
    let currentGame: Partial<RawGame> = {};
    let currentImage: Partial<RawGameImage> = {};
    let currentAltName: Partial<RawGameAlternateName> = {};
    let inGame = false;
    let inGameImage = false;
    let inGameAltName = false;
    let gameCount = 0;
    let imageCount = 0;
    let altNameCount = 0;

    const gameFields = new Set(['DatabaseID', 'Name', 'Platform', 'ReleaseDate', 'Genres', 'Overview', 'Developer', 'Publisher', 'MaxPlayers', 'CommunityRating', 'CommunityRatingCount', 'ReleaseType']);
    const imageFields = new Set(['DatabaseID', 'FileName', 'Type', 'Region']);
    const altNameFields = new Set(['DatabaseID', 'AlternateName', 'Region']);

    parser.on('opentag', (node) => {
      textBuffer = '';

      if (node.name === 'Game') {
        inGame = true;
        currentGame = {};
      } else if (node.name === 'GameImage') {
        inGameImage = true;
        currentImage = {};
      } else if (node.name === 'GameAlternateName') {
        inGameAltName = true;
        currentAltName = {};
      }
    });

    parser.on('text', (text) => {
      textBuffer += text;
    });

    parser.on('closetag', (node) => {
      const tag = node.name;

      if (inGame && gameFields.has(tag)) {
        currentGame[tag as keyof RawGame] = textBuffer.trim();
      } else if (inGameImage && imageFields.has(tag)) {
        currentImage[tag as keyof RawGameImage] = textBuffer.trim();
      } else if (inGameAltName && altNameFields.has(tag)) {
        currentAltName[tag as keyof RawGameAlternateName] = textBuffer.trim();
      }

      if (tag === 'Game' && inGame) {
        inGame = false;
        const g = currentGame as RawGame;
        const platformKey = PLATFORM_MAP[g.Platform];
        if (platformKey && g.DatabaseID && g.Name && (!g.ReleaseType || g.ReleaseType === 'Released')) {
          games.set(g.DatabaseID, { ...g, Platform: platformKey } as RawGame);
          gameCount++;
          if (gameCount % 1000 === 0) {
            process.stdout.write(`\r  Games: ${gameCount}`);
          }
        }
      } else if (tag === 'GameImage' && inGameImage) {
        inGameImage = false;
        const img = currentImage as RawGameImage;
        if (img.DatabaseID && img.FileName && WANTED_IMAGE_TYPES.has(img.Type)) {
          // Only keep images for games we care about
          if (games.has(img.DatabaseID)) {
            images.push(img);
            imageCount++;
          }
        }
      } else if (tag === 'GameAlternateName' && inGameAltName) {
        inGameAltName = false;
        const alt = currentAltName as RawGameAlternateName;
        if (alt.DatabaseID && alt.AlternateName && alt.Region && games.has(alt.DatabaseID)) {
          altNames.push(alt);
          altNameCount++;
        }
      }

      textBuffer = '';
    });

    parser.on('end', () => {
      console.log(`\n  Found ${gameCount} games, ${imageCount} images, ${altNameCount} alternate names`);
      resolve({ games, images, altNames });
    });

    parser.on('error', (err) => {
      reject(err);
    });

    // Stream the XML file through the parser
    const readStream = createReadStream(xmlPath, { encoding: 'utf-8', highWaterMark: 64 * 1024 });
    readStream.on('data', (chunk: string) => {
      parser.write(chunk);
    });
    readStream.on('end', () => {
      parser.close();
    });
    readStream.on('error', reject);
  });
}

// ── Build output ──
async function buildOutput(games: Map<string, RawGame>, images: RawGameImage[], altNames: RawGameAlternateName[]) {
  console.log('Building output JSON files...');

  // Group images by DatabaseID
  const imagesByGame = new Map<string, RawGameImage[]>();
  for (const img of images) {
    const list = imagesByGame.get(img.DatabaseID) || [];
    list.push(img);
    imagesByGame.set(img.DatabaseID, list);
  }

  // Group alternate names by DatabaseID → { region: name }
  const altNamesByGame = new Map<string, Record<string, string>>();
  for (const alt of altNames) {
    if (!altNamesByGame.has(alt.DatabaseID)) {
      altNamesByGame.set(alt.DatabaseID, {});
    }
    const regionMap = altNamesByGame.get(alt.DatabaseID)!;
    if (!regionMap[alt.Region]) {
      regionMap[alt.Region] = alt.AlternateName;
    }
  }

  // Group games by platform
  const byPlatform = new Map<string, OutputGame[]>();

  for (const [dbId, game] of games) {
    const platform = game.Platform; // already mapped to our key
    const gameImages = imagesByGame.get(dbId) || [];

    const imgMap: OutputGame['images'] = {};
    for (const img of gameImages) {
      const region = img.Region || 'Unknown';
      if (!imgMap[region]) imgMap[region] = {};
      if (img.Type === 'Box - Front' && !imgMap[region].front) imgMap[region].front = img.FileName;
      else if (img.Type === 'Box - Spine' && !imgMap[region].spine) imgMap[region].spine = img.FileName;
      else if (img.Type === 'Box - Top' && !imgMap[region].top) imgMap[region].top = img.FileName;
      else if ((img.Type === 'Cart - Front' || img.Type === 'Disc') && !imgMap[region].media) imgMap[region].media = img.FileName;
      else if (img.Type === 'Box - Back' && !imgMap[region].back) imgMap[region].back = img.FileName;
      else if (img.Type === 'Clear Logo' && !imgMap[region].clearLogo) imgMap[region].clearLogo = img.FileName;
      else if (img.Type === 'Screenshot - Gameplay' && !imgMap[region].screenshot) imgMap[region].screenshot = img.FileName;
    }

    const year = game.ReleaseDate ? game.ReleaseDate.substring(0, 4) : '';

    const altMap = altNamesByGame.get(dbId);

    const out: OutputGame = {
      id: dbId,
      title: game.Name,
      year,
      genre: game.Genres || '',
      desc: game.Overview || '',
      developer: game.Developer || '',
      publisher: game.Publisher || '',
      maxPlayers: game.MaxPlayers || '',
      rating: parseFloat(game.CommunityRating) || 0,
      ratingCount: parseInt(game.CommunityRatingCount) || 0,
      images: imgMap,
      ...(altMap && Object.keys(altMap).length > 0 ? { alternateNames: altMap } : {}),
    };

    const list = byPlatform.get(platform) || [];
    list.push(out);
    byPlatform.set(platform, list);
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const [platform, platformGames] of byPlatform) {
    // Sort by title
    platformGames.sort((a, b) => a.title.localeCompare(b.title));

    const outPath = join(OUTPUT_DIR, `${platform}.json`);
    await writeFile(outPath, JSON.stringify(platformGames));
    console.log(`  ${platform}.json — ${platformGames.length} games`);
  }

  console.log('Done!');
}

// ── Main ──
async function main() {
  await downloadMetadata();
  const { games, images, altNames } = await parseMetadataZip();
  await buildOutput(games, images, altNames);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});

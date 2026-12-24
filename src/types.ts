// ── TYPES ──
export interface Game {
  id: string;
  title: string;
  year: string;
  genre: string;
  desc: string;
  fav: boolean;
  plays: number;
  time: string;
  last: string;
  saves: number;
  hasDisk: boolean;
  boxFrontUrl?: string;
  boxBackUrl?: string;
}

export interface GameWithConsole extends Game {
  _console: string;
}

export type ConsoleKey = 'nes_ntsc' | 'nes_pal' | 'famicom' | 'av_famicom' | 'av_famicom_fds' | 'dendy' | 'fds'
  | 'snes_us' | 'snes_pal' | 'super_famicom' | 'n64' | 'ps1' | 'psone' | 'ps1_pal' | 'psone_pal';
export type SortMode = 'az' | 'za' | 'recent' | 'most' | 'popular' | 'year' | 'title';
export type TabKey = 'games' | 'favorites' | 'recents' | 'settings';
export type SheetTab = 'info' | 'library' | 'controls';

// ── SAVE STATE SLOTS ──
export interface SaveSlot {
  slotIndex: number;
  screenshotCore?: string;
  screenshotFilename?: string;
  savedAt: string;
  gameName: string;
  locked?: boolean;
  beaten?: boolean;
}

// ── CONSOLE CONTROLS ──
export interface ConsoleControl {
  id: string;
  label: string;
  action: string;
  type?: 'key' | 'launch';
}

// ── PLATFORM DEFINITION ──
export type ConsoleSettingId = 'nesVideo' | 'nesSnac';

export interface PlatformDef {
  name: string;
  mediaLabel: string;        // Physical media name: Cartridge, Disk, Disc, etc.
  logo?: string;
  theme: string;
  branding: string;
  lbPlatform: string;        // LaunchBox JSON file name (without .json)
  wizzoSystemId: string;     // MiSTer/Wizzo system ID for searchGames() API
  imageRegions: string[];    // Priority order for image region resolution
  coverScale?: number;       // Collection cover scale, defaults to 1
  nameRegions?: string[];    // Priority order for alternate name resolution
  showFullCatalog?: boolean; // Include all releases in the store, even without matching box art
  collectionGroup?: ConsoleKey; // Share collection storage with another console
  imageUrl?: string;
  controls?: ConsoleControl[];
  settings?: readonly ConsoleSettingId[];
  romGroup?: ConsoleKey;    // Share linked ROMs and their saves with another console
  launchPath?: string;        // Override: launch this file path instead of launchSystem()
  mglConfig?: {
    setname?: string;
    rbf: string;
    systemType: 'NTSC' | 'PAL' | 'Dendy';
    optionName?: 'Video Region';
    famicomVideo?: 'rf' | 'composite';
  };
}

// ── LAUNCHBOX ──
export interface LaunchBoxImages {
  media?: string;
  spine?: string;
  top?: string;
  front?: string;
  back?: string;
  screenshot?: string;
  clearLogo?: string;
}

export interface LaunchBoxGame {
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
  images: Record<string, LaunchBoxImages>;
  alternateNames?: Record<string, string>;
}

// ── GAME OVERRIDES (user customizations) ──
export interface GameArtwork {
  boxFrontUrl?: string;
  boxFrontPreviewUrl?: string;
  boxBackUrl?: string;
  boxBackPreviewUrl?: string;
  boxSpineUrl?: string;
  boxSpinePreviewUrl?: string;
  boxTopUrl?: string;
  boxTopPreviewUrl?: string;
  cartridgeUrl?: string;
  cartridgePreviewUrl?: string;
  manualUrl?: string;
  manualPhotoUrl?: string;
}

export interface GameOverrides extends GameArtwork {
  title?: string;
  romName?: string;
  webManualUrl?: string;
  artworkByLanguage?: Record<string, GameArtwork>;
}

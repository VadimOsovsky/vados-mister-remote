import { create } from 'zustand';
import { PLATFORMS, STARTER_CONSOLE } from '../constants';
import type { ConsoleKey, LaunchBoxGame } from '../types';
import { batchStorageWrites, confirmSharedStorageWrites, getSyncStatus, isSharedStorageReady, subscribeToValues } from '../lib/sharedStorage';
import {
    readActiveConsole, writeActiveConsole, getCollectionIds, addCollectionId, removeCollectionId,
    getFavoriteIds, setFavorite, getBeatenIds, addBeatenId, removeBeatenId,
    getWalletBalance, setWalletBalance, readEconomyDisabled, writeEconomyDisabled, setRomMapping,
} from '../lib/storage';
import { rewardBeatenGame, spendWallet, visitWallet } from '../lib/wallet';
import { getGamePrice, getResalePrice } from '../lib/pricing';

export const gameResalePrice = (game: LaunchBoxGame) => getResalePrice(getGamePrice(game));

let offlineConsole: ConsoleKey | undefined;

const preserveIds = <T,>(next: T[], previous?: T[]) =>
    previous && next.length === previous.length && next.every((id, index) => id === previous[index])
        ? previous : next;

function readCollection(previous?: ReturnType<typeof readCollectionSnapshot>) {
    if (isSharedStorageReady()) offlineConsole = undefined;
    const next = readCollectionSnapshot(offlineConsole);
    return {
        ...next,
        collectionIds: preserveIds(next.collectionIds, previous?.collectionIds),
        favoriteIds: preserveIds(next.favoriteIds, previous?.favoriteIds),
        beatenIds: preserveIds(next.beatenIds, previous?.beatenIds),
    };
}

function readCollectionSnapshot(activeConsole = readActiveConsole() ?? STARTER_CONSOLE) {
    return {
        activeConsole,
        collectionIds: getCollectionIds(activeConsole),
        favoriteIds: getFavoriteIds(activeConsole),
        beatenIds: getBeatenIds(activeConsole),
        balance: getWalletBalance(),
        economyDisabled: readEconomyDisabled(),
    };
}

type Feedback = {
    walletNotice: { amount: number; id: number; sale?: boolean } | null;
    completion: { title: string; balance: number } | null;
};
const emptyFeedback: Feedback = { walletNotice: null, completion: null };

type CollectionState = ReturnType<typeof readCollectionSnapshot> & Feedback & {
    setActiveConsole: (key: ConsoleKey) => void;
    setEconomyDisabled: (disabled: boolean) => void;
    dismissCompletion: () => void;
    visit: () => void;
    addToCollection: (id: string) => void;
    toggleFavorite: (id: string) => void;
    removeFromCollection: (id: string) => void;
    purchaseGame: (id: string, price: number, romPath: string) => boolean;
    sellGame: (key: ConsoleKey, game: LaunchBoxGame, expectedAmount: number) => boolean;
    markAsBeaten: (id: string, title: string) => void;
    unmarkAsBeaten: (id: string) => void;
};

export const useCollectionState = create<CollectionState>((set, get) => ({
    activeConsole: STARTER_CONSOLE,
    collectionIds: [],
    favoriteIds: [],
    beatenIds: [],
    balance: 0,
    economyDisabled: false,
    ...emptyFeedback,
    setActiveConsole: key => {
        if (isSharedStorageReady()) {
            offlineConsole = undefined;
            writeActiveConsole(key);
        } else {
            offlineConsole = key;
            set(readCollectionSnapshot(key));
        }
    },
    setEconomyDisabled: (disabled: boolean) => {
        writeEconomyDisabled(disabled);
        set(emptyFeedback);
    },
    dismissCompletion: () => set({ completion: null }),
    visit: () => {
        const { reward } = batchStorageWrites(visitWallet);
        if (reward) set({ walletNotice: { amount: reward, id: Date.now() } });
    },
    addToCollection: (id: string) => addCollectionId(get().activeConsole, id),
    toggleFavorite: (id: string) => {
        const key = get().activeConsole;
        setFavorite(key, id, !getFavoriteIds(key).includes(id));
    },
    removeFromCollection: (id: string) => batchStorageWrites(() => {
        if (!isSharedStorageReady()) return;
        const key = get().activeConsole;
        removeCollectionId(key, id);
        setFavorite(key, id, false);
    }),
    purchaseGame: (id, price, romPath) => {
        if (!isSharedStorageReady() || getSyncStatus() === 'conflict') return false;
        const key = get().activeConsole;
        const free = readEconomyDisabled();
        const purchased = batchStorageWrites(() => {
            if (getCollectionIds(key).includes(id)) return false;
            if (spendWallet(price) === null) return false;
            setRomMapping(id, key, romPath);
            addCollectionId(key, id);
            return true;
        });
        if (purchased && !free && price > 0) set({ walletNotice: { amount: -price, id: Date.now() } });
        return purchased;
    },
    sellGame: (key, game, expectedAmount) => {
        if (!isSharedStorageReady() || getSyncStatus() === 'conflict' || readEconomyDisabled() || key !== get().activeConsole ||
            game.id.startsWith('custom_') || !getCollectionIds(key).includes(game.id)) return false;
        const amount = gameResalePrice(game);
        if (amount !== expectedAmount) return false;
        batchStorageWrites(() => {
            get().removeFromCollection(game.id);
            if (amount > 0) setWalletBalance(Math.round((getWalletBalance() + amount) * 100) / 100);
        });
        void confirmSharedStorageWrites().then(saved => {
            if (saved) set({ walletNotice: { amount, id: Date.now(), sale: true } });
        });
        return true;
    },
    markAsBeaten: (id: string, title: string) => {
        const result = batchStorageWrites(() => {
            addBeatenId(get().activeConsole, id);
            return rewardBeatenGame(id);
        });
        if (result.reward) set({ completion: { title, balance: result.balance } });
    },
    unmarkAsBeaten: (id: string) => removeBeatenId(get().activeConsole, id),
}));

export function usePlatform() {
    return useCollectionState(state => PLATFORMS[state.activeConsole]);
}

export function initializeCollectionState() {
    const refresh = () => useCollectionState.setState(previous => readCollection(previous));
    refresh();
    return subscribeToValues(refresh);
}

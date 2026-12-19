const shelfViewKey = 'playroom.shelfView';

export function readShelfMediaMode() {
    try { return localStorage.getItem(shelfViewKey) === 'media'; }
    catch { return false; }
}

export function writeShelfMediaMode(showMedia: boolean) {
    try { localStorage.setItem(shelfViewKey, showMedia ? 'media' : 'boxes'); }
    catch { /* The view still works when storage is disabled. */ }
}

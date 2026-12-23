const LAYOUT_KEY = 'tabaq-layout';
const SETTINGS_KEY = 'tabaq-settings';
const WALLPAPER_KEY = 'tabaq-wallpaper';
const SYNC_PREFIX = 'tabaq-sync-';
const SYNC_CHUNK = 2400;
export const LOCAL_ONLY = ['sync', 'autoStar', 'cell'];

export const COLS = 10;
export const ROWS = 6;

export const LAYOUTS = {
    fixed: { x: 'stop', y: 'stop' },
    down: { x: 'stop', y: 'end' },
    wide: { x: 'end', y: 'end' },
    all: { x: 'both', y: 'both' }
};
export const CELLS = [72, 96, 120];

export const WALLS = [
    { key: 'navy', color: '#1b2230', light: false },
    { key: 'forest', color: '#2d3b33', light: false },
    { key: 'paper', color: '#e9e4da', light: true }
];

export const store = {
    layout: null,
    settings: null,
    wallpaper: null,
    page: 0,
    viewCols: COLS
};

const listeners = new Set();
export function onStoreChange(fn) { listeners.add(fn); }
const syncFailListeners = new Set();
export function onSyncFail(fn) { syncFailListeners.add(fn); }
let syncFailed = false;
function notify() { for (const fn of listeners) fn(); }

let seq = Date.now();
export function newKey(prefix) { return prefix + (seq++).toString(36); }

function firstLayout() {
    return {
        v: 1,
        desktops: [{
            items: [
                { k: newKey('w'), widget: 'link', c: 0, r: 0, w: 2, h: 1, data: { title: 'TABaq (GitHub)', url: 'https://github.com/shiro-ka/TABaq' } },
                { k: newKey('w'), widget: 'link', c: 0, r: 1, w: 2, h: 1, data: { title: 'TABaq issue窓', url: 'https://mado.blue/@ffffffflower.bsky.social/tabaq' } },
                { k: newKey('w'), widget: 'clock', c: 7, r: 0, w: 3, h: 2 }
            ]
        }]
    };
}

function firstSettings() {
    return { multi: false, saveTo: null, wall: 'navy', font: '', autoStar: false, sync: false, grid: 'fixed', cell: 96 };
}

export async function loadStore() {
    const got = await browser.storage.local.get([LAYOUT_KEY, SETTINGS_KEY, WALLPAPER_KEY]);
    store.layout = got[LAYOUT_KEY] || firstLayout();
    store.settings = { ...firstSettings(), ...(got[SETTINGS_KEY] || {}) };
    store.wallpaper = got[WALLPAPER_KEY] || null;
    if (store.settings.sync) {
        const remote = await readSync();
        if (remote) { takeRemote(remote); return; }
    }
    if (!got[LAYOUT_KEY]) await saveNow();
}

export function sharedSettings(settings) {
    const out = { ...settings };
    for (const k of LOCAL_ONLY) delete out[k];
    return out;
}

function toSync() {
    const text = JSON.stringify({ settings: sharedSettings(store.settings), desktops: store.layout.desktops });
    const o = {};
    let n = 0;
    for (let i = 0; i < text.length; n++) {
        let end = Math.min(i + SYNC_CHUNK, text.length);
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
        o[SYNC_PREFIX + 'c' + n] = text.slice(i, end);
        i = end;
    }
    o[SYNC_PREFIX + 'chunks'] = n;
    return o;
}

function fromChunks(got) {
    const n = got[SYNC_PREFIX + 'chunks'];
    if (!n) return null;
    let text = '';
    for (let i = 0; i < n; i++) {
        const c = got[SYNC_PREFIX + 'c' + i];
        if (typeof c !== 'string') return null;
        text += c;
    }
    try {
        const data = JSON.parse(text);
        return Array.isArray(data.desktops) ? { layout: { v: 1, desktops: data.desktops }, settings: data.settings || {} } : null;
    } catch {
        return null;
    }
}

function fromDesks(got) {
    const n = got[SYNC_PREFIX + 'n'];
    if (!n) return null;
    const desktops = [];
    for (let i = 0; i < n; i++) {
        const d = got[SYNC_PREFIX + 'desk-' + i];
        if (!d) return null;
        desktops.push(d);
    }
    return { layout: { v: 1, desktops }, settings: got[SYNC_PREFIX + 'settings'] || {} };
}

async function readSync() {
    const got = await browser.storage.sync.get(null);
    return fromChunks(got) || fromDesks(got);
}

function takeRemote(remote) {
    const keep = Object.fromEntries(LOCAL_ONLY.map(k => [k, store.settings[k]]));
    store.layout = remote.layout;
    Object.assign(store.settings, sharedSettings(remote.settings), keep, { sync: true });
    if (store.page >= store.layout.desktops.length) store.page = 0;
}

async function writeSync() {
    const o = toSync();
    try {
        const stale = Object.keys(await browser.storage.sync.get(null)).filter(k => k.startsWith(SYNC_PREFIX) && !(k in o));
        await browser.storage.sync.set(o);
        if (stale.length) await browser.storage.sync.remove(stale);
        syncFailed = false;
    } catch (e) {
        if (!syncFailed) for (const fn of syncFailListeners) fn(e);
        syncFailed = true;
    }
}

export async function setSync(on) {
    store.settings.sync = on;
    let took = false;
    if (on) {
        const remote = await readSync();
        if (remote) { takeRemote(remote); took = true; }
    }
    await saveNow();
    if (took) notify();
    return took;
}

let saveTimer = null;
let writing = false;
export async function saveNow() {
    writing = true;
    try {
        await browser.storage.local.set({ [LAYOUT_KEY]: store.layout, [SETTINGS_KEY]: store.settings });
        if (store.settings.sync) await writeSync();
    } finally {
        setTimeout(() => { writing = false; }, 50);
    }
}
export function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 250);
}

export async function setWallpaper(dataUrl) {
    store.wallpaper = dataUrl;
    writing = true;
    try {
        if (dataUrl) await browser.storage.local.set({ [WALLPAPER_KEY]: dataUrl });
        else await browser.storage.local.remove(WALLPAPER_KEY);
    } finally {
        setTimeout(() => { writing = false; }, 50);
    }
}

browser.storage.onChanged.addListener(async (changes, area) => {
    if (writing || !store.settings) return;
    if (area === 'sync') {
        if (!store.settings.sync) return;
        const remote = await readSync();
        if (!remote) return;
        takeRemote(remote);
        writing = true;
        try { await browser.storage.local.set({ [LAYOUT_KEY]: store.layout, [SETTINGS_KEY]: store.settings }); }
        finally { setTimeout(() => { writing = false; }, 50); }
        notify();
        return;
    }
    if (area !== 'local') return;
    let changed = false;
    if (changes[LAYOUT_KEY]?.newValue) { store.layout = changes[LAYOUT_KEY].newValue; changed = true; }
    if (changes[SETTINGS_KEY]?.newValue) { store.settings = { ...firstSettings(), ...changes[SETTINGS_KEY].newValue }; changed = true; }
    if (WALLPAPER_KEY in changes) { store.wallpaper = changes[WALLPAPER_KEY].newValue || null; changed = true; }
    if (changed) notify();
});

export function desktops() {
    return store.settings.multi ? store.layout.desktops : [store.layout.desktops[0]];
}

export function placeOn(desk, ref, at) {
    const items = desktops()[Math.min(desk, desktops().length - 1)].items;
    const have = items.find(o => o.ref === ref);
    if (have) return { have: have.k };
    const it = { k: newKey('i'), ref };
    const spot = at && fits(items, it, at.c, at.r) ? at : freeCell(items, it);
    if (!spot) return { full: true };
    Object.assign(it, spot);
    items.push(it);
    return { placed: it.k };
}

export function currentDesk() {
    return desktops()[Math.min(store.page, desktops().length - 1)].items;
}

export function size(it) { return { w: it.w || 1, h: it.h || 1 }; }

export function axes() { return LAYOUTS[store.settings.grid] || LAYOUTS.fixed; }

export function bounds() {
    const { x, y } = axes();
    return {
        c0: x === 'both' ? -Infinity : 0, c1: x === 'stop' ? COLS : Infinity,
        r0: y === 'both' ? -Infinity : 0, r1: y === 'stop' ? ROWS : Infinity
    };
}

export function fits(items, it, c, r, ignore) {
    const { w, h } = size(it);
    const b = bounds();
    if (c < b.c0 || r < b.r0 || c + w > b.c1 || r + h > b.r1) return false;
    return !items.some(o => o !== it && o !== ignore && c < o.c + size(o).w && o.c < c + w && r < o.r + size(o).h && o.r < r + h);
}

export function freeCell(items, it) {
    const { x, y } = axes();
    const cols = x === 'stop' ? COLS : Math.max(store.viewCols, size(it).w);
    const rows = y === 'stop' ? ROWS : Math.max(0, ...items.map(o => o.r + size(o).h)) + 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (fits(items, it, c, r)) return { c, r };
    return null;
}

export function refit() {
    const b = bounds();
    let left = 0;
    for (const desk of store.layout.desktops) {
        const out = desk.items.filter(it => it.c < b.c0 || it.r < b.r0 || it.c + size(it).w > b.c1 || it.r + size(it).h > b.r1);
        const kept = desk.items.filter(it => !out.includes(it));
        for (const it of out) {
            const spot = freeCell(kept, it);
            if (spot) Object.assign(it, spot);
            else left++;
            kept.push(it);
        }
    }
    return left;
}

import { apply, cleanLayout, cleanSettings, cleanWallpaper, firstLayout, newKey, shownDesktops, COLS } from './state.js';

const KEYS = {
    layout: 'tabaq-layout',
    settings: 'tabaq-settings',
    wallpaper: 'tabaq-wallpaper',
    rev: 'tabaq-rev',
    sync: 'tabaq-sync-state',
    before: 'tabaq-before',
    pre: 'tabaq-pre-v2',
    lost: 'tabaq-lost'
};

export const view = { cols: COLS };

export const store = {
    layout: null,
    settings: null,
    wallpaper: null,
    syncState: { dirty: false, error: null },
    before: null,
    pre: null,
    lost: [],
    desktopIndex: 0,
};

let base = null;
let baseRev = -1;
const pending = [];
const drafts = new Map();
const newest = new Map();
let draftTimer = null;
let draftFirst = 0;
let draftFails = 0;
const DRAFT_WAIT = 400;
const DRAFT_MAX = 1500;
const DRAFT_RETRY = 5000;

const listeners = new Set();
export function onOutsideChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const syncListeners = new Set();
export function onSyncState(fn) { syncListeners.add(fn); return () => syncListeners.delete(fn); }
function notify() { for (const fn of listeners) fn(); }
const draftFailListeners = new Set();
const lostListeners = new Set();
export function onLost(fn) { lostListeners.add(fn); }
export function onDraftFail(fn) { draftFailListeners.add(fn); }

function rebuild() {
    const view = { layout: structuredClone(base.layout), settings: { ...base.settings } };
    for (const p of pending) apply(view, p.op);
    for (const [k, data] of drafts) apply(view, { t: 'data', k, data });
    store.layout = view.layout;
    store.settings = view.settings;
    if (store.desktopIndex >= shownDesktops(store).length) store.desktopIndex = 0;
}

function takeBase(layout, settings, rev) {
    if (rev < baseRev) return false;
    const s = cleanSettings(settings);
    base = { layout: cleanLayout(layout || firstLayout(), s), settings: s };
    baseRev = rev;
    return true;
}

export async function loadStore() {
    const got = await browser.storage.local.get(Object.values(KEYS));
    takeBase(got[KEYS.layout], got[KEYS.settings], Number(got[KEYS.rev]) || 0);
    store.wallpaper = cleanWallpaper(got[KEYS.wallpaper]);
    store.syncState = got[KEYS.sync] || { dirty: false, error: null };
    store.before = got[KEYS.before] || null;
    store.pre = got[KEYS.pre] || null;
    store.lost = got[KEYS.lost] || [];
    rebuild();
    if (!got[KEYS.layout]) send({ t: 'noop' }).catch(() => {});
}

function send(op) {
    return browser.runtime.sendMessage({ type: 'tabaq-op', op });
}

export function change(op) {
    const entry = { op };
    pending.push(entry);
    const view = { layout: structuredClone(store.layout), settings: { ...store.settings } };
    const now = apply(view, op);
    rebuild();
    notify();
    const done = send(op).then(r => {
        pending.splice(pending.indexOf(entry), 1);
        if (r && takeBase(r.layout, r.settings, r.rev)) { rebuild(); notify(); }
        return r?.result ?? now;
    }, e => {
        pending.splice(pending.indexOf(entry), 1);
        rebuild();
        notify();
        throw e;
    });
    return { now, done };
}

export function ask(op) {
    return send(op).then(r => {
        if (r && takeBase(r.layout, r.settings, r.rev)) { rebuild(); notify(); }
        return r?.result;
    });
}

export function draft(k, data) {
    drafts.set(k, data);
    newest.set(k, data);
    if (!draftFirst) draftFirst = Date.now();
    clearTimeout(draftTimer);
    const wait = draftFails ? DRAFT_RETRY : Math.max(0, Math.min(DRAFT_WAIT, draftFirst + DRAFT_MAX - Date.now()));
    draftTimer = setTimeout(flushDrafts, wait);
    rebuild();
}

export function flushDrafts() {
    clearTimeout(draftTimer);
    draftFirst = 0;
    const all = [...drafts];
    drafts.clear();
    for (const [k, data] of all) change({ t: 'data', k, data }).done.then(() => { draftFails = 0; }, () => {
        if (newest.get(k) !== data) return;
        draft(k, data);
        if (!draftFails++) for (const fn of draftFailListeners) fn();
    });
}

export function showDesktop(i) {
    const n = shownDesktops(store).length;
    store.desktopIndex = Math.max(0, Math.min(i, n - 1));
    notify();
}

export function setWallpaper(dataUrl) {
    return browser.runtime.sendMessage({ type: 'tabaq-wallpaper', dataUrl });
}

export function desktops() { return shownDesktops(store); }

export function currentItems() {
    const d = desktops();
    return d[Math.min(store.desktopIndex, d.length - 1)].items;
}

export function currentDeskId() {
    const d = desktops();
    return d[Math.min(store.desktopIndex, d.length - 1)].id;
}

export { newKey };

browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !base) return;
    let changed = false;
    if (KEYS.layout in changes || KEYS.settings in changes) {
        const rev = KEYS.rev in changes ? Number(changes[KEYS.rev].newValue) : baseRev;
        const layout = changes[KEYS.layout]?.newValue ?? base.layout;
        const settings = changes[KEYS.settings]?.newValue ?? base.settings;
        if (takeBase(layout, settings, rev)) changed = true;
    }
    if (KEYS.wallpaper in changes) { store.wallpaper = cleanWallpaper(changes[KEYS.wallpaper].newValue); changed = true; }
    if (KEYS.before in changes) { store.before = changes[KEYS.before].newValue || null; changed = true; }
    if (KEYS.pre in changes) { store.pre = changes[KEYS.pre].newValue || null; changed = true; }
    if (KEYS.lost in changes) {
        const had = store.lost[0]?.id;
        store.lost = changes[KEYS.lost].newValue || [];
        changed = true;
        if (store.lost[0] && store.lost[0].id !== had && store.lost[0].at > Date.now() - 60000) for (const fn of lostListeners) fn();
    }
    if (KEYS.sync in changes) {
        const prev = store.syncState;
        store.syncState = changes[KEYS.sync].newValue || { dirty: false, error: null };
        for (const fn of syncListeners) fn(store.syncState, prev);
    }
    if (changed) { rebuild(); notify(); }
});

addEventListener('pagehide', flushDrafts);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDrafts(); });

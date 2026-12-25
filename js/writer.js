import { apply, cleanLayout, cleanSettings, cleanWallpaper, firstLayout, firstSettings, sharedSettings, sameLayout, summary, isStarter, withLocal, mergeStates } from './state.js';

export const KEYS = {
    layout: 'tabaq-layout',
    settings: 'tabaq-settings',
    wallpaper: 'tabaq-wallpaper',
    rev: 'tabaq-rev',
    sync: 'tabaq-sync-state',
    before: 'tabaq-before',
    me: 'tabaq-instance',
    pre: 'tabaq-pre-v2'
};

const BASE = 'tabaq-sync-base';
const V2 = 'tabaq-v2-';
const META = V2 + 'meta';
const V2_SETTINGS = V2 + 'settings';
const LEGACY = 'tabaq-sync-';
const LEGACY_CHUNK = 2400;
const PART_BYTES = 6000;
const SYNC_WAIT = 800;
const BROKEN_WAIT = 10000;

let state = null;
let rev = 0;
let me = null;
let syncState = { dirty: false, error: null, at: 0 };
let queue = Promise.resolve();
let syncTimer = null;
let brokenTries = 0;

function run(task) {
    const p = queue.then(task);
    queue = p.catch(() => {});
    return p;
}

const bytes = s => new TextEncoder().encode(s).length;

function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36) + ':' + text.length;
}

async function load() {
    if (state) return;
    const got = await browser.storage.local.get(Object.values(KEYS));
    if (!got[KEYS.pre] && !(KEYS.rev in got) && (got[KEYS.layout] || got[KEYS.settings])) await keepPre(got);
    const settings = cleanSettings(got[KEYS.settings]);
    const fresh = !got[KEYS.layout];
    state = { layout: cleanLayout(got[KEYS.layout] || firstLayout(), settings), settings };
    rev = Number(got[KEYS.rev]) || 0;
    syncState = { dirty: false, error: null, at: 0, ...(got[KEYS.sync] || {}) };
    me = got[KEYS.me] || Math.random().toString(36).slice(2, 10);
    if (!got[KEYS.me]) await browser.storage.local.set({ [KEYS.me]: me });
    if (fresh) await commit();
    if (state.settings.sync) {
        if (syncState.dirty) scheduleSync(0);
        else run(() => pull());
    }
}

async function keepPre(got) {
    let sync = {};
    try {
        const all = await browser.storage.sync.get(null);
        for (const k of Object.keys(all)) if (k.startsWith(LEGACY)) sync[k] = all[k];
    } catch {}
    const pre = { at: Date.now(), layout: got[KEYS.layout] ?? null, settings: got[KEYS.settings] ?? null, sync };
    if (got[KEYS.wallpaper]) pre.wallpaper = got[KEYS.wallpaper];
    await browser.storage.local.set({ [KEYS.pre]: pre });
}

async function commit(extra = {}) {
    rev++;
    try {
        await browser.storage.local.set({ [KEYS.layout]: state.layout, [KEYS.settings]: state.settings, [KEYS.rev]: rev, ...extra });
    } catch (e) {
        state = null;
        throw e;
    }
}

async function setSyncState(next) {
    syncState = { ...syncState, ...next };
    await browser.storage.local.set({ [KEYS.sync]: syncState });
}

function snapshot(why, layout, settings) {
    return { [KEYS.before]: { at: Date.now(), why, layout, settings: sharedSettings(settings) } };
}

function reply(result) {
    return { result, rev, layout: state.layout, settings: state.settings };
}

export function change(op) {
    return run(async () => {
        await load();
        if (op.t === 'noop') return reply(null);
        if (op.t === 'sync-on') return reply(await syncOn(op.use));
        if (op.t === 'restore-before') return reply(await restoreBefore());
        if (op.t === 'restore-pre') return reply(await restorePre());
        const work = { layout: structuredClone(state.layout), settings: { ...state.settings } };
        const wasSync = state.settings.sync;
        const result = apply(work, op);
        const extra = op.t === 'replace' ? snapshot(op.why || 'バックアップから戻す前', state.layout, state.settings) : {};
        state = work;
        state.layout = cleanLayout(state.layout, state.settings);
        await commit(extra);
        if (wasSync && !state.settings.sync) {
            clearTimeout(syncTimer);
            await setSyncState({ dirty: false, error: null });
        } else if (state.settings.sync) {
            await setSyncState({ dirty: true });
            scheduleSync();
        }
        return reply(result);
    });
}

export async function current() {
    return run(async () => { await load(); return reply(null); });
}

function v2Keys(layout, settings, legacyHash) {
    const o = { [V2_SETTINGS]: sharedSettings(settings) };
    const desks = [];
    for (const d of layout.desktops) {
        let part = [];
        let n = 0;
        const flush = () => { o[`${V2}d-${d.id}-${n}`] = { items: part }; n++; part = []; };
        for (const it of d.items) {
            part.push(it);
            if (bytes(JSON.stringify(part)) > PART_BYTES && part.length > 1) { part.pop(); flush(); part.push(it); }
        }
        flush();
        desks.push({ id: d.id, n });
    }
    o[META] = { v: 2, by: me, at: Date.now(), desks, legacy: legacyHash };
    return o;
}

function legacyText(layout, settings) {
    return JSON.stringify({ settings: sharedSettings(settings), desktops: layout.desktops });
}

function legacyKeys(text) {
    const o = {};
    let n = 0;
    for (let i = 0; i < text.length; n++) {
        let end = Math.min(i + LEGACY_CHUNK, text.length);
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
        o[LEGACY + 'c' + n] = text.slice(i, end);
        i = end;
    }
    o[LEGACY + 'chunks'] = n;
    return o;
}

function readLegacy(got) {
    const n = got[LEGACY + 'chunks'];
    if (n) {
        let text = '';
        for (let i = 0; i < n; i++) {
            const c = got[LEGACY + 'c' + i];
            if (typeof c !== 'string') return { broken: true };
            text += c;
        }
        try {
            const data = JSON.parse(text);
            if (!Array.isArray(data.desktops)) return { broken: true };
            return { text, layout: { desktops: data.desktops }, settings: data.settings || {} };
        } catch { return { broken: true }; }
    }
    const m = got[LEGACY + 'n'];
    if (!m) return null;
    const desktops = [];
    for (let i = 0; i < m; i++) {
        const d = got[LEGACY + 'desk-' + i];
        if (!d) return { broken: true };
        desktops.push(d);
    }
    const settings = got[LEGACY + 'settings'] || {};
    return { text: JSON.stringify({ settings, desktops }), layout: { desktops }, settings };
}

function readV2(got) {
    const meta = got[META];
    if (!meta || meta.v !== 2 || !Array.isArray(meta.desks)) return null;
    const desktops = [];
    for (const d of meta.desks) {
        const items = [];
        for (let i = 0; i < d.n; i++) {
            const part = got[`${V2}d-${d.id}-${i}`];
            if (!part || !Array.isArray(part.items)) return { broken: true, meta };
            items.push(...part.items);
        }
        desktops.push({ id: d.id, items });
    }
    return { meta, layout: { desktops }, settings: got[V2_SETTINGS] || {} };
}

async function readRemote() {
    const got = await browser.storage.sync.get(null);
    const v2 = readV2(got);
    const legacy = readLegacy(got);
    if (legacy && !legacy.broken && hash(legacy.text) !== v2?.meta?.legacy) return { ...legacy, fromLegacy: true, got };
    if (v2) return { ...v2, got };
    if (legacy) return { ...legacy, fromLegacy: true, got };
    return { none: true, got };
}

const plainState = s => ({ layout: s.layout, settings: sharedSettings(s.settings) });
const sameState = (a, b) => sameLayout(a.layout, b.layout) && JSON.stringify(sharedSettings(a.settings)) === JSON.stringify(sharedSettings(b.settings));

async function lastSynced() {
    return (await browser.storage.local.get(BASE))[BASE] || null;
}

async function markSynced(next) {
    const was = next && await lastSynced();
    if (was && sameState(was, next)) return;
    if (!next) await browser.storage.local.remove(BASE);
    else await browser.storage.local.set({ [BASE]: { ...plainState(next), earlier: was ? { layout: was.layout, settings: was.settings } : null } });
}

async function mixIn(remote) {
    const base = await lastSynced();
    if (!base) return false;
    const theirs = remoteState(remote);
    if (sameState(theirs, base)) return false;
    const from = sameState(state, base) ? base.earlier : base;
    if (!from) return false;
    const next = mergeStates(from, plainState(state), plainState(theirs));
    const settings = withLocal(next.settings, state.settings);
    state = { layout: cleanLayout(next.layout, settings), settings };
    await commit();
    await markSynced(theirs);
    return true;
}

function remoteState(remote) {
    const settings = withLocal(remote.settings, state.settings);
    return { layout: cleanLayout(remote.layout, settings), settings };
}

async function pull() {
    await load();
    if (!state.settings.sync) return;
    let remote;
    try { remote = await readRemote(); } catch (e) { await setSyncState({ error: '同期の中身を読めませんでした: ' + e.message }); return; }
    if (remote.none) { await setSyncState({ dirty: true }); scheduleSync(0); return; }
    if (remote.broken) {
        if (brokenTries++ < 2) { setTimeout(() => run(() => pull()), BROKEN_WAIT); return; }
        await setSyncState({ error: '同期の中身が途中までしか届いていないため、この Firefox の並びで書き直しました', dirty: true });
        scheduleSync(0);
        return;
    }
    brokenTries = 0;
    if (!remote.fromLegacy && remote.meta.by === me && remote.meta.at === syncState.at) return;
    if (syncState.dirty) { await mixIn(remote); scheduleSync(); return; }
    if (remote.meta && remote.meta.at <= syncState.at && await mixIn(remote)) { await setSyncState({ dirty: true }); scheduleSync(); return; }
    const next = remoteState(remote);
    const changed = !sameLayout(next.layout, state.layout) || JSON.stringify(sharedSettings(next.settings)) !== JSON.stringify(sharedSettings(state.settings));
    if (changed) { state = next; await commit(); }
    await markSynced(next);
    if (remote.meta) await setSyncState({ at: remote.meta.at });
    if (remote.fromLegacy) { await setSyncState({ dirty: true }); scheduleSync(); }
}

function scheduleSync(wait = SYNC_WAIT) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => run(() => push()), wait);
}

async function push() {
    await load();
    if (!state.settings.sync || !syncState.dirty) return;
    let got;
    try { got = await browser.storage.sync.get(null); } catch (e) { await setSyncState({ error: '同期を読めませんでした: ' + e.message }); return; }
    const v2 = readV2(got);
    if (v2 && !v2.broken && !(v2.meta.by === me && v2.meta.at === syncState.at)) await mixIn(v2);
    const ltext = legacyText(state.layout, state.settings);
    const lkeys = legacyKeys(ltext);
    let o = { ...v2Keys(state.layout, state.settings, hash(ltext)), ...lkeys };
    const stale = k => (k.startsWith(V2) || k.startsWith(LEGACY)) && !(k in o);
    try {
        await writeKeys(o, Object.keys(got).filter(stale));
    } catch {
        const old = readLegacy(got);
        o = v2Keys(state.layout, state.settings, old && !old.broken ? hash(old.text) : null);
        try {
            await writeKeys(o, Object.keys(got).filter(k => k.startsWith(V2) && !(k in o)));
        } catch (e) {
            await setSyncState({ error: `同期できませんでした（${e.message}）。Firefox の同期に保存できる大きさ（全部で約100KB、1項目8KB）を超えているかもしれません。この Firefox には保存してあります` });
            return;
        }
    }
    await markSynced(state);
    await setSyncState({ dirty: false, error: null, at: o[META].at });
}

async function writeKeys(o, stale) {
    const { [META]: meta, ...rest } = o;
    await browser.storage.sync.set(rest);
    await browser.storage.sync.set({ [META]: meta });
    if (stale.length) await browser.storage.sync.remove(stale);
}

async function syncOn(use) {
    let remote;
    try { remote = await readRemote(); } catch (e) { return { error: '同期の中身を読めませんでした: ' + e.message }; }
    if (use !== 'ask') await markSynced(null);
    const turnOn = async (extra = {}) => {
        state.settings = { ...state.settings, sync: true };
        await commit(extra);
    };
    if (remote.none || remote.broken) {
        await turnOn();
        await setSyncState({ dirty: true, error: null });
        scheduleSync(0);
        return { on: true, wrote: true };
    }
    const next = remoteState(remote);
    const same = sameLayout(next.layout, state.layout);
    if (use === 'ask' && !same && !isStarter(state.layout)) {
        return { ask: true, local: summary(state.layout), remote: summary(next.layout) };
    }
    if (use === 'local') {
        await turnOn(snapshot('同期の並びをこの Firefox の並びで置き換える前（同期にあった並び）', next.layout, next.settings));
        await setSyncState({ dirty: true, error: null });
        scheduleSync(0);
        return { on: true, wrote: true };
    }
    const extra = same ? {} : snapshot('同期の並びに揃える前', state.layout, state.settings);
    state = { layout: next.layout, settings: { ...next.settings, sync: true } };
    await commit(extra);
    await markSynced(next);
    await setSyncState({ dirty: !!remote.fromLegacy, error: null, at: remote.meta?.at || 0 });
    if (remote.fromLegacy) scheduleSync(0);
    return { on: true, took: !same };
}

async function restoreBefore() {
    const got = await browser.storage.local.get(KEYS.before);
    const b = got[KEYS.before];
    if (!b) return { none: true };
    const settings = withLocal(b.settings, state.settings);
    const extra = snapshot('戻す前', state.layout, state.settings);
    state = { layout: cleanLayout(b.layout, settings), settings };
    await commit(extra);
    if (state.settings.sync) { await setSyncState({ dirty: true }); scheduleSync(); }
    return { restored: true };
}

async function restorePre() {
    const got = await browser.storage.local.get(KEYS.pre);
    const p = got[KEYS.pre];
    if (!p?.layout) return { none: true };
    const settings = withLocal(p.settings, state.settings);
    const extra = snapshot('更新前の並びに戻す前', state.layout, state.settings);
    state = { layout: cleanLayout(p.layout, settings), settings };
    await commit(extra);
    if (state.settings.sync) { await setSyncState({ dirty: true }); scheduleSync(); }
    return { restored: true };
}

export function listen() {
    browser.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync') {
            if (Object.keys(changes).some(k => k.startsWith(V2) || k.startsWith(LEGACY))) run(() => pull());
            return;
        }
        if (area === 'local' && KEYS.rev in changes && Number(changes[KEYS.rev].newValue) > rev) {
            run(() => { if (state && Number(changes[KEYS.rev].newValue) > rev) state = null; });
        }
    });
}

export function setWallpaperData(dataUrl) {
    const v = cleanWallpaper(dataUrl);
    return v ? browser.storage.local.set({ [KEYS.wallpaper]: v }) : browser.storage.local.remove(KEYS.wallpaper);
}

export { firstSettings };

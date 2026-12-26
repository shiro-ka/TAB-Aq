import { apply, cleanLayout, cleanSettings, cleanWallpaper, firstLayout, firstSettings, sharedSettings, sameLayout, summary, isStarter, withLocal } from './state.js';
import { merge, later, noStamps, restamp, stampFrom, sameStamps } from './merge.js';
import { flatten, isSvg } from './picture.js';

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
const STAMPS = 'tabaq-sync-stamps';
const V2 = 'tabaq-v2-';
const META = V2 + 'meta';
const V2_SETTINGS = V2 + 'settings';
const LONG = V2 + 't-';
const LEGACY = 'tabaq-sync-';
const PART_BYTES = 6000;
const PIECE = 1800;
const SYNC_WAIT = 800;
const BROKEN_WAIT = 10000;

let state = null;
let stamps = null;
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
    const got = await browser.storage.local.get([...Object.values(KEYS), BASE, STAMPS]);
    if (!got[KEYS.pre] && !(KEYS.rev in got) && (got[KEYS.layout] || got[KEYS.settings])) await keepPre(got);
    const settings = cleanSettings(got[KEYS.settings]);
    const fresh = !got[KEYS.layout];
    state = { layout: cleanLayout(got[KEYS.layout] || firstLayout(), settings), settings };
    rev = Number(got[KEYS.rev]) || 0;
    syncState = { dirty: false, error: null, at: 0, ...(got[KEYS.sync] || {}) };
    me = got[KEYS.me] || Math.random().toString(36).slice(2, 10);
    if (!got[KEYS.me]) await browser.storage.local.set({ [KEYS.me]: me });
    stamps = null;
    if (settings.sync) stamps = got[STAMPS] ? { ...noStamps(), ...got[STAMPS] } : got[BASE] ? restamp(noStamps(), got[BASE], state) : noStamps();
    if (fresh) await commit();
    if (isSvg(got[KEYS.wallpaper])) redraw(got[KEYS.wallpaper]);
    if (state.settings.sync) {
        if (syncState.dirty) scheduleSync(0);
        else run(() => pull());
    }
}

async function redraw(svg) {
    const image = cleanWallpaper(await flatten(svg));
    if (!image) return;
    const now = (await browser.storage.local.get(KEYS.wallpaper))[KEYS.wallpaper];
    if (now === svg) await browser.storage.local.set({ [KEYS.wallpaper]: image });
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

async function commit(extra = {}, from = null) {
    rev++;
    if (!state.settings.sync) stamps = null;
    else if (from) stamps = restamp(stamps || noStamps(), from, state);
    try {
        await browser.storage.local.set({ [KEYS.layout]: state.layout, [KEYS.settings]: state.settings, [KEYS.rev]: rev, [STAMPS]: stamps, ...extra });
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
        const from = state;
        const wasSync = from.settings.sync;
        const result = apply(work, op);
        const extra = op.t === 'replace' ? snapshot(op.why || 'バックアップから戻す前', state.layout, state.settings) : {};
        state = work;
        state.layout = cleanLayout(state.layout, state.settings);
        await commit(extra, from);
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

function pack(entries, join) {
    const out = [];
    let part = [];
    for (const e of entries) {
        part.push(e);
        if (part.length > 1 && bytes(JSON.stringify(join(part))) > PART_BYTES) { part.pop(); out.push(join(part)); part = [e]; }
    }
    out.push(join(part));
    return out;
}

const byName = (a, b) => a < b ? -1 : 1;
const sorted = o => Object.entries(o).sort(([a], [b]) => byName(a, b));

const deskPart = list => ({ items: list.map(e => e.it), at: list.map(e => e.at) });

function shorten(it, long) {
    if (bytes(JSON.stringify(deskPart([{ it, at: 0 }]))) <= PART_BYTES) return it;
    const text = JSON.stringify(it);
    const of = hash(text);
    const pieces = cut(text, PIECE);
    pieces.forEach((p, i) => { long[`${LONG}${of}-${i}`] = p; });
    return { k: it.k, of, n: pieces.length };
}

function lengthen(it, got) {
    if (typeof it?.of !== 'string') return it;
    let text = '';
    for (let i = 0; i < it.n; i++) text += got[`${LONG}${it.of}-${i}`];
    return hash(text) === it.of ? JSON.parse(text) : null;
}

function v2Keys(layout, settings) {
    const o = { [V2_SETTINGS]: { ...sharedSettings(settings), at: Object.fromEntries(sorted(stamps.settings)) } };
    const long = {};
    const desks = layout.desktops.map(d => {
        const items = [...d.items].sort((a, b) => byName(a.k, b.k));
        const parts = pack(items.map(it => ({ it: shorten(it, long), at: stamps.items[it.k] || 0 })), deskPart);
        parts.forEach((p, i) => { o[`${V2}d-${d.id}-${i}`] = p; });
        return { id: d.id, n: parts.length, at: stamps.desks[d.id] || 0 };
    });
    const gone = pack(sorted(stamps.gone), Object.fromEntries);
    gone.forEach((p, i) => { o[V2 + 'gone-' + i] = p; });
    const at = Math.max(Date.now(), stamps.clock, syncState.at + 1);
    Object.assign(o, long);
    o[META] = { v: Object.keys(long).length ? 3 : 2, by: me, at, desks, gone: gone.length, deskGone: stamps.deskGone, order: stamps.order, seen: stamps.seen };
    return o;
}

function cut(text, size) {
    const out = [];
    for (let i = 0; i < text.length;) {
        let end = Math.min(i + size, text.length);
        const last = text.charCodeAt(end - 1);
        if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
        out.push(text.slice(i, end));
        i = end;
    }
    return out;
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
    if (!meta || ![2, 3].includes(meta.v) || !Array.isArray(meta.desks)) return null;
    const known = noStamps();
    let broken = false;
    let stamped = 'order' in meta;
    const found = new Map();
    const listed = [];
    const take = (it, at, desk) => {
        if (!it || typeof it.k !== 'string') return;
        const next = { v: { desk, it }, t: at || 0 };
        found.set(it.k, later(found.get(it.k), next));
    };
    for (const d of meta.desks) {
        known.desks[d.id] = d.at || 0;
        for (let i = 0; i < d.n; i++) {
            const part = got[`${V2}d-${d.id}-${i}`];
            if (!Array.isArray(part?.items)) { broken = true; continue; }
            if (!Array.isArray(part.at)) stamped = false;
            part.items.forEach((short, j) => {
                if (short?.of) listed.push(short.of);
                const it = lengthen(short, got);
                if (it) take(it, part.at?.[j], d.id);
                else broken = true;
            });
        }
    }
    for (const [k, { t }] of found) known.items[k] = t;
    const desktops = meta.desks.map(d => ({ id: d.id, items: [...found.values()].filter(x => x.v.desk === d.id).map(x => x.v.it) }));
    const { at, ...settings } = got[V2_SETTINGS] || {};
    known.settings = at || {};
    for (let i = 0; i < (meta.gone || 0); i++) {
        const part = got[V2 + 'gone-' + i];
        if (part) Object.assign(known.gone, part);
        else broken = true;
    }
    Object.assign(known, { deskGone: meta.deskGone || {}, order: meta.order || 0, seen: { ...meta.seen, [meta.by]: meta.at } });
    known.clock = Math.max(meta.at, ...Object.values(known.items), ...Object.values(known.gone), ...Object.values(known.settings));
    return { meta, broken, listed, layout: { desktops }, settings: got[V2_SETTINGS] ? settings : null, stamps: stamped ? known : null };
}

async function readRemote() {
    const got = await browser.storage.sync.get(null);
    const v2 = readV2(got);
    const old = readLegacy(got);
    const older = old && !old.broken && hash(old.text) !== v2?.meta.legacy ? old : null;
    if (v2) return { ...v2, older, got };
    if (old) return { ...old, stamps: null, older: null, got };
    return { none: true, got };
}

const plainState = s => ({ layout: s.layout, settings: sharedSettings(s.settings) });
const sameState = (a, b) => sameLayout(a.layout, b.layout) && JSON.stringify(sharedSettings(a.settings)) === JSON.stringify(sharedSettings(b.settings));

async function lastSynced() {
    return (await browser.storage.local.get(BASE))[BASE] || null;
}

async function markSynced(next) {
    if (!next) await browser.storage.local.remove(BASE);
    else await browser.storage.local.set({ [BASE]: plainState(next) });
}

async function mixIn(remote) {
    if (!remote.layout) return { behind: true };
    const base = await lastSynced();
    const theirs = remoteState(remote);
    if (!base && !remote.stamps && !remote.broken && !syncState.dirty) {
        if (!sameState(theirs, state)) { state = theirs; stamps = noStamps(); await commit(); }
        return { behind: true };
    }
    let mixed = { ...state, stamps };
    const take = other => {
        const next = merge(mixed, other, me, remote.meta?.by);
        const settings = withLocal(next.settings, state.settings);
        mixed = { layout: next.layout, settings, stamps: next.stamps, lost: [...(mixed.lost || []), ...next.lost] };
    };
    if (remote.stamps) take({ layout: remote.layout, settings: theirs.settings, stamps: remote.stamps });
    else take({ ...theirs, stamps: stampFrom(base, theirs, remote.meta?.at) });
    if (remote.older) {
        const older = remoteState(remote.older);
        take({ ...older, stamps: stampFrom(base, older) });
    }
    if (mixed.lost.length || !sameState(mixed, state) || !sameStamps(mixed.stamps, stamps)) {
        const extra = mixed.lost.length ? snapshot('同じ所をほかの Firefox でも変えていて、新しいほうに合わせる前', putBack(state.layout, mixed.lost), state.settings) : {};
        state = { layout: mixed.layout, settings: mixed.settings };
        stamps = mixed.stamps;
        await commit(extra);
    } else stamps = mixed.stamps;
    return { behind: !remote.stamps || remote.broken || !!remote.older || !sameState(theirs, state) || !sameStamps(remote.stamps, stamps) };
}

function putBack(layout, lost) {
    const keys = new Set(lost.map(x => x.it.k));
    const desktops = layout.desktops.map(d => ({ id: d.id, items: [...d.items.filter(it => !keys.has(it.k)), ...lost.filter(x => x.desk === d.id).map(x => x.it)] }));
    for (const x of lost) if (!desktops.some(d => d.id === x.desk)) desktops[0].items.push(x.it);
    return cleanLayout({ desktops }, state.settings);
}

function remoteState(remote) {
    const settings = remote.settings ? withLocal(remote.settings, state.settings) : state.settings;
    return { layout: cleanLayout(remote.layout, settings), settings };
}

async function pull() {
    await load();
    if (!state.settings.sync) return;
    let remote;
    try { remote = await readRemote(); } catch (e) { await setSyncState({ error: '同期の中身を読めませんでした: ' + e.message }); return; }
    if (remote.none) { await setSyncState({ dirty: true }); scheduleSync(0); return; }
    if (remote.broken && brokenTries++ < 2) { setTimeout(() => run(() => pull()), BROKEN_WAIT); return; }
    if (!remote.broken) brokenTries = 0;
    await settle(remote);
    if (syncState.dirty) scheduleSync(remote.broken ? 0 : undefined);
}

async function settle(remote) {
    const { behind } = await mixIn(remote);
    if (behind) { await setSyncState({ dirty: true }); return; }
    if (!syncState.dirty && !syncState.error && syncState.at === remote.meta.at) return;
    await markSynced(state);
    await setSyncState({ dirty: false, error: null, at: remote.meta.at });
}

function scheduleSync(wait = SYNC_WAIT) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => run(() => push()), wait);
}

const longOf = key => key.slice(LONG.length, key.lastIndexOf('-'));

async function push() {
    await load();
    if (!state.settings.sync || !syncState.dirty) return;
    let remote;
    try { remote = await readRemote(); } catch (e) { await setSyncState({ error: '同期を読めませんでした: ' + e.message }); return; }
    if (!remote.none) {
        await settle(remote);
        if (!syncState.dirty) return;
    }
    const o = v2Keys(state.layout, state.settings);
    const done = new Set([...(remote.listed || []), ...(syncState.wrote || [])]);
    try {
        await writeKeys(o, Object.keys(remote.got).filter(k => !(k in o) && (k.startsWith(LONG) ? done.has(longOf(k)) : k.startsWith(V2) || k.startsWith(LEGACY))));
    } catch (e) {
        await setSyncState({ error: `同期できませんでした（${e.message}）。Firefox の同期に保存できる大きさ（全部で約100KB）を超えているかもしれません。この Firefox には保存してあります` });
        return;
    }
    await markSynced(state);
    await setSyncState({ dirty: false, error: null, at: o[META].at, wrote: [...new Set(Object.keys(o).filter(k => k.startsWith(LONG)).map(longOf))] });
}

async function writeKeys(o, stale) {
    const { [META]: meta, ...rest } = o;
    const old = stale.filter(k => k.startsWith(LEGACY));
    if (old.length) await browser.storage.sync.remove(old);
    await browser.storage.sync.set(rest);
    await browser.storage.sync.set({ [META]: meta });
    if (stale.length) await browser.storage.sync.remove(stale);
}

async function syncOn(use) {
    let remote;
    try { remote = await readRemote(); } catch (e) { return { error: '同期の中身を読めませんでした: ' + e.message }; }
    if (use !== 'ask') await markSynced(null);
    const turnOn = async (extra = {}, known = noStamps(), from = null) => {
        state = { ...state, settings: { ...state.settings, sync: true } };
        stamps = known;
        await commit(extra, from);
    };
    if (remote.none || remote.broken) {
        await turnOn();
        await setSyncState({ dirty: true, error: null });
        scheduleSync(0);
        return { on: true, wrote: true };
    }
    const next = remoteState(remote.older || remote);
    const known = remote.older && remote.layout ? restamp(remote.stamps || noStamps(), remoteState(remote), next) : remote.stamps || noStamps();
    const same = sameLayout(next.layout, state.layout);
    if (use === 'ask' && !same && !isStarter(state.layout)) {
        return { ask: true, local: summary(state.layout), remote: summary(next.layout) };
    }
    if (use === 'local') {
        await turnOn(snapshot('同期の並びをこの Firefox の並びで置き換える前（同期にあった並び）', next.layout, next.settings), known, next);
        await setSyncState({ dirty: true, error: null });
        scheduleSync(0);
        return { on: true, wrote: true };
    }
    const extra = same ? {} : snapshot('同期の並びに揃える前', state.layout, state.settings);
    state = { layout: next.layout, settings: { ...next.settings, sync: true } };
    stamps = known;
    await commit(extra);
    await markSynced(next);
    const behind = !remote.stamps || !!remote.older;
    await setSyncState({ dirty: behind, error: null, at: remote.meta?.at || 0 });
    if (behind) scheduleSync(0);
    return { on: true, took: !same };
}

async function restoreBefore() {
    const got = await browser.storage.local.get(KEYS.before);
    const b = got[KEYS.before];
    if (!b) return { none: true };
    const settings = withLocal(b.settings, state.settings);
    const from = state;
    const extra = snapshot('戻す前', state.layout, state.settings);
    state = { layout: cleanLayout(b.layout, settings), settings };
    await commit(extra, from);
    if (state.settings.sync) { await setSyncState({ dirty: true }); scheduleSync(); }
    return { restored: true };
}

async function restorePre() {
    const got = await browser.storage.local.get(KEYS.pre);
    const p = got[KEYS.pre];
    if (!p?.layout) return { none: true };
    const settings = withLocal(p.settings, state.settings);
    const from = state;
    const extra = snapshot('更新前の並びに戻す前', state.layout, state.settings);
    state = { layout: cleanLayout(p.layout, settings), settings };
    await commit(extra, from);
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

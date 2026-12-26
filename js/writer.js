import { apply, cleanLayout, cleanSettings, cleanWallpaper, firstLayout, firstSettings, sharedSettings, sameLayout, summary, isStarter, tidyLayout, withLocal } from './state.js';
import { merge, record, join, itemOf, noStamps, restamp, stampFrom, sameStamps } from './merge.js';
import { flatten, isSvg } from './picture.js';

export const KEYS = {
    layout: 'tabaq-layout',
    settings: 'tabaq-settings',
    wallpaper: 'tabaq-wallpaper',
    rev: 'tabaq-rev',
    sync: 'tabaq-sync-state',
    before: 'tabaq-before',
    me: 'tabaq-instance',
    pre: 'tabaq-pre-v2',
    lost: 'tabaq-lost'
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
const MOST_LOST = 20;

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

async function withLost(texts) {
    if (!texts.length) return {};
    const old = (await browser.storage.local.get(KEYS.lost))[KEYS.lost] || [];
    const fresh = [...new Set(texts)].filter(text => !old.some(x => x.text === text)).map((text, i) => ({ id: Date.now().toString(36) + i, at: Date.now(), text }));
    return { [KEYS.lost]: [...fresh, ...old].slice(0, MOST_LOST) };
}

async function forgetLost(id) {
    const old = (await browser.storage.local.get(KEYS.lost))[KEYS.lost] || [];
    await browser.storage.local.set({ [KEYS.lost]: old.filter(x => x.id !== id) });
    return { forgot: true };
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
        if (op.t === 'forget-lost') return reply(await forgetLost(op.id));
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
            await setSyncState({ dirty: false, error: null, choose: null });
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

function deskPart(list) {
    const part = { items: list.map(e => e.it), at: list.map(e => e.at) };
    if (list.some(e => e.written !== undefined)) part.written = list.map(e => e.written ?? null);
    if (stamps.root) part.root = stamps.root;
    return part;
}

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
        const parts = pack(items.map(it => ({ it: shorten(it, long), at: stamps.items[it.k] || 0, written: stamps.data[it.k] })), deskPart);
        parts.forEach((p, i) => { o[`${V2}d-${d.id}-${i}`] = p; });
        return { id: d.id, n: parts.length, at: stamps.desks[d.id] || 0 };
    });
    const gone = pack(sorted(stamps.gone), Object.fromEntries);
    gone.forEach((p, i) => { o[V2 + 'gone-' + i] = p; });
    const at = Math.max(Date.now(), stamps.clock, syncState.at + 1);
    Object.assign(o, long);
    o[META] = { v: Object.keys(long).length ? 3 : 2, by: me, at, desks, gone: gone.length, deskGone: stamps.deskGone, order: stamps.order, seen: stamps.seen, root: stamps.root };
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
    const root = meta.root || '';
    const known = noStamps(root);
    let broken = false;
    let stamped = 'order' in meta;
    const found = new Map();
    const listed = [];
    const take = (it, at, written, desk) => {
        if (it && typeof it.k === 'string') found.set(it.k, join(found.get(it.k), record(desk, it, at || 0, written)));
    };
    for (const d of meta.desks) {
        known.desks[d.id] = d.at || 0;
        for (let i = 0; i < d.n; i++) {
            const part = got[`${V2}d-${d.id}-${i}`];
            if (!Array.isArray(part?.items) || (part.root || '') !== root) { broken = true; continue; }
            if (!Array.isArray(part.at)) stamped = false;
            part.items.forEach((short, j) => {
                if (short?.of) listed.push(short.of);
                const it = lengthen(short, got);
                if (it) take(it, part.at?.[j], part.written?.[j], d.id);
                else broken = true;
            });
        }
    }
    for (const [k, x] of found) {
        known.items[k] = x.t;
        if (x.written !== x.t) known.data[k] = x.written;
    }
    const desktops = meta.desks.map(d => ({ id: d.id, items: [...found.values()].filter(x => x.place.desk === d.id).map(itemOf) }));
    const { at, ...settings } = got[V2_SETTINGS] || {};
    known.settings = at || {};
    for (let i = 0; i < (meta.gone || 0); i++) {
        const part = got[V2 + 'gone-' + i];
        if (part) Object.assign(known.gone, part);
        else broken = true;
    }
    Object.assign(known, { deskGone: meta.deskGone || {}, order: meta.order || 0, seen: { ...meta.seen, [meta.by]: meta.at } });
    known.clock = Math.max(meta.at, ...Object.values(known.items), ...Object.values(known.data), ...Object.values(known.gone), ...Object.values(known.settings));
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

const newRoot = () => Date.now().toString(36).padStart(9, '0') + '-' + me;
const differs = (a, b) => ({ layout: !sameLayout(a.layout, b.layout), settings: JSON.stringify(sharedSettings(a.settings)) !== JSON.stringify(sharedSettings(b.settings)) });
const compare = (mine, theirs) => ({ local: summary(mine.layout), remote: summary(theirs.layout), layout: differs(mine, theirs).layout });

async function meet(remote) {
    const root = remote.meta?.root || '';
    if (root === stamps.root) return null;
    const theirs = placed(remote.older || remote);
    const [own, other] = [state, theirs].map(isStarter);
    if (own === other ? stamps.root < root : other) return { behind: true };
    if (!own && !sameState(state, theirs)) return { choose: compare(state, theirs) };
    state = theirs;
    stamps = remote.older || !remote.stamps ? noStamps(root) : remote.stamps;
    await commit();
    await markSynced(null);
    return null;
}

async function mixIn(remote) {
    if (!remote.layout) return { behind: true };
    const met = await meet(remote);
    if (met) return met;
    const base = await lastSynced();
    const theirs = remoteState(remote);
    if (!base && !remote.stamps && !remote.broken && !syncState.dirty) {
        if (!sameState(theirs, state)) { state = placed(remote); stamps = noStamps(); await commit(); }
        return { behind: true };
    }
    let mixed = { ...state, stamps };
    const take = other => {
        const next = merge(mixed, other, me, remote.meta?.by);
        const settings = withLocal(next.settings, state.settings);
        mixed = { layout: next.layout, settings, stamps: next.stamps, lost: [...(mixed.lost || []), ...next.lost] };
    };
    if (remote.stamps) take({ ...theirs, stamps: remote.stamps });
    else take({ ...theirs, stamps: stampFrom(base, theirs, remote.meta?.at) });
    if (remote.older) {
        const older = remoteState(remote.older);
        take({ ...older, stamps: stampFrom(base, older) });
    }
    if (mixed.lost.length || !sameState(mixed, state) || !sameStamps(mixed.stamps, stamps)) {
        const extra = await withLost(mixed.lost);
        state = { layout: mixed.layout, settings: mixed.settings };
        stamps = mixed.stamps;
        await commit(extra);
    } else stamps = mixed.stamps;
    return { behind: !remote.stamps || remote.broken || !!remote.older || !sameState(theirs, state) || !sameStamps(remote.stamps, stamps) };
}

function remoteState(remote) {
    const settings = remote.settings ? withLocal(remote.settings, state.settings) : state.settings;
    return { layout: tidyLayout(remote.layout), settings };
}

function placed(remote) {
    const { layout, settings } = remoteState(remote);
    return { layout: cleanLayout(layout, settings), settings };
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
    if (syncState.dirty && !syncState.choose) scheduleSync(remote.broken ? 0 : undefined);
}

async function settle(remote) {
    const { behind, choose = null } = await mixIn(remote);
    if (choose || syncState.choose) await setSyncState({ choose });
    if (choose) return;
    if (remote.meta && remote.meta.by !== me && !syncState.met) await setSyncState({ met: true });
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
        if (!syncState.dirty || syncState.choose) return;
    }
    const o = v2Keys(state.layout, state.settings);
    const done = new Set([...(remote.listed || []), ...(syncState.wrote || [])]);
    const stale = Object.keys(remote.got).filter(k => !(k in o) && (k.startsWith(LONG) ? done.has(longOf(k)) : k.startsWith(V2) || k.startsWith(LEGACY)));
    try {
        try {
            await writeKeys(o, stale);
        } catch (e) {
            if (!stale.length) throw e;
            await browser.storage.sync.remove(stale);
            await writeKeys(o, []);
        }
    } catch (e) {
        await setSyncState({ error: `同期できませんでした（${e.message}）。Firefox の同期に保存できる大きさ（全部で約100KB）を超えているかもしれません。この Firefox には保存してあります` });
        return;
    }
    await markSynced(state);
    await setSyncState({ dirty: false, error: null, choose: null, at: o[META].at, wrote: [...new Set(Object.keys(o).filter(k => k.startsWith(LONG)).map(longOf))] });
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
    const turnOn = async (extra, known, from = null) => {
        state = { ...state, settings: { ...state.settings, sync: true } };
        stamps = known;
        await commit(extra, from);
    };
    if (remote.none || remote.broken) {
        await turnOn({}, noStamps(newRoot()));
        await setSyncState({ dirty: !!remote.none, error: null, choose: null, met: false });
        if (remote.none) scheduleSync(0);
        else setTimeout(() => run(() => pull()), 0);
        return { on: true, wrote: true };
    }
    const next = placed(remote.older || remote);
    const known = remote.older && remote.layout ? restamp(remote.stamps || noStamps(), remoteState(remote), next) : remote.stamps || noStamps();
    const same = sameState(next, state);
    if (use === 'ask' && !same && !isStarter(state)) return { ask: true, ...compare(state, next) };
    const met = remote.meta?.by !== me;
    if (use === 'local') {
        await turnOn(snapshot('同期の並びをこの Firefox の並びで置き換える前（同期にあった並び）', next.layout, next.settings), known, next);
        await setSyncState({ dirty: true, error: null, choose: null, met });
        scheduleSync(0);
        return { on: true, wrote: true };
    }
    const extra = same ? {} : snapshot('同期の並びに揃える前', state.layout, state.settings);
    state = { layout: next.layout, settings: { ...next.settings, sync: true } };
    stamps = known;
    await commit(extra);
    await markSynced(next);
    const behind = !remote.stamps || !!remote.older;
    await setSyncState({ dirty: behind, error: null, choose: null, met, at: remote.meta?.at || 0 });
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

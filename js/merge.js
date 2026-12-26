import { cleanLayout, sharedSettings } from './state.js';

const KEEP_GONE = 90 * 24 * 60 * 60 * 1000;
const MOST_GONE = 400;

const text = v => JSON.stringify(v ?? null);

export const noStamps = (root = '') => ({ root, clock: 0, items: {}, data: {}, gone: {}, settings: {}, desks: {}, deskGone: {}, order: 0, seen: {} });

const newer = (t, v, u, w) => t !== u ? t > u : text(v) >= text(w);

export function record(desk, { k, ref, widget, c, r, w, h, data }, t = 0, written = null) {
    return { k, place: { desk, ref, widget, c, r, w, h }, t, data, written: written ?? t };
}

export function join(a, b) {
    if (!a || !b) return a || b;
    const p = newer(a.t, a.place, b.t, b.place) ? a : b;
    const d = newer(a.written, a.data, b.written, b.data) ? a : b;
    return { k: a.k, place: p.place, t: p.t, data: d.data, written: d.written };
}

export function itemOf({ k, place: { desk, ...place }, data }) {
    return { k, ...place, data };
}

function recordsOf(layout, stamps) {
    const out = new Map();
    for (const d of layout.desktops) for (const it of d.items) out.set(it.k, record(d.id, it, stamps?.items[it.k] || 0, stamps?.data[it.k]));
    return out;
}

const deskIds = layout => layout.desktops.map(d => d.id);

export function restamp(stamps, from, to, now = Date.now()) {
    const at = Math.max(now, stamps.clock + 1);
    const next = { ...noStamps(), ...structuredClone(stamps) };
    let touched = false;
    const [before, after] = [from, to].map(s => recordsOf(s.layout));
    for (const [k, x] of after) {
        const was = before.get(k);
        const moved = !was || text(was.place) !== text(x.place);
        const wrote = !was || text(was.data) !== text(x.data);
        if (!moved && !wrote) continue;
        if (moved && wrote) delete next.data[k];
        else if (wrote) next.data[k] = at;
        else if (x.data !== undefined) next.data[k] ??= next.items[k] || 0;
        if (moved) next.items[k] = at;
        delete next.gone[k];
        touched = true;
    }
    for (const k of before.keys()) if (!after.has(k)) { next.gone[k] = at; delete next.items[k]; delete next.data[k]; touched = true; }
    const [was, is] = [from, to].map(s => deskIds(s.layout));
    for (const id of is) if (!was.includes(id)) { next.desks[id] = at; delete next.deskGone[id]; touched = true; }
    for (const id of was) if (!is.includes(id)) { next.deskGone[id] = at; delete next.desks[id]; touched = true; }
    if (text(was) !== text(is)) { next.order = at; touched = true; }
    const [a, b] = [from, to].map(s => sharedSettings(s.settings));
    for (const k of Object.keys(b)) if (text(a[k]) !== text(b[k])) { next.settings[k] = at; touched = true; }
    if (touched) next.clock = at;
    return next;
}

function trimGone(gone, now) {
    return Object.fromEntries(Object.entries(gone).filter(([, t]) => t > now - KEEP_GONE).sort(([a, s], [b, t]) => t - s || (a < b ? -1 : 1)).slice(0, MOST_GONE));
}

function later(a, b) {
    if (!a || !b) return a || b;
    return newer(a.t, a.v, b.t, b.v) ? a : b;
}

export function merge(mine, theirs, me, them, now = Date.now()) {
    const [a, b] = [mine.stamps, theirs.stamps];
    const stamps = noStamps(a.root);
    stamps.clock = Math.max(a.clock, b.clock);
    for (const s of [a.seen, b.seen]) for (const [id, t] of Object.entries(s)) stamps.seen[id] = Math.max(stamps.seen[id] || 0, t);

    const [am, bm] = [recordsOf(mine.layout, a), recordsOf(theirs.layout, b)];
    const kept = [];
    const lost = [];
    for (const k of new Set([...am.keys(), ...bm.keys(), ...Object.keys(a.gone), ...Object.keys(b.gone)])) {
        const [own, other] = [am.get(k), bm.get(k)];
        const gone = Math.max(a.gone[k] ?? -1, b.gone[k] ?? -1);
        const best = join(own, other);
        const alive = best && Math.max(best.t, best.written) > gone;
        if (alive) kept.push(best);
        else if (gone >= 0) stamps.gone[k] = gone;
        const apart = (own?.written ?? a.gone[k] ?? 0) > (b.seen[me] || 0) && (other?.written ?? b.gone[k] ?? 0) > (a.seen[them] || 0);
        if (apart) for (const x of [own, other]) if (x?.data?.text?.trim() && (!alive || best.data?.text !== x.data.text)) lost.push(x.data.text);
    }
    kept.sort((x, y) => x.t - y.t || (x.k < y.k ? -1 : 1));

    const [ao, bo] = [mine, theirs].map(s => deskIds(s.layout));
    for (const id of new Set([...ao, ...bo, ...Object.keys(a.deskGone), ...Object.keys(b.deskGone)])) {
        const made = Math.max(ao.includes(id) ? a.desks[id] || 0 : -1, bo.includes(id) ? b.desks[id] || 0 : -1);
        const gone = Math.max(a.deskGone[id] ?? -1, b.deskGone[id] ?? -1);
        if (made > gone) stamps.desks[id] = made;
        else if (gone >= 0) stamps.deskGone[id] = gone;
    }
    for (const { place: { desk }, t } of kept) if (!(desk in stamps.desks)) { stamps.desks[desk] = t; delete stamps.deskGone[desk]; }
    stamps.order = Math.max(a.order, b.order);
    const rank = (ids, t) => ({ v: [ids.length, ids], t });
    const first = later(rank(ao, a.order), rank(bo, b.order)).v[1];
    const rest = Object.keys(stamps.desks).filter(id => !first.includes(id)).sort((x, y) => stamps.desks[x] - stamps.desks[y] || (x < y ? -1 : 1));
    const desktops = [...first.filter(id => id in stamps.desks), ...rest].map(id => ({ id, items: kept.filter(x => x.place.desk === id).map(itemOf) }));

    const settings = {};
    const [as, bs] = [mine, theirs].map(s => sharedSettings(s.settings));
    for (const k of new Set([...Object.keys(as), ...Object.keys(bs)])) {
        const best = later(k in as && { v: as[k], t: a.settings[k] || 0 }, k in bs && { v: bs[k], t: b.settings[k] || 0 });
        settings[k] = best.v;
        if (best.t) stamps.settings[k] = best.t;
    }
    const layout = cleanLayout({ desktops }, settings);
    const at = new Map(kept.map(x => [x.k, x]));
    for (const d of layout.desktops) for (const { k } of d.items) {
        const x = at.get(k);
        if (x?.t) stamps.items[k] = x.t;
        if (x && x.written !== x.t) stamps.data[k] = x.written;
    }
    stamps.gone = trimGone(stamps.gone, now);
    stamps.deskGone = trimGone(stamps.deskGone, now);
    return { layout, settings, stamps, lost };
}

export function stampFrom(base, remote, at) {
    if (!base) return noStamps();
    return { ...restamp(noStamps(), base, remote, at), gone: {}, deskGone: {} };
}

export function sameStamps(a, b, now = Date.now()) {
    const flat = o => text(Object.entries(o).sort(([x], [y]) => x < y ? -1 : 1));
    const set = o => flat(Object.fromEntries(Object.entries(o).filter(([, t]) => t)));
    return ['items', 'settings', 'desks'].every(k => set(a[k]) === set(b[k]))
        && flat(a.data) === flat(b.data)
        && ['gone', 'deskGone'].every(k => flat(trimGone(a[k], now)) === flat(trimGone(b[k], now)))
        && a.order === b.order;
}

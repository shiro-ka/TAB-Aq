import { cleanLayout, sharedSettings } from './state.js';

const KEEP_GONE = 90 * 24 * 60 * 60 * 1000;
const MOST_GONE = 400;

const text = v => JSON.stringify(v);

export const noStamps = () => ({ clock: 0, items: {}, gone: {}, settings: {}, desks: {}, deskGone: {}, order: 0, seen: {} });

function itemsByKey(layout) {
    const out = new Map();
    for (const d of layout.desktops) for (const { k, ref, widget, c, r, w, h, data } of d.items) out.set(k, { desk: d.id, it: { k, ref, widget, c, r, w, h, data } });
    return out;
}

const deskIds = layout => layout.desktops.map(d => d.id);

export function restamp(stamps, from, to, now = Date.now()) {
    const at = Math.max(now, stamps.clock + 1);
    const next = structuredClone(stamps);
    let touched = false;
    const mark = (live, gone, before, after) => {
        for (const k of after.keys()) if (text(before.get(k)) !== text(after.get(k))) { live[k] = at; delete gone[k]; touched = true; }
        for (const k of before.keys()) if (!after.has(k)) { gone[k] = at; delete live[k]; touched = true; }
    };
    mark(next.items, next.gone, itemsByKey(from.layout), itemsByKey(to.layout));
    const [was, is] = [from, to].map(s => deskIds(s.layout));
    mark(next.desks, next.deskGone, new Map(was.map(id => [id, id])), new Map(is.map(id => [id, id])));
    if (text(was) !== text(is)) { next.order = at; touched = true; }
    const [a, b] = [from, to].map(s => sharedSettings(s.settings));
    for (const k of Object.keys(b)) if (text(a[k]) !== text(b[k])) { next.settings[k] = at; touched = true; }
    if (touched) next.clock = at;
    return next;
}

function trimGone(gone, now) {
    return Object.fromEntries(Object.entries(gone).filter(([, t]) => t > now - KEEP_GONE).sort(([a, s], [b, t]) => t - s || (a < b ? -1 : 1)).slice(0, MOST_GONE));
}

export function later(a, b) {
    if (!a || !b) return a || b;
    if (a.t !== b.t) return a.t > b.t ? a : b;
    return text(a.v) >= text(b.v) ? a : b;
}

function live(k, a, b, goneA, goneB) {
    const best = later(a, b);
    const gone = Math.max(goneA[k] ?? -1, goneB[k] ?? -1);
    return { best: best && best.t > gone ? best : null, gone };
}

export function merge(mine, theirs, me, them, now = Date.now()) {
    const [a, b] = [mine.stamps, theirs.stamps];
    const stamps = noStamps();
    stamps.clock = Math.max(a.clock, b.clock);
    for (const s of [a.seen, b.seen]) for (const [id, t] of Object.entries(s)) stamps.seen[id] = Math.max(stamps.seen[id] || 0, t);

    const [am, bm] = [mine, theirs].map(s => itemsByKey(s.layout));
    const of = (map, at, k) => map.has(k) ? { v: map.get(k), t: at[k] || 0 } : null;
    const kept = [];
    const lost = [];
    for (const k of new Set([...am.keys(), ...bm.keys(), ...Object.keys(a.gone), ...Object.keys(b.gone)])) {
        const own = of(am, a.items, k);
        const other = of(bm, b.items, k);
        const { best, gone } = live(k, own, other, a.gone, b.gone);
        if (best) kept.push(best);
        else if (gone >= 0) stamps.gone[k] = gone;
        const apart = (own?.t ?? a.gone[k] ?? 0) > (b.seen[me] || 0) && (other?.t ?? b.gone[k] ?? 0) > (a.seen[them] || 0);
        if (apart) for (const x of [own, other]) if (x && (!best || text(best.v.it.data) !== text(x.v.it.data))) lost.push(x.v);
    }
    kept.sort((x, y) => x.t - y.t || (x.v.it.k < y.v.it.k ? -1 : 1));

    const [ao, bo] = [mine, theirs].map(s => deskIds(s.layout));
    for (const id of new Set([...ao, ...bo, ...Object.keys(a.deskGone), ...Object.keys(b.deskGone)])) {
        const { best, gone } = live(id, ao.includes(id) && { v: id, t: a.desks[id] || 0 }, bo.includes(id) && { v: id, t: b.desks[id] || 0 }, a.deskGone, b.deskGone);
        if (best) stamps.desks[id] = best.t;
        else if (gone >= 0) stamps.deskGone[id] = gone;
    }
    for (const { v, t } of kept) if (!(v.desk in stamps.desks)) { stamps.desks[v.desk] = t; delete stamps.deskGone[v.desk]; }
    stamps.order = Math.max(a.order, b.order);
    const rank = (ids, t) => ({ v: [ids.length, ids], t });
    const first = later(rank(ao, a.order), rank(bo, b.order)).v[1];
    const rest = Object.keys(stamps.desks).filter(id => !first.includes(id)).sort((x, y) => stamps.desks[x] - stamps.desks[y] || (x < y ? -1 : 1));
    const desktops = [...first.filter(id => id in stamps.desks), ...rest].map(id => ({ id, items: kept.filter(x => x.v.desk === id).map(x => x.v.it) }));

    const settings = {};
    const [as, bs] = [mine, theirs].map(s => sharedSettings(s.settings));
    for (const k of new Set([...Object.keys(as), ...Object.keys(bs)])) {
        const best = later(k in as && { v: as[k], t: a.settings[k] || 0 }, k in bs && { v: bs[k], t: b.settings[k] || 0 });
        settings[k] = best.v;
        if (best.t) stamps.settings[k] = best.t;
    }
    const layout = cleanLayout({ desktops }, settings);
    const at = new Map(kept.map(x => [x.v.it.k, x.t]));
    for (const d of layout.desktops) for (const it of d.items) if (at.get(it.k)) stamps.items[it.k] = at.get(it.k);
    stamps.gone = trimGone(stamps.gone, now);
    stamps.deskGone = trimGone(stamps.deskGone, now);
    return { layout, settings, stamps, lost };
}

export function stampFrom(base, remote, at) {
    if (!base) return noStamps();
    return { ...restamp(noStamps(), base, remote, at), gone: {}, deskGone: {} };
}

export function sameStamps(a, b, now = Date.now()) {
    const flat = o => text(Object.entries(o).filter(([, t]) => t).sort(([x], [y]) => x < y ? -1 : 1));
    return ['items', 'settings', 'desks'].every(k => flat(a[k]) === flat(b[k]))
        && ['gone', 'deskGone'].every(k => flat(trimGone(a[k], now)) === flat(trimGone(b[k], now)))
        && a.order === b.order;
}

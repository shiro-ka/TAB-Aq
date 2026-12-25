import { hasThemeApi } from './firefox-theme.js';

export const LOCAL_ONLY = ['sync', 'autoStar', 'learnIcons', 'cell', 'saveTo'];

export const COLS = 10;
export const ROWS = 6;

export const GROWTH = {
    fixed: { x: 'stop', y: 'stop', label: `固定（${COLS}×${ROWS}。窓に合わせて大きさが変わる）` },
    down: { x: 'stop', y: 'end', label: `縦に伸びる（横は ${COLS} マス、下へいくらでも）` },
    wide: { x: 'end', y: 'end', label: '右下に伸びる' },
    all: { x: 'both', y: 'both', label: '全方向に伸びる' }
};
export const CELLS = [72, 96, 120];
export const CELL_LABELS = ['小', '中', '大'];

export const WALLS = [
    { key: 'theme', label: 'テーマの色', color: 'var(--tabaq-color-bg)', light: false },
    { key: 'navy', label: '紺', color: '#1b2230', light: false },
    { key: 'forest', label: '深緑', color: '#2d3b33', light: false },
    { key: 'paper', label: '生成り', color: '#e9e4da', light: true }
];

export const THEMES = ['firefox', 'hadal', 'trench', 'fjord', 'shoal'];
export const THEME_LABELS = { firefox: 'Firefox に合わせる' };
export const ACCENTS = ['clown', 'turtle', 'konbu', 'jelly', 'aqua', 'uni', 'coral', 'la-mer', 'seal'];

export const WIDGETS = {
    link: {
        label: 'リンク', w: 2, h: 1, sizes: [[2, 1], [3, 1], [2, 2]], url: d => d?.url,
        clean: d => isWebUrl(d.url) ? { title: typeof d.title === 'string' ? d.title : '', url: d.url } : null
    },
    clock: { label: '時計', w: 3, h: 2, sizes: [[2, 1], [3, 2], [4, 2]] },
    memo: { label: 'メモ', w: 4, h: 2, sizes: [[2, 2], [4, 2], [4, 3], [6, 4]], clean: d => ({ text: typeof d.text === 'string' ? d.text : '' }) }
};

export function newKey(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function firstLayout() {
    return {
        v: 1,
        desktops: [{
            id: 'd0',
            items: [
                { k: newKey('w'), widget: 'link', c: 0, r: 0, w: 2, h: 1, data: { title: 'TAB Aq (GitHub)', url: 'https://github.com/shiro-ka/TAB-Aq' } },
                { k: newKey('w'), widget: 'link', c: 0, r: 1, w: 2, h: 1, data: { title: 'TAB Aq issue窓', url: 'https://mado.blue/@ffffffflower.bsky.social/tabaq' } },
                { k: newKey('w'), widget: 'clock', c: 7, r: 0, w: 3, h: 2 }
            ]
        }]
    };
}

export function firstSettings() {
    return { multi: false, saveTo: null, wall: 'theme', theme: hasThemeApi() ? 'firefox' : 'trench', accent: 'aqua', font: '', autoStar: false, learnIcons: true, sync: false, grid: 'fixed', cell: 96 };
}

export function withLocal(incoming, current) {
    return cleanSettings({ ...sharedSettings(incoming || {}), ...Object.fromEntries(LOCAL_ONLY.map(k => [k, current[k]])) }, current);
}

export function sharedSettings(settings) {
    const out = { ...settings };
    for (const k of LOCAL_ONLY) delete out[k];
    return out;
}

export function size(it) { return { w: it.w || 1, h: it.h || 1 }; }

export function growth(settings) { return GROWTH[settings.grid] || GROWTH.fixed; }

function bounds(settings) {
    const { x, y } = growth(settings);
    return {
        c0: x === 'both' ? -Infinity : 0, c1: x === 'stop' ? COLS : Infinity,
        r0: y === 'both' ? -Infinity : 0, r1: y === 'stop' ? ROWS : Infinity
    };
}

export function fits(settings, items, it, c, r, ignore) {
    const { w, h } = size(it);
    const b = bounds(settings);
    if (c < b.c0 || r < b.r0 || c + w > b.c1 || r + h > b.r1) return false;
    return isFree(items, it, c, r, ignore);
}

function isFree(items, it, c, r, ignore) {
    const { w, h } = size(it);
    return !items.some(o => o !== it && o !== ignore && o.k !== it.k && c < o.c + size(o).w && o.c < c + w && r < o.r + size(o).h && o.r < r + h);
}

export function freeCell(settings, items, it, viewCols = COLS) {
    const { x, y } = growth(settings);
    const cols = x === 'stop' ? COLS : Math.max(viewCols, size(it).w);
    const rows = y === 'stop' ? ROWS : Math.max(0, ...items.map(o => o.r + size(o).h)) + 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (fits(settings, items, it, c, r)) return { c, r };
    return null;
}

export function shownDesktops(state) {
    return state.settings.multi ? state.layout.desktops : state.layout.desktops.slice(0, 1);
}

const isInt = v => Number.isInteger(v) && Math.abs(v) < 100000;
export const isWebUrl = v => typeof v === 'string' && /^https?:\/\//i.test(v);
export function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function cleanItem(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.k !== 'string' || !raw.k) return null;
    const it = { k: raw.k };
    if (typeof raw.ref === 'string' && raw.ref) it.ref = raw.ref;
    else if (WIDGETS[raw.widget]) {
        it.widget = raw.widget;
        const sizes = WIDGETS[raw.widget].sizes;
        const ok = sizes.some(([w, h]) => w === raw.w && h === raw.h);
        it.w = ok ? raw.w : WIDGETS[raw.widget].w;
        it.h = ok ? raw.h : WIDGETS[raw.widget].h;
        const clean = WIDGETS[raw.widget].clean;
        if (clean) {
            it.data = clean(raw.data && typeof raw.data === 'object' ? raw.data : {});
            if (!it.data) return null;
        }
    } else return null;
    if (isInt(raw.c) && isInt(raw.r)) { it.c = raw.c; it.r = raw.r; }
    return it;
}

export function cleanSettings(raw, base = firstSettings()) {
    const s = { ...base };
    const r = raw && typeof raw === 'object' ? raw : {};
    for (const k of ['multi', 'autoStar', 'learnIcons', 'sync']) if (typeof r[k] === 'boolean') s[k] = r[k];
    if (typeof r.saveTo === 'string' || r.saveTo === null) s.saveTo = r.saveTo;
    if (typeof r.font === 'string') s.font = r.font.slice(0, 200);
    if (r.wall === 'image' || WALLS.some(w => w.key === r.wall)) s.wall = r.wall;
    if (THEMES.includes(r.theme)) s.theme = r.theme;
    else if (Object.keys(r).length) s.theme = 'trench';
    if (ACCENTS.includes(r.accent)) s.accent = r.accent;
    if (GROWTH[r.grid]) s.grid = r.grid;
    if (CELLS.includes(r.cell)) s.cell = r.cell;
    return s;
}

export function cleanLayout(raw, settings) {
    const desks = Array.isArray(raw?.desktops) ? raw.desktops : [];
    const seenK = new Set();
    const seenId = new Set();
    const out = [];
    desks.forEach((d, i) => {
        if (!d || typeof d !== 'object') return;
        let id = typeof d.id === 'string' && d.id ? d.id : 'd' + i;
        while (seenId.has(id)) id += '_';
        seenId.add(id);
        const items = [];
        const refs = new Set();
        const later = [];
        for (const raw of Array.isArray(d.items) ? d.items : []) {
            const it = cleanItem(raw);
            if (!it || seenK.has(it.k) || (it.ref && refs.has(it.ref))) continue;
            seenK.add(it.k);
            if (it.ref) refs.add(it.ref);
            if ('c' in it && isFree(items, it, it.c, it.r)) items.push(it);
            else later.push(it);
        }
        for (const it of later) {
            const spot = freeCell(settings, items, it);
            if (spot) Object.assign(it, spot);
            else if (!('c' in it)) Object.assign(it, { c: 0, r: Math.max(0, ...items.map(o => o.r + size(o).h)) });
            items.push(it);
        }
        out.push({ id, items });
    });
    if (!out.length) out.push({ id: 'd0', items: [] });
    return { v: 1, desktops: out };
}

export function cleanWallpaper(v) {
    return typeof v === 'string' && /^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,/i.test(v) ? v : null;
}

export function sameLayout(a, b) {
    const flat = l => JSON.stringify(l.desktops.map(d => [d.id, d.items.map(i => [i.k, i.ref, i.widget, i.c, i.r, i.w, i.h, i.data]).sort()]));
    return flat(a) === flat(b);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function pick(from, mine, theirs) {
    if (same(mine, from)) return theirs;
    if (same(theirs, from)) return mine;
    return mine ?? theirs;
}

function itemsByKey(layout) {
    const out = new Map();
    for (const d of layout.desktops) for (const it of d.items) {
        const { k, ref, widget, c, r, w, h, data } = it;
        out.set(k, { desk: d.id, it: { k, ref, widget, w, h, data, c, r } });
    }
    return out;
}

export function mergeStates(from, mine, theirs) {
    const [f, m, t] = [from, mine, theirs].map(s => itemsByKey(s.layout));
    const ids = s => s.layout.desktops.map(d => d.id);
    const [fd, md, td] = [from, mine, theirs].map(ids);
    const desks = [...new Set([...td, ...md])].filter(id => pick(fd.includes(id) || undefined, md.includes(id) || undefined, td.includes(id) || undefined));
    const desktops = desks.map(id => ({ id, items: [] }));
    for (const k of new Set([...t.keys(), ...m.keys()])) {
        const got = pick(f.get(k), m.get(k), t.get(k));
        if (!got) continue;
        let desk = desktops.find(d => d.id === got.desk);
        if (!desk) desktops.push(desk = { id: got.desk, items: [] });
        desk.items.push(got.it);
    }
    const settings = {};
    for (const key of new Set([...Object.keys(theirs.settings), ...Object.keys(mine.settings)])) {
        const v = pick(from.settings[key], mine.settings[key], theirs.settings[key]);
        if (v !== undefined) settings[key] = v;
    }
    return { layout: { v: 1, desktops }, settings };
}

export function summary(layout) {
    let marks = 0, widgets = 0;
    for (const d of layout.desktops) for (const it of d.items) it.ref ? marks++ : widgets++;
    return { desktops: layout.desktops.length, marks, widgets };
}

export function isStarter(layout) {
    return layout.desktops.every(d => d.items.every(it => it.widget && !(it.widget === 'memo' && it.data?.text)));
}

function findItem(layout, k) {
    for (const d of layout.desktops) {
        const i = d.items.findIndex(o => o.k === k);
        if (i >= 0) return { desk: d, it: d.items[i], i };
    }
    return null;
}

function deskOf(state, ref) {
    const shown = shownDesktops(state);
    if (typeof ref === 'string') return shown.find(d => d.id === ref) || shown[0];
    return shown[Math.max(0, Math.min(Number(ref) || 0, shown.length - 1))];
}

function putAt(state, items, it, at, viewCols) {
    const spot = at && fits(state.settings, items, it, at.c, at.r) ? at : freeCell(state.settings, items, it, viewCols);
    if (!spot) return false;
    it.c = spot.c;
    it.r = spot.r;
    items.push(it);
    return true;
}

export function apply(state, op) {
    const { layout, settings } = state;
    switch (op.t) {
        case 'place': {
            const desk = deskOf(state, op.desk);
            const have = desk.items.find(o => o.ref === op.ref);
            if (have) return { have: have.k, desk: desk.id };
            if (findItem(layout, op.k)) return { placed: op.k, desk: desk.id };
            const it = { k: op.k, ref: op.ref };
            return putAt(state, desk.items, it, op.at, op.cols) ? { placed: it.k, desk: desk.id } : { full: true };
        }
        case 'widget': {
            if (findItem(layout, op.k)) return { placed: op.k };
            const def = WIDGETS[op.widget];
            const it = cleanItem({ k: op.k, widget: op.widget, w: def.w, h: def.h, data: op.data, c: 0, r: 0 });
            if (!it) return { bad: true };
            delete it.c; delete it.r;
            return putAt(state, deskOf(state, op.desk).items, it, op.at, op.cols) ? { placed: it.k } : { full: true };
        }
        case 'move': {
            const f = findItem(layout, op.k);
            if (!f) return { gone: true };
            const to = op.desk == null ? f.desk : deskOf(state, op.desk);
            if (to === f.desk) {
                if (f.it.c === op.c && f.it.r === op.r) return { moved: true };
                if (fits(settings, to.items, f.it, op.c, op.r)) { f.it.c = op.c; f.it.r = op.r; return { moved: true }; }
                const s = size(f.it);
                const other = s.w === 1 && s.h === 1 && to.items.find(o => o !== f.it && o.c === op.c && o.r === op.r && size(o).w === 1 && size(o).h === 1);
                if (other) { other.c = f.it.c; other.r = f.it.r; f.it.c = op.c; f.it.r = op.r; return { moved: true, swapped: other.k }; }
                return { blocked: true };
            }
            if (f.it.ref && to.items.some(o => o.ref === f.it.ref)) return { have: true };
            const at = op.c == null ? null : { c: op.c, r: op.r };
            const moving = { ...f.it };
            if (!putAt(state, to.items, moving, at, op.cols)) return { full: true };
            f.desk.items.splice(f.desk.items.indexOf(f.it), 1);
            return { moved: true, c: moving.c, r: moving.r, desk: to.id };
        }
        case 'resize': {
            const f = findItem(layout, op.k);
            if (!f || !f.it.widget) return { gone: true };
            if (f.it.w === op.w && f.it.h === op.h) return { resized: true };
            if (!WIDGETS[f.it.widget].sizes.some(([w, h]) => w === op.w && h === op.h)) return { bad: true };
            const next = { ...f.it, w: op.w, h: op.h };
            let spot = null;
            for (let r = f.it.r - op.h; r <= f.it.r + ROWS; r++) for (let c = f.it.c - op.w; c <= f.it.c + COLS; c++) {
                if (!fits(settings, f.desk.items, next, c, r, f.it)) continue;
                const dist = Math.abs(c - f.it.c) + Math.abs(r - f.it.r);
                if (!spot || dist < spot.dist) spot = { c, r, dist };
            }
            if (!spot) return { full: true };
            Object.assign(f.it, { w: op.w, h: op.h, c: spot.c, r: spot.r });
            return { resized: true };
        }
        case 'remove': {
            const f = findItem(layout, op.k);
            if (!f) return { gone: true };
            f.desk.items.splice(f.i, 1);
            return { removed: f.it };
        }
        case 'drop': {
            const refs = new Set(op.refs);
            let n = 0;
            for (const d of layout.desktops) {
                const before = d.items.length;
                d.items = d.items.filter(o => !o.ref || !refs.has(o.ref));
                n += before - d.items.length;
            }
            return { dropped: n };
        }
        case 'data': {
            const f = findItem(layout, op.k);
            if (!f || !f.it.widget) return { gone: true };
            const next = cleanItem({ ...f.it, data: op.data });
            if (!next) return { bad: true };
            f.it.data = next.data;
            return { saved: true };
        }
        case 'set': {
            Object.assign(state.settings, cleanSettings({ ...settings, ...op.values }, settings));
            if (state.settings.multi && layout.desktops.length < 2) layout.desktops.push({ id: op.desk || 'd1', items: [] });
            return { set: true };
        }
        case 'add-desk': {
            if (!layout.desktops.some(d => d.id === op.id)) layout.desktops.push({ id: op.id, items: [] });
            return { index: layout.desktops.findIndex(d => d.id === op.id) };
        }
        case 'replace': {
            state.settings = withLocal(op.settings, settings);
            state.layout = cleanLayout(op.layout, state.settings);
            return { replaced: true };
        }
    }
    return { unknown: true };
}

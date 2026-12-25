import { store, currentItems } from './store.js';
import { size, fits as fitsIn, growth, COLS, ROWS } from './state.js';

export const pagesEl = document.querySelector('.pages');
export const track = document.querySelector('.track');
export const frames = [];
export const axes = () => growth(store.settings);
export const fits = (items, it, c, r, ignore) => fitsIn(store.settings, items, it, c, r, ignore);

const PAD = 2;

export function cellPx() {
    const { x, y } = axes();
    if (x !== 'stop' || y !== 'stop') return store.settings.cell || 96;
    const w = pagesEl.clientWidth;
    const h = pagesEl.clientHeight;
    return Math.max(48, Math.min(120, Math.floor(Math.min(w / COLS, h / ROWS))));
}

export function frameOf(items, cell) {
    const { x, y } = axes();
    const box = items.map(o => ({ c0: o.c, r0: o.r, c1: o.c + size(o).w, r1: o.r + size(o).h }));
    const lo = k => Math.min(0, ...box.map(b => b[k]));
    const hi = k => Math.max(0, ...box.map(b => b[k]));
    const oc = lo('c0') - (x === 'both' ? PAD : 0);
    const or = lo('r0') - (y === 'both' ? PAD : 0);
    const viewC = Math.ceil(pagesEl.clientWidth / cell);
    const viewR = Math.ceil(pagesEl.clientHeight / cell);
    const ec = x === 'stop' ? Math.max(COLS, hi('c1')) : Math.max(hi('c1') + PAD, viewC);
    const er = y === 'stop' ? Math.max(ROWS, hi('r1')) : Math.max(hi('r1') + PAD, viewR);
    return { oc, or, cols: ec - oc, rows: er - or, cell };
}

export function currentPane() { return document.querySelector('.desktop.current'); }
export function currentGrid() { return document.querySelector('.desktop.current .grid'); }
export function currentFrame() { return frames[store.desktopIndex] || { oc: 0, or: 0, cell: cellPx() }; }
export function cellAt(x, y) {
    const r = currentGrid().getBoundingClientRect();
    const f = currentFrame();
    return { c: Math.floor((x - r.left) / f.cell) + f.oc, r: Math.floor((y - r.top) / f.cell) + f.or };
}
export function itemOf(node) { return currentItems().find(o => o.k === node.dataset.k); }

import { store, view, change, desktops, currentItems } from './store.js';
import { size } from './state.js';
import { mark } from './marks.js';
import { el, toast } from './ui.js';
import { WIDGETS } from './widgets.js';
import { openFolder } from './folder.js';
import { openUrl, failed } from './actions.js';
import { track, axes, fits, cellPx, currentPane, currentGrid, currentFrame, cellAt, itemOf } from './grid.js';

let drag = null;
let render = () => {};

export function initDrag(redraw) { render = redraw; }
export const dragging = () => !!drag?.moved;
track.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const node = e.target.closest('.item');
    if (!node || e.target.closest('textarea')) return;
    const it = itemOf(node);
    if (!it) return;
    const r = node.getBoundingClientRect();
    const cell = cellPx();
    drag = { node, it, id: e.pointerId, sx: e.clientX, sy: e.clientY, offC: Math.floor((e.clientX - r.left) / cell), offR: Math.floor((e.clientY - r.top) / cell), moved: false, ctrl: e.ctrlKey || e.metaKey };
});

function swapTarget(it, c, r) {
    const s = size(it);
    if (s.w !== 1 || s.h !== 1) return null;
    return currentItems().find(o => o.k !== it.k && o.c === c && o.r === r && size(o).w === 1 && size(o).h === 1) || null;
}

const EDGE = 40;
const EDGE_WAIT = 600;

function canScroll(pane, dx, dy) {
    if (dx < 0 && pane.scrollLeft > 0) return true;
    if (dx > 0 && pane.scrollLeft < pane.scrollWidth - pane.clientWidth - 1) return true;
    if (dy < 0 && pane.scrollTop > 0) return true;
    if (dy > 0 && pane.scrollTop < pane.scrollHeight - pane.clientHeight - 1) return true;
    return false;
}

function edgeOf(x) {
    if (!store.settings.multi || axes().x !== 'stop') return 0;
    const dir = x < EDGE ? -1 : x > innerWidth - EDGE ? 1 : 0;
    if (dir && canScroll(currentPane(), dir, 0)) return 0;
    const to = store.desktopIndex + dir;
    return dir && to >= 0 && to < desktops().length ? dir : 0;
}

function carry(dir) {
    const d = drag;
    if (!d) return false;
    const to = desktops()[store.desktopIndex + dir];
    if (!to) return false;
    const { now, done } = change({ t: 'move', k: d.it.k, desk: to.id, cols: view.cols });
    done.catch(failed);
    if (now.have) { toast('隣のデスクトップにもう置いてあります'); return false; }
    if (now.full || now.gone) { toast('隣のデスクトップに空きがありません'); return false; }
    store.desktopIndex += dir;
    d.slot.remove();
    drag = null;
    render();
    drag = d;
    const it = currentItems().find(o => o.k === d.it.k);
    if (!it) { drag = null; return false; }
    d.it = it;
    const grid = currentGrid();
    grid.classList.add('dropping');
    d.node = grid.querySelector(`[data-k="${it.k}"]`) || d.node;
    d.node.classList.add('dragging');
    d.slot = el('div', 'slot');
    grid.append(d.slot);
    d.target = { c: it.c, r: it.r };
    return true;
}

function watchEdge(x) {
    const dir = edgeOf(x);
    if (dir === drag.edge) return;
    clearTimeout(drag.edgeTimer);
    drag.edge = dir;
    if (dir) drag.edgeTimer = setTimeout(() => { if (drag) drag.edge = carry(dir) ? 0 : dir; }, EDGE_WAIT);
}

function grow(dc, dr) {
    const f = currentFrame();
    const grid = currentGrid();
    const pane = currentPane();
    if (dc) {
        f.cols += 1;
        if (dc < 0) { f.oc -= 1; grid.querySelectorAll('.item, .slot').forEach(n => { n.style.left = parseFloat(n.style.left) + f.cell + 'px'; }); }
        grid.style.width = f.cols * f.cell + 'px';
        if (dc < 0) pane.scrollLeft += f.cell;
    }
    if (dr) {
        f.rows += 1;
        if (dr < 0) { f.or -= 1; grid.querySelectorAll('.item, .slot').forEach(n => { n.style.top = parseFloat(n.style.top) + f.cell + 'px'; }); }
        grid.style.height = f.rows * f.cell + 'px';
        if (dr < 0) pane.scrollTop += f.cell;
    }
}

function autoScroll() {
    if (!drag?.moved) return;
    const pane = currentPane();
    const r = pane.getBoundingClientRect();
    const dx = drag.lx < r.left + EDGE ? -1 : drag.lx > r.right - EDGE ? 1 : 0;
    const dy = drag.ly < r.top + EDGE ? -1 : drag.ly > r.bottom - EDGE ? 1 : 0;
    const { x, y } = axes();
    let moved = false;
    if (dx) {
        if (canScroll(pane, dx, 0)) { pane.scrollLeft += dx * 12; moved = true; }
        else if (dx > 0 ? x !== 'stop' : x === 'both') { grow(dx, 0); moved = true; }
    }
    if (dy) {
        if (canScroll(pane, 0, dy)) { pane.scrollTop += dy * 12; moved = true; }
        else if (dy > 0 ? y !== 'stop' : y === 'both') { grow(0, dy); moved = true; }
    }
    if (moved) follow(drag.lx, drag.ly);
}

addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    if (drag.moved) watchEdge(e.clientX);
    follow(e.clientX, e.clientY);
});

function follow(px, py) {
    drag.lx = px;
    drag.ly = py;
    const cell = cellPx();
    const grid = currentGrid();
    if (!drag.moved) {
        drag.scroller = setInterval(autoScroll, 30);
        drag.moved = true;
        drag.node.classList.add('dragging');
        grid.classList.add('dropping');
        drag.ghost = drag.node.cloneNode(true);
        drag.ghost.classList.remove('dragging');
        drag.ghost.classList.add('ghost');
        document.body.append(drag.ghost);
        drag.slot = el('div', 'slot');
        grid.append(drag.slot);
    }
    drag.ghost.style.left = px - drag.offC * cell - cell / 2 + 'px';
    drag.ghost.style.top = py - drag.offR * cell - cell / 2 + 'px';
    const at = cellAt(px, py);
    const f = currentFrame();
    const s = size(drag.it);
    const c = f.cols ? Math.max(f.oc, Math.min(at.c - drag.offC, f.oc + f.cols - s.w)) : at.c - drag.offC;
    const r = f.rows ? Math.max(f.or, Math.min(at.r - drag.offR, f.or + f.rows - s.h)) : at.r - drag.offR;
    drag.target = { c, r };
    const ok = fits(currentItems(), drag.it, c, r) || !!swapTarget(drag.it, c, r);
    drag.slot.style.left = (c - f.oc) * cell + 4 + 'px';
    drag.slot.style.top = (r - f.or) * cell + 4 + 'px';
    drag.slot.style.width = s.w * cell - 8 + 'px';
    drag.slot.style.height = s.h * cell - 8 + 'px';
    drag.slot.classList.toggle('error', !ok);
}

addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    clearTimeout(d.edgeTimer);
    clearInterval(d.scroller);
    if (!d.moved) {
        const it = d.it;
        const url = it.widget && WIDGETS[it.widget]?.url?.(it.data);
        if (url) openUrl(url, d.ctrl ? 'tab' : null);
        else if (it.ref) {
            const m = mark(it.ref);
            if (!m) toast('このブックマークはこの Firefox に見つかりません。メニューから外せます');
            else if (m.folder) openFolder(it.ref);
            else openUrl(m.url, d.ctrl ? 'tab' : null);
        }
        return;
    }
    d.ghost.remove();
    d.slot.remove();
    currentGrid()?.classList.remove('dropping');
    const { c, r } = d.target;
    const { now, done } = change({ t: 'move', k: d.it.k, c, r });
    done.catch(failed);
    if (now.blocked) toast('そこには置けません（ほかのものと重なります）');
    render();
});

addEventListener('pointercancel', () => {
    if (!drag) return;
    clearTimeout(drag.edgeTimer);
    clearInterval(drag.scroller);
    drag.ghost?.remove();
    drag.slot?.remove();
    drag.node?.classList.remove('dragging');
    drag = null;
    render();
});

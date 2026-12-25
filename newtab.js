import { store, loadStore, change, desktops, currentItems, currentDeskId, setPage, newKey, onStoreChange, onSyncState } from './js/store.js';
import { size, fits as fitsIn, growth, COLS, ROWS } from './js/state.js';
import { loadMarks, mark, onMarksChange, isFixed } from './js/marks.js';
import { loadFaviconCache } from './js/favicon.js';
import { el, button, menu, toast } from './js/ui.js';
import { iconNode } from './js/icons.js';
import { widgetNode, WIDGETS } from './js/widgets.js';
import { openFolder } from './js/folder.js';
import { openDrawer, renderDrawer } from './js/drawer.js';
import { openSettings, applyLook, syncLine } from './js/settings.js';
import { place, placeWidget, resize, unplace, deleteMark, rename, relink, newBookmark, quickAdd, editLink, addLinkWidget, openUrl, goPage } from './js/actions.js';

const axes = () => growth(store.settings);
const fits = (items, it, c, r, ignore) => fitsIn(store.settings, items, it, c, r, ignore);
const currentDesk = currentItems;
const failed = () => toast('保存できませんでした。もう一度試してください');

const pagesEl = document.querySelector('.pages');
const track = document.querySelector('.track');
const dotsEl = document.querySelector('.dots');

const PAD = 2;
let frames = [];

function cellPx() {
    const { x, y } = axes();
    if (x !== 'stop' || y !== 'stop') return store.settings.cell || 96;
    const w = pagesEl.clientWidth;
    const h = pagesEl.clientHeight;
    return Math.max(48, Math.min(120, Math.floor(Math.min(w / COLS, h / ROWS))));
}

function frameOf(items, cell) {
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

let renderLater = false;

function itemNode(it, f, cell, keep) {
    const s = size(it);
    const node = keep || el('div', 'item');
    node.dataset.k = it.k;
    node.style.left = (it.c - f.oc) * cell + 'px';
    node.style.top = (it.r - f.or) * cell + 'px';
    node.style.width = s.w * cell + 'px';
    node.style.height = s.h * cell + 'px';
    if (!keep) node.append(it.widget ? widgetNode(it) : iconNode(it.ref));
    return node;
}

function render() {
    if (drag?.moved) { renderLater = true; return; }
    renderLater = false;
    const cell = cellPx();
    const root = document.documentElement;
    root.style.setProperty('--cell', cell + 'px');
    pagesEl.dataset.grid = store.settings.grid;
    store.viewCols = Math.max(1, Math.floor(pagesEl.clientWidth / cell));
    applyLook();
    const desks = desktops();
    if (store.page >= desks.length) store.page = desks.length - 1;
    const before = [...track.children].map((p, i) => frames[i] && { sl: p.scrollLeft, st: p.scrollTop, f: frames[i] });
    const typing = document.activeElement?.closest?.('.track .item');
    frames = [];
    if (track.children.length !== desks.length) track.replaceChildren(...desks.map(() => { const p = el('div', 'page'); p.append(el('div', 'grid')); return p; }));
    desks.forEach((desk, pi) => {
        const page = track.children[pi];
        page.classList.toggle('current', pi === store.page);
        const grid = page.querySelector('.grid');
        const f = frameOf(desk.items, cell);
        frames[pi] = f;
        grid.style.width = f.cols * cell + 'px';
        grid.style.height = f.rows * cell + 'px';
        const keep = typing && grid.contains(typing) && desk.items.find(it => it.k === typing.dataset.k) ? typing : null;
        for (const n of [...grid.children]) if (n !== keep) n.remove();
        for (const it of desk.items) {
            if (keep && it.k === keep.dataset.k) itemNode(it, f, cell, keep);
            else grid.append(itemNode(it, f, cell));
        }
    });
    [...track.children].forEach((page, pi) => {
        const f = frames[pi];
        const b = before[pi];
        page.scrollLeft = b ? (b.sl / b.f.cell + b.f.oc - f.oc) * cell : -f.oc * cell;
        page.scrollTop = b ? (b.st / b.f.cell + b.f.or - f.or) * cell : -f.or * cell;
    });
    track.style.transform = `translateX(${-store.page * 100}%)`;
    dotsEl.replaceChildren();
    if (store.settings.multi) {
        desks.forEach((_, i) => {
            const d = button('dot', null, () => goPage(i));
            d.setAttribute('aria-label', `デスクトップ ${i + 1}`);
            d.setAttribute('aria-current', String(i === store.page));
            dotsEl.append(d);
        });
        const add = button('dot-add', '+', () => {
            const { now, done } = change({ t: 'add-desk', id: newKey('d') });
            done.catch(failed);
            goPage(now.index);
            toast('空のデスクトップを足しました');
        });
        add.setAttribute('aria-label', 'デスクトップを足す');
        dotsEl.append(add);
    }
    renderDrawer();
}

function currentPage() { return document.querySelector('.page.current'); }
function currentGrid() { return document.querySelector('.page.current .grid'); }
function currentFrame() { return frames[store.page] || { oc: 0, or: 0, cell: cellPx() }; }
function cellAt(x, y) {
    const r = currentGrid().getBoundingClientRect();
    const f = currentFrame();
    return { c: Math.floor((x - r.left) / f.cell) + f.oc, r: Math.floor((y - r.top) / f.cell) + f.or };
}
function itemOf(node) { return currentDesk().find(o => o.k === node.dataset.k); }

function itemMenu(x, y, it) {
    if (it.widget) {
        const entries = [{ head: `${WIDGETS[it.widget]?.label || ''}のウィジェット` }];
        if (it.widget === 'link') {
            entries.push({ label: '開く', run: () => openUrl(it.data.url) }, { label: '新しいタブで開く', run: () => openUrl(it.data.url, 'tab') }, '-');
            entries.push({ label: 'リンクを変える…', run: async () => { const d = await editLink(it); if (d) change({ t: 'data', k: it.k, data: d }).done.catch(failed); } });
        }
        const sizes = (WIDGETS[it.widget]?.sizes || []).filter(([w, h]) => w !== size(it).w || h !== size(it).h);
        if (sizes.length) entries.push(...sizes.map(([w, h]) => ({ label: `大きさを ${w}×${h} にする`, run: () => resize(it, w, h) })), '-');
        entries.push({ label: 'デスクトップから外す', run: () => unplace(it.k) });
        menu(x, y, entries);
        return;
    }
    const m = mark(it.ref);
    if (!m) {
        menu(x, y, [{ head: 'この Firefox に見つからないブックマーク' }, { label: 'デスクトップから外す', run: () => unplace(it.k) }]);
        return;
    }
    const entries = [{ head: m.folder ? 'フォルダ' : m.url }];
    if (m.folder) entries.push({ label: '開く', run: () => openFolder(it.ref) });
    else entries.push({ label: '開く', run: () => openUrl(m.url) }, { label: '新しいタブで開く', run: () => openUrl(m.url, 'tab') }, { label: '新しいウィンドウで開く', run: () => openUrl(m.url, 'window') });
    if (!isFixed(it.ref)) entries.push('-', { label: '名前を変える…', run: () => rename(it.ref) });
    if (!m.folder) entries.push({ label: 'URL を変える…', run: () => relink(it.ref) });
    entries.push('-', { label: 'デスクトップから外す', run: () => unplace(it.k) });
    if (!isFixed(it.ref)) entries.push({ label: 'ブックマークを削除…', error: true, run: () => deleteMark(it.ref) });
    menu(x, y, entries);
}

function addMenu(x, y, at) {
    menu(x, y, [
        { label: '新しいブックマークを作って置く…', run: () => newBookmark(null, at) },
        { label: 'ブックマークから選んで置く', run: openDrawer },
        '-',
        { label: 'リンクのウィジェットを置く…', run: () => addLinkWidget(at) },
        { label: '時計のウィジェットを置く', run: () => placeWidget('clock', null, at) },
        { label: 'メモのウィジェットを置く', run: () => placeWidget('memo', null, at) },
        '-',
        { label: '設定', run: openSettings }
    ]);
}

let drag = null;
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
    return currentDesk().find(o => o.k !== it.k && o.c === c && o.r === r && size(o).w === 1 && size(o).h === 1) || null;
}

const EDGE = 40;
const EDGE_WAIT = 600;

function canScroll(page, dx, dy) {
    if (dx < 0 && page.scrollLeft > 0) return true;
    if (dx > 0 && page.scrollLeft < page.scrollWidth - page.clientWidth - 1) return true;
    if (dy < 0 && page.scrollTop > 0) return true;
    if (dy > 0 && page.scrollTop < page.scrollHeight - page.clientHeight - 1) return true;
    return false;
}

function edgeOf(x) {
    if (!store.settings.multi || axes().x !== 'stop') return 0;
    const dir = x < EDGE ? -1 : x > innerWidth - EDGE ? 1 : 0;
    if (dir && canScroll(currentPage(), dir, 0)) return 0;
    const to = store.page + dir;
    return dir && to >= 0 && to < desktops().length ? dir : 0;
}

function carry(dir) {
    const d = drag;
    if (!d) return false;
    const to = desktops()[store.page + dir];
    if (!to) return false;
    const { now, done } = change({ t: 'move', k: d.it.k, desk: to.id, cols: store.viewCols });
    done.catch(failed);
    if (now.have) { toast('隣のデスクトップにもう置いてあります'); return false; }
    if (now.full || now.gone) { toast('隣のデスクトップに空きがありません'); return false; }
    store.page += dir;
    d.slot.remove();
    drag = null;
    render();
    drag = d;
    const it = currentDesk().find(o => o.k === d.it.k);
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
    const page = currentPage();
    if (dc) {
        f.cols += 1;
        if (dc < 0) { f.oc -= 1; grid.querySelectorAll('.item, .slot').forEach(n => { n.style.left = parseFloat(n.style.left) + f.cell + 'px'; }); }
        grid.style.width = f.cols * f.cell + 'px';
        if (dc < 0) page.scrollLeft += f.cell;
    }
    if (dr) {
        f.rows += 1;
        if (dr < 0) { f.or -= 1; grid.querySelectorAll('.item, .slot').forEach(n => { n.style.top = parseFloat(n.style.top) + f.cell + 'px'; }); }
        grid.style.height = f.rows * f.cell + 'px';
        if (dr < 0) page.scrollTop += f.cell;
    }
}

function autoScroll() {
    if (!drag?.moved) return;
    const page = currentPage();
    const r = page.getBoundingClientRect();
    const dx = drag.lx < r.left + EDGE ? -1 : drag.lx > r.right - EDGE ? 1 : 0;
    const dy = drag.ly < r.top + EDGE ? -1 : drag.ly > r.bottom - EDGE ? 1 : 0;
    const { x, y } = axes();
    let moved = false;
    if (dx) {
        if (canScroll(page, dx, 0)) { page.scrollLeft += dx * 12; moved = true; }
        else if (dx > 0 ? x !== 'stop' : x === 'both') { grow(dx, 0); moved = true; }
    }
    if (dy) {
        if (canScroll(page, 0, dy)) { page.scrollTop += dy * 12; moved = true; }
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
    const ok = fits(currentDesk(), drag.it, c, r) || !!swapTarget(drag.it, c, r);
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
        if (it.widget === 'link') openUrl(it.data.url, d.ctrl ? 'tab' : null);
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

track.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const node = e.target.closest('.item');
    if (!node) return;
    const it = itemOf(node);
    const url = it?.widget === 'link' ? it.data.url : it?.ref && mark(it.ref)?.url;
    if (url) { e.preventDefault(); openUrl(url, 'back'); }
});

track.addEventListener('contextmenu', e => {
    if (e.target.closest('textarea')) return;
    e.preventDefault();
    const node = e.target.closest('.item');
    if (node) { const it = itemOf(node); if (it) itemMenu(e.clientX, e.clientY, it); }
    else addMenu(e.clientX, e.clientY, cellAt(e.clientX, e.clientY));
});

const accepts = types => [...types].some(t => t === 'text/x-tabaq-ref' || t === 'text/uri-list' || t === 'text/x-moz-url');
pagesEl.addEventListener('dragover', e => {
    if (!accepts(e.dataTransfer.types)) return;
    e.preventDefault();
    currentGrid()?.classList.add('dropping');
});
pagesEl.addEventListener('dragleave', e => { if (!pagesEl.contains(e.relatedTarget)) currentGrid()?.classList.remove('dropping'); });
pagesEl.addEventListener('drop', e => {
    e.preventDefault();
    currentGrid()?.classList.remove('dropping');
    const at = cellAt(e.clientX, e.clientY);
    const ref = e.dataTransfer.getData('text/x-tabaq-ref');
    if (ref) { place(ref, at); return; }
    const moz = e.dataTransfer.getData('text/x-moz-url').split('\n');
    const url = (moz[0] || e.dataTransfer.getData('text/uri-list').split('\n').find(l => l && !l.startsWith('#')) || '').trim();
    if (/^https?:\/\//.test(url)) quickAdd(url, at, moz[1]?.trim());
});

addEventListener('paste', e => {
    if (e.target.closest?.('input, textarea')) return;
    const t = (e.clipboardData.getData('text') || '').trim();
    if (/^https?:\/\/\S+$/.test(t)) { e.preventDefault(); quickAdd(t); }
});

let wheelLock = 0;
pagesEl.addEventListener('wheel', e => {
    if (!store.settings.multi || e.target.closest('textarea, .drawer')) return;
    const page = currentPage();
    if (axes().x !== 'stop' || page.scrollWidth > page.clientWidth) return;
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (Math.abs(dx) < 20 || Date.now() < wheelLock) return;
    wheelLock = Date.now() + 500;
    goPage(store.page + (dx > 0 ? 1 : -1));
}, { passive: true });

addEventListener('keydown', e => {
    if (!store.settings.multi || e.target.closest('input, textarea, select') || document.querySelector('.overlay')) return;
    if (e.key === 'ArrowRight') goPage(store.page + 1);
    if (e.key === 'ArrowLeft') goPage(store.page - 1);
});

document.querySelector('.bar-add').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    addMenu(r.left, r.bottom + 6);
});
document.querySelector('.bar-drawer').addEventListener('click', openDrawer);
document.querySelector('.bar-settings').addEventListener('click', openSettings);

let resizeFrame = 0;
addEventListener('resize', () => {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; render(); });
});
onMarksChange(render);
onStoreChange(render);

const syncBtn = document.querySelector('.bar-sync');
let slowTimer = null;
function showSync() {
    const s = store.syncState || {};
    clearTimeout(slowTimer);
    const on = store.settings.sync;
    syncBtn.classList.toggle('error', !!(on && s.error));
    syncBtn.title = on ? syncLine() : '';
    if (on && s.error) { syncBtn.textContent = '同期できていません'; syncBtn.hidden = false; }
    else if (on && s.dirty) { syncBtn.hidden = true; slowTimer = setTimeout(() => { syncBtn.textContent = '同期に書いています'; syncBtn.hidden = false; }, 5000); }
    else syncBtn.hidden = true;
}
syncBtn.addEventListener('click', openSettings);
onSyncState((s, prev) => {
    showSync();
    if (s.error && s.error !== prev?.error) toast(s.error);
});
onStoreChange(showSync);

(async () => {
    await Promise.all([loadStore(), loadMarks(), loadFaviconCache()]);
    render();
    showSync();
})();

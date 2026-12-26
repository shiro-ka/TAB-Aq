import { store, view, loadStore, change, desktops, showDesktop, newKey, onOutsideChange, onSyncState, onDraftFail, onLost } from './js/store.js';
import { size } from './js/state.js';
import { loadMarks, mark, onMarksChange } from './js/marks.js';
import { loadFaviconCache } from './js/favicon.js';
import { el, button, toast } from './js/ui.js';
import { markButton } from './js/mark-button.js';
import { widgetNode, freshen, WIDGETS } from './js/widgets.js';
import { openDrawer, renderDrawer } from './js/drawer.js';
import { openSettings, syncLine } from './js/settings.js';
import { applyLook } from './js/look.js';
import { place, quickAdd, openUrl, openHow, failed } from './js/actions.js';
import { pagesEl, track, frames, axes, cellPx, frameOf, currentPane, currentGrid, cellAt, itemOf } from './js/grid.js';
import { itemMenu, addMenu } from './js/menus.js';
import { initDrag, dragging, openItem } from './js/drag.js';

const dotsEl = document.querySelector('.dots');

function itemNode(it, f, cell, keep) {
    const s = size(it);
    const node = keep || el('div');
    node.className = 'item';
    node.dataset.k = it.k;
    node.style.left = (it.c - f.oc) * cell + 'px';
    node.style.top = (it.r - f.or) * cell + 'px';
    node.style.width = s.w * cell + 'px';
    node.style.height = s.h * cell + 'px';
    if (!keep) node.append(it.widget ? widgetNode(it) : markButton(it.ref));
    else freshen(node, it);
    return node;
}

function render() {
    if (dragging()) return;
    const cell = cellPx();
    const root = document.documentElement;
    root.style.setProperty('--cell', cell + 'px');
    pagesEl.dataset.grid = store.settings.grid;
    view.cols = Math.max(1, Math.floor(pagesEl.clientWidth / cell));
    applyLook();
    const desks = desktops();
    if (store.desktopIndex >= desks.length) store.desktopIndex = desks.length - 1;
    const before = [...track.children].map((p, i) => frames[i] && { sl: p.scrollLeft, st: p.scrollTop, f: frames[i] });
    const active = document.activeElement;
    const focused = active?.closest?.('.track .item');
    const typing = active?.matches('textarea') ? focused : null;
    const ring = !!focused && active.matches(':focus-visible');
    frames.length = 0;
    if (track.children.length !== desks.length) track.replaceChildren(...desks.map(() => { const p = el('div', 'desktop'); p.append(el('div', 'grid')); return p; }));
    desks.forEach((desk, pi) => {
        const pane = track.children[pi];
        pane.classList.toggle('current', pi === store.desktopIndex);
        const grid = pane.querySelector('.grid');
        const f = frameOf(desk.items, cell);
        frames[pi] = f;
        grid.classList.remove('dropping');
        grid.style.width = f.cols * cell + 'px';
        grid.style.height = f.rows * cell + 'px';
        const keep = typing && grid.contains(typing) && desk.items.find(it => it.k === typing.dataset.k) ? typing : null;
        for (const n of [...grid.children]) if (n !== keep) n.remove();
        for (const it of desk.items) {
            if (keep && it.k === keep.dataset.k) itemNode(it, f, cell, keep);
            else grid.append(itemNode(it, f, cell));
        }
    });
    if (focused && !typing) track.querySelector(`[data-k="${CSS.escape(focused.dataset.k)}"] :is(button, [tabindex])`)?.focus({ preventScroll: true, focusVisible: ring });
    [...track.children].forEach((pane, pi) => {
        const f = frames[pi];
        const b = before[pi];
        pane.scrollLeft = b ? (b.sl / b.f.cell + b.f.oc - f.oc) * cell : -f.oc * cell;
        pane.scrollTop = b ? (b.st / b.f.cell + b.f.or - f.or) * cell : -f.or * cell;
    });
    track.style.transform = `translateX(${-store.desktopIndex * 100}%)`;
    dotsEl.replaceChildren();
    if (store.settings.multi) {
        desks.forEach((_, i) => {
            const d = button('dot', null, () => showDesktop(i));
            d.setAttribute('aria-label', `デスクトップ ${i + 1}`);
            d.setAttribute('aria-current', String(i === store.desktopIndex));
            dotsEl.append(d);
        });
        const add = button('dot-add', '+', () => {
            const { now, done } = change({ t: 'add-desk', id: newKey('d') });
            done.catch(failed);
            showDesktop(now.index);
            toast('空のデスクトップを足しました');
        });
        add.setAttribute('aria-label', 'デスクトップを足す');
        dotsEl.append(add);
    }
    renderDrawer();
}

initDrag(render);

track.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    const node = e.target.closest('.item');
    if (!node) return;
    const it = itemOf(node);
    const url = it?.widget ? WIDGETS[it.widget]?.url?.(it.data) : it?.ref && mark(it.ref)?.url;
    if (url) { e.preventDefault(); openUrl(url, openHow(e)); }
});

track.addEventListener('click', e => {
    if (e.detail || e.target.closest('textarea')) return;
    const it = e.target.closest('.item') && itemOf(e.target.closest('.item'));
    if (it) openItem(it, openHow(e));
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
    const pane = currentPane();
    if (axes().x !== 'stop' || pane.scrollWidth > pane.clientWidth) return;
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
    if (Math.abs(dx) < 20 || Date.now() < wheelLock) return;
    wheelLock = Date.now() + 500;
    showDesktop(store.desktopIndex + (dx > 0 ? 1 : -1));
}, { passive: true });

addEventListener('keydown', e => {
    if (!store.settings.multi || e.target.closest('input, textarea, select') || document.querySelector('.overlay')) return;
    if (e.key === 'ArrowRight') showDesktop(store.desktopIndex + 1);
    if (e.key === 'ArrowLeft') showDesktop(store.desktopIndex - 1);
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
onOutsideChange(render);
onLost(() => toast('同じメモをほかの Firefox でも書いていたので、新しいほうを残しました。もう一方の文は設定から戻せます'));
onDraftFail(() => toast('メモを保存できませんでした。このタブを開いたままにすると、もう一度保存します'));

const syncBtn = document.querySelector('.bar-sync');
let slowTimer = null;
function showSync() {
    const s = store.syncState || {};
    clearTimeout(slowTimer);
    const on = store.settings.sync;
    syncBtn.classList.toggle('error', !!(on && (s.error || s.choose)));
    syncBtn.title = on ? syncLine() : '';
    if (on && s.error) { syncBtn.textContent = '同期できていません'; syncBtn.hidden = false; }
    else if (on && s.choose) { syncBtn.textContent = 'どちらの配置を使うか選ぶ'; syncBtn.hidden = false; }
    else if (on && s.dirty) { syncBtn.hidden = true; slowTimer = setTimeout(() => { syncBtn.textContent = '同期に書いています'; syncBtn.hidden = false; }, 5000); }
    else syncBtn.hidden = true;
}
syncBtn.addEventListener('click', openSettings);
onSyncState((s, prev) => {
    showSync();
    if (s.error && s.error !== prev?.error) toast(s.error);
});
onOutsideChange(showSync);

(async () => {
    await Promise.all([loadStore(), loadMarks(), loadFaviconCache()]);
    render();
    showSync();
})();

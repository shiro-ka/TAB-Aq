import { el } from './ui.js';
import { allMarks, pathOf, onMarksChange } from './marks.js';
import { currentItems } from './store.js';
import { fillFavicon } from './favicon.js';
import { place } from './actions.js';

const drawer = document.querySelector('.drawer');
const search = document.querySelector('.drawer-search');
const list = document.querySelector('.drawer-list');

export function openDrawer() {
    drawer.classList.add('open');
    renderDrawer();
    search.focus();
}

export function closeDrawer() { drawer.classList.remove('open'); }

const SHOW = 300;

export function renderDrawer() {
    if (!drawer.classList.contains('open')) return;
    const q = search.value.trim().toLowerCase();
    const on = new Set(currentItems().map(o => o.ref));
    const rows = [];
    let more = 0;
    for (const m of allMarks()) {
        const where = pathOf(m.id);
        if (q && !((m.title || '').toLowerCase().includes(q) || (m.url || '').toLowerCase().includes(q) || where.toLowerCase().includes(q))) continue;
        if (rows.length >= SHOW) { more++; continue; }
        const row = el('div', 'row');
        row.draggable = true;
        row.tabIndex = 0;
        row.setAttribute('role', 'button');
        const icon = el('span', 'thumb');
        if (m.folder) icon.textContent = '▤';
        else fillFavicon(icon, m.url, m.title);
        const text = el('div', 'text-2');
        text.append(el('div', 'clip', m.title || '（名前なし）'), el('div', 'clip', where || 'いちばん上'));
        row.append(icon, text);
        if (on.has(m.id)) row.append(el('span', 'row-on', '置いてある'));
        row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-tabaq-ref', m.id); e.dataTransfer.effectAllowed = 'copy'; });
        row.addEventListener('click', () => place(m.id));
        row.addEventListener('keydown', e => { if (e.key === 'Enter') place(m.id); });
        rows.push(row);
    }
    if (more) rows.push(el('div', 'row-more', `ほか ${more} 件。検索で絞れます`));
    list.replaceChildren(...rows);
}

search.addEventListener('input', renderDrawer);
document.querySelector('.drawer-close').addEventListener('click', closeDrawer);
addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog.overlay[open]')) closeDrawer();
});
onMarksChange(renderDrawer);

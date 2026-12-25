import { el } from './ui.js';
import { fillFavicon } from './favicon.js';
import { draft } from './store.js';
import { WIDGETS, hostOf } from './state.js';

export { WIDGETS };

function tick(box) {
    const d = new Date();
    box.querySelector('.clock-time').textContent = d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    box.querySelector('.clock-date').textContent = d.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
}
setInterval(() => document.querySelectorAll('.clock').forEach(tick), 5000);

const NODES = {
    clock() {
        const w = el('div', 'widget clock');
        w.append(el('div', 'clock-time'), el('div', 'clock-date'));
        tick(w);
        return w;
    },
    memo(it) {
        const w = el('div', 'widget memo');
        const ta = el('textarea');
        ta.value = it.data?.text || '';
        ta.placeholder = 'ここにメモ';
        ta.setAttribute('aria-label', 'メモ');
        ta.addEventListener('input', () => draft(it.k, { text: ta.value }));
        ta.addEventListener('pointerdown', e => e.stopPropagation());
        w.append(el('div', 'memo-head', 'メモ'), ta);
        return w;
    },
    link(it) {
        const w = el('div', 'widget link');
        const icon = el('span', 'thumb');
        fillFavicon(icon, it.data?.url, it.data?.title);
        const text = el('div', 'text-2');
        text.append(el('div', 'clip', it.data?.title || hostOf(it.data?.url)), el('div', 'clip', hostOf(it.data?.url)));
        w.append(icon, text);
        w.title = it.data?.url || '';
        w.tabIndex = 0;
        w.setAttribute('role', 'link');
        w.addEventListener('keydown', e => { if (e.key === 'Enter') w.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: e.ctrlKey, metaKey: e.metaKey })); });
        return w;
    }
};

export function freshen(node, it) {
    const ta = node.querySelector('.memo textarea');
    const text = it.data?.text || '';
    if (!ta || ta.value === text) return;
    const { selectionStart, selectionEnd } = ta;
    ta.value = text;
    ta.setSelectionRange(selectionStart, selectionEnd);
}

export function widgetNode(it) {
    return NODES[it.widget]?.(it) || el('div', 'widget');
}

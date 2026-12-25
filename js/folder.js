import { el, button, overlay, menu, closeOverlays } from './ui.js';
import { mark, childrenOf, pathOf } from './marks.js';
import { markButton } from './mark-button.js';
import { place, openUrl, openHow, markEntries } from './actions.js';
import { onMarksChange } from './marks.js';

let redraw = null;
onMarksChange(() => redraw?.());

export function openFolder(id) {
    const stack = [id];
    const panel = el('div', 'dialog wide');
    panel.setAttribute('role', 'dialog');
    const o = overlay(panel);
    const observer = new MutationObserver(() => { if (!o.isConnected) { redraw = null; observer.disconnect(); } });
    observer.observe(document.body, { childList: true });

    function draw() {
        while (stack.length && !mark(stack[stack.length - 1])) stack.pop();
        if (!stack.length) { o.remove(); return; }
        const cur = stack[stack.length - 1];
        panel.replaceChildren();
        const head = el('div', 'dialog-head');
        if (stack.length > 1) {
            const back = button('round', '‹', () => { stack.pop(); draw(); });
            back.setAttribute('aria-label', '戻る');
            head.append(back);
        }
        head.append(el('h2', null, mark(cur).title), el('small', 'clip', pathOf(cur)));
        panel.append(head);
        const kids = childrenOf(cur);
        if (!kids.length) { panel.append(el('div', 'folder-empty', 'このフォルダは空です')); return; }
        const grid = el('div', 'folder-grid');
        for (const k of kids) {
            const ic = markButton(k.id);
            ic.addEventListener('click', e => {
                if (k.folder) { stack.push(k.id); draw(); return; }
                openUrl(k.url, openHow(e));
            });
            ic.addEventListener('auxclick', e => { if (e.button === 1 && k.url) { e.preventDefault(); openUrl(k.url, openHow(e)); } });
            ic.addEventListener('contextmenu', e => {
                e.preventDefault();
                e.stopPropagation();
                const head = { head: k.folder ? 'フォルダ・' + (pathOf(k.id) || '') : pathOf(k.id) };
                menu(e.clientX, e.clientY, [head, ...markEntries(k.id, () => { stack.push(k.id); draw(); }, [{ label: 'デスクトップに置く', run: () => { closeOverlays(); place(k.id); } }])]);
            });
            grid.append(ic);
        }
        panel.append(grid);
    }
    redraw = draw;
    draw();
    panel.querySelector('button')?.focus();
}

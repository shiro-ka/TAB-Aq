import { change } from './store.js';
import { size } from './state.js';
import { mark } from './marks.js';
import { menu } from './ui.js';
import { WIDGETS } from './widgets.js';
import { openFolder } from './folder.js';
import { openDrawer } from './drawer.js';
import { openSettings } from './settings.js';
import { resize, unplace, newBookmark, askLink, addWidget, widgetAsks, openUrl, markEntries, failed } from './actions.js';

export function itemMenu(x, y, it) {
    if (it.widget) {
        const entries = [{ head: `${WIDGETS[it.widget]?.label || ''}のウィジェット` }];
        const url = WIDGETS[it.widget]?.url?.(it.data);
        if (url) {
            entries.push({ label: '開く', run: () => openUrl(url) }, { label: '新しいタブで開く', run: () => openUrl(url, 'tab') }, '-');
            entries.push({ label: 'リンクを変える…', run: async () => { const d = await askLink(it); if (d) change({ t: 'data', k: it.k, data: d }).done.catch(failed); } });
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
    menu(x, y, [{ head: m.folder ? 'フォルダ' : m.url }, ...markEntries(it.ref, () => openFolder(it.ref), [{ label: 'デスクトップから外す', run: () => unplace(it.k) }])]);
}

export function addMenu(x, y, at) {
    menu(x, y, [
        { label: '新しいブックマークを作って置く…', run: () => newBookmark(null, at) },
        { label: 'ブックマークから選んで置く', run: openDrawer },
        '-',
        ...Object.keys(WIDGETS).map(kind => ({ label: `${WIDGETS[kind].label}のウィジェットを置く${widgetAsks(kind) ? '…' : ''}`, run: () => addWidget(kind, at) })),
        '-',
        { label: '設定', run: openSettings }
    ]);
}

import { store, loadStore, saveNow, placeOn } from './js/store.js';
import { loadMarks, mark, findByUrl, saveFolder, createMark, descendants } from './js/marks.js';

const MENU_MARK = 'tabaq-mark';
const MENU_PAGE = 'tabaq-page';

browser.menus.removeAll().then(() => {
    browser.menus.create({ id: MENU_MARK, title: 'TAB Aq のデスクトップに置く', contexts: ['bookmark'] });
    browser.menus.create({ id: MENU_PAGE, title: 'TAB Aq に置く', contexts: ['page', 'link'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
});

browser.menus.onShown.addListener(async info => {
    if (!info.menuIds.includes(MENU_MARK) || !info.bookmarkId) return;
    await loadMarks();
    const m = mark(info.bookmarkId);
    await browser.menus.update(MENU_MARK, { title: m && m.folder ? 'TAB Aq のデスクトップに置く（フォルダとして）' : 'TAB Aq のデスクトップに置く' });
    browser.menus.refresh();
});

export async function placeRef(ref, desk) {
    await loadStore();
    const r = placeOn(desk || 0, ref);
    if (r.placed) await saveNow();
    return r;
}

export async function refForPage(url, title) {
    await loadMarks();
    const have = findByUrl(url);
    if (have) return have.id;
    await loadStore();
    const folder = await saveFolder(store.settings.saveTo);
    return createMark(folder, title || url, url);
}

async function signal(r, tabId) {
    const text = r.full ? '!' : '✓';
    const opt = tabId ? { text, tabId } : { text };
    await browser.action.setBadgeText(opt);
    setTimeout(() => browser.action.setBadgeText(tabId ? { text: '', tabId } : { text: '' }), 2000);
}

browser.menus.onClicked.addListener(async (info, tab) => {
    const tabId = tab && tab.id >= 0 ? tab.id : undefined;
    if (info.menuItemId === MENU_MARK && info.bookmarkId) {
        signal(await placeRef(info.bookmarkId, 0), tabId);
    } else if (info.menuItemId === MENU_PAGE) {
        const url = info.linkUrl || info.pageUrl;
        if (!/^https?:/.test(url)) return;
        const title = info.linkUrl ? (info.linkText || url) : (tab && tab.title);
        signal(await placeRef(await refForPage(url, title), 0), tabId);
    }
});

browser.bookmarks.onCreated.addListener(async (id, node) => {
    if (!node.url) return;
    await loadStore();
    if (!store.settings.autoStar || !(await browser.permissions.contains({ permissions: ['tabs'] }))) return;
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || tab.url !== node.url) return;
    await new Promise(r => setTimeout(r, 1500));
    await loadStore();
    if (store.layout.desktops.some(d => d.items.some(o => o.ref === id))) return;
    signal(await placeRef(id, 0), tab.id);
});

const marksReady = loadMarks();

function subtree(node, out) {
    out.add(node.id);
    for (const child of node.children || []) subtree(child, out);
    return out;
}

browser.bookmarks.onRemoved.addListener(async (id, info) => {
    await marksReady;
    const gone = subtree(info.node || { id }, descendants(id));
    await new Promise(r => setTimeout(r, 3000));
    for (const ref of [...gone]) {
        try { await browser.bookmarks.get(ref); gone.delete(ref); } catch {}
    }
    if (!gone.size) return;
    await loadStore();
    let changed = false;
    for (const d of store.layout.desktops) {
        const before = d.items.length;
        d.items = d.items.filter(o => !o.ref || !gone.has(o.ref));
        if (d.items.length !== before) changed = true;
    }
    if (changed) await saveNow();
});

browser.runtime.onMessage.addListener(async msg => {
    if (msg && msg.type === 'place-page') {
        const ref = await refForPage(msg.url, msg.title);
        return placeRef(ref, msg.desk);
    }
});

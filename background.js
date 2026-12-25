import { change, current, listen, setWallpaperData } from './js/writer.js';
import { newKey } from './js/state.js';
import { loadMarks, mark, findByUrl, useSaveFolder, createMark, descendants, onMarksChange } from './js/marks.js';
import { learnIcon } from './js/favicon.js';

const MENU_MARK = 'tabaq-mark';
const MENU_PAGE = 'tabaq-page';

listen();
current();

browser.menus.removeAll().then(() => {
    browser.menus.create({ id: MENU_MARK, title: 'TAB Aq に置く', contexts: ['bookmark'] });
    browser.menus.create({ id: MENU_PAGE, title: 'TAB Aq に置く', contexts: ['page', 'link'], documentUrlPatterns: ['http://*/*', 'https://*/*'] });
});

browser.menus.onShown.addListener(async info => {
    if (!info.menuIds.includes(MENU_MARK) || !info.bookmarkId) return;
    await loadMarks();
    const m = mark(info.bookmarkId);
    await browser.menus.update(MENU_MARK, { title: m && m.folder ? 'TAB Aq に置く（フォルダとして）' : 'TAB Aq に置く' });
    browser.menus.refresh();
});

async function placeRef(ref, desk) {
    const r = await change({ t: 'place', desk: desk || 0, ref, k: newKey('i') });
    return r.result;
}

async function ensureMarkForPage(url, title) {
    await loadMarks();
    const have = findByUrl(url);
    if (have) return have.id;
    const { settings } = await current();
    const folder = await useSaveFolder(settings.saveTo, saveTo => change({ t: 'set', values: { saveTo } }));
    return createMark(folder, title || url, url);
}

const FAILED = { failed: true };

async function showBadge(r, tabId) {
    const text = r.full || r.failed ? '!' : '✓';
    const opt = tabId ? { text, tabId } : { text };
    await browser.action.setBadgeText(opt);
    setTimeout(() => browser.action.setBadgeText(tabId ? { text: '', tabId } : { text: '' }), 2000);
}

browser.menus.onClicked.addListener(async (info, tab) => {
    const tabId = tab && tab.id >= 0 ? tab.id : undefined;
    if (info.menuItemId === MENU_MARK && info.bookmarkId) {
        showBadge(await placeRef(info.bookmarkId, 0).catch(() => FAILED), tabId);
    } else if (info.menuItemId === MENU_PAGE) {
        const url = info.linkUrl || info.pageUrl;
        if (!/^https?:/.test(url)) return;
        const title = info.linkUrl ? (info.linkText || url) : (tab && tab.title);
        showBadge(await ensureMarkForPage(url, title).then(ref => placeRef(ref, 0)).catch(() => FAILED), tabId);
    }
});

browser.bookmarks.onCreated.addListener(async (id, node) => {
    if (!node.url) return;
    const { settings } = await current();
    if (!settings.autoStar) return;
    const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || tab.url !== node.url) return;
    await new Promise(r => setTimeout(r, 1500));
    const r = await placeRef(id, 0).catch(() => FAILED);
    if (!r.have) showBadge(r, tab.id);
});

const marksReady = loadMarks();

function subtree(node, out) {
    out.add(node.id);
    for (const child of node.children || []) subtree(child, out);
    return out;
}

const KNOWN = 'tabaq-known-marks';

async function knownMarks() {
    try { return new Set((await browser.storage.session.get(KNOWN))[KNOWN] || []); } catch { return new Set(); }
}

let noting = Promise.resolve();
function noteKnown() {
    noting = noting.then(async () => {
        await marksReady;
        const { layout } = await current();
        const before = await knownMarks();
        const refs = new Set(layout.desktops.flatMap(d => d.items.map(it => it.ref)).filter(Boolean));
        await browser.storage.session.set({ [KNOWN]: [...refs].filter(ref => before.has(ref) || mark(ref)) });
    }).catch(() => {});
}
noteKnown();
onMarksChange(noteKnown);
browser.storage.onChanged.addListener((changes, area) => { if (area === 'local' && 'tabaq-layout' in changes) noteKnown(); });

browser.bookmarks.onRemoved.addListener(async (id, info) => {
    await marksReady;
    const gone = subtree(info.node || { id }, descendants(id));
    for (const ref of await knownMarks()) gone.add(ref);
    await new Promise(r => setTimeout(r, 3000));
    for (const ref of [...gone]) {
        try { await browser.bookmarks.get(ref); gone.delete(ref); } catch {}
    }
    if (gone.size) await change({ t: 'drop', refs: [...gone] });
});

browser.runtime.onMessage.addListener(msg => {
    if (!msg) return;
    if (msg.type === 'tabaq-op') return change(msg.op);
    if (msg.type === 'tabaq-wallpaper') return setWallpaperData(msg.dataUrl).then(() => true);
    if (msg.type === 'place-page') return ensureMarkForPage(msg.url, msg.title).then(ref => placeRef(ref, msg.desk));
});

let placedHosts = null;
const dropHosts = () => { placedHosts = null; };
browser.storage.onChanged.addListener(changes => { if (Object.keys(changes).some(k => !k.startsWith('tabaq-favicon'))) dropHosts(); });
for (const ev of ['onCreated', 'onChanged', 'onMoved', 'onRemoved']) browser.bookmarks[ev].addListener(dropHosts);

async function hostsOnDesk(layout) {
    if (placedHosts) return placedHosts;
    await loadMarks();
    const out = new Set();
    const add = url => { try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) out.add(u.hostname); } catch {} };
    for (const d of layout.desktops) for (const it of d.items) {
        if (it.widget === 'link') add(it.data?.url);
        else if (it.ref) for (const id of descendants(it.ref)) add(mark(id)?.url);
    }
    placedHosts = out;
    return out;
}

browser.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    if (!info.favIconUrl || tab.incognito || !/^https?:/.test(tab.url || '')) return;
    const { settings, layout } = await current();
    if (!settings.learnIcons) return;
    if (!(await hostsOnDesk(layout)).has(new URL(tab.url).hostname)) return;
    learnIcon(tab.url, info.favIconUrl).catch(() => {});
}, { properties: ['favIconUrl'] });

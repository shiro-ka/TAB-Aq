import { store, view, change, currentDeskId, newKey } from './store.js';
import { WIDGETS, hostOf, isWebUrl } from './state.js';
import { mark, pathOf, folders, folderLabel, useSaveFolder, createMark, findByUrl, removeMark, renameMark, changeMarkUrl, descendants, isFixed, countInside } from './marks.js';
import { toast, confirmBox, formBox, closeOverlays } from './ui.js';

export function flash(k) {
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    requestAnimationFrame(() => {
        const n = document.querySelector(`.desktop.current [data-k="${k}"] > *`);
        n?.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 400 });
    });
}

export function failed() { toast('保存できませんでした。もう一度試してください'); }

export function place(ref, at, saved) {
    const m = mark(ref);
    if (!m) return null;
    const { now, done } = change({ t: 'place', desk: currentDeskId(), ref, k: newKey('i'), at, cols: view.cols });
    done.catch(failed);
    const head = saved ? `「${saved}」に保存しました。` : '';
    if (now.have) { toast(`${head}「${m.title}」はこのデスクトップにもう置いてあります`); flash(now.have); }
    else if (now.full) toast(`${head}置く空きがありません`);
    else { flash(now.placed); toast(saved ? `「${saved}」に保存して置きました` : `「${m.title}」を置きました`); }
    return now;
}

export function placeWidget(kind, data, at) {
    const def = WIDGETS[kind];
    const { now, done } = change({ t: 'widget', desk: currentDeskId(), widget: kind, data, k: newKey('w'), at, cols: view.cols });
    done.catch(failed);
    if (now.full) toast(`${def.label}のウィジェットの入る空きがありません`);
    else if (now.placed) flash(now.placed);
}

export function resize(it, w, h) {
    const { now, done } = change({ t: 'resize', k: it.k, w, h });
    done.catch(failed);
    if (now.full) toast('この大きさが入る空きがありません');
}

export function unplace(k) {
    const { now, done } = change({ t: 'remove', k });
    done.catch(failed);
    const it = now.removed;
    if (!it) return;
    if (it.widget) toast(`${WIDGETS[it.widget]?.label || ''}のウィジェットを外しました`);
    else if (mark(it.ref)) toast(`「${mark(it.ref).title}」をデスクトップから外しました（ブックマークは残っています）`);
    else toast('見つからないブックマークのアイコンを外しました');
}

export async function deleteMark(id) {
    const m = mark(id);
    if (!m) return;
    if (isFixed(id)) { toast(`「${m.title}」は Firefox が用意したフォルダなので削除できません`); return; }
    const inside = m.folder ? countInside(id) : 0;
    const placed = store.layout.desktops.some(d => d.items.some(o => o.ref === id));
    const ok = await confirmBox({
        title: `「${m.title}」をブックマークから削除します`,
        message: (m.folder ? (inside ? `フォルダの中のブックマーク ${inside} 件もまとめて削除します。` : '中は空です。') : '') + `Firefox のブックマーク（${pathOf(id) || 'いちばん上'}）から消えます。` + (placed ? 'デスクトップに置いてあるアイコンも消えます。' : ''),
        ok: '削除する',
        error: true
    });
    if (!ok) return;
    const gone = descendants(id);
    try { await removeMark(id); } catch { toast('ブックマークを削除できませんでした'); return; }
    change({ t: 'drop', refs: [...gone] }).done.catch(failed);
    closeOverlays();
    toast(`「${m.title}」をブックマークから削除しました`);
}

export async function rename(id) {
    const m = mark(id);
    if (!m) return;
    if (isFixed(id)) { toast(`「${m.title}」は Firefox が用意したフォルダなので名前を変えられません`); return; }
    const got = await formBox({ title: '名前を変える', ok: '変える', fields: [{ name: 'title', label: '名前', value: m.title }] });
    if (!got) return;
    if (!got.title.trim()) { toast('名前を空にはできません'); return; }
    try { await renameMark(id, got.title); } catch { toast('名前を変えられませんでした'); }
}

export async function changeUrl(id) {
    const m = mark(id);
    if (!m) return;
    const got = await formBox({ title: 'URL を変える', ok: '変える', fields: [{ name: 'url', label: 'URL', value: m.url }] });
    if (!got) return;
    if (!isWebUrl(got.url)) { toast('URL は http:// か https:// から入れてください'); return; }
    try { await changeMarkUrl(id, got.url); } catch { toast('URL を変えられませんでした'); }
}

export function folderOptions() {
    return folders().map(f => ({ value: f.id, label: folderLabel(f.id) })).sort((a, b) => a.label.localeCompare(b.label, 'ja'));
}

function saveFolder() {
    return useSaveFolder(store.settings.saveTo, saveTo => { change({ t: 'set', values: { saveTo } }); });
}

export async function newBookmark(url, at) {
    let saveTo;
    try { saveTo = await saveFolder(); } catch { toast('ブックマークの保存先を用意できませんでした'); return; }
    const got = await formBox({
        title: '新しいブックマーク',
        ok: '作って置く',
        fields: [
            { name: 'title', label: '名前', value: '', placeholder: '空ならサイトの名前' },
            { name: 'url', label: 'URL', value: url || '', placeholder: 'https://…' },
            { name: 'folder', label: '保存先', value: saveTo, options: folderOptions(), note: '既定の保存先は設定で変えられます' }
        ]
    });
    if (!got) return;
    if (!isWebUrl(got.url)) { toast('URL は http:// か https:// から入れてください'); return; }
    const title = got.title || hostOf(got.url);
    let id;
    try { id = await createMark(got.folder, title, got.url); } catch { toast('ブックマークを作れませんでした'); return; }
    place(id, at, folderLabel(got.folder));
}

export async function quickAdd(url, at, title) {
    const have = findByUrl(url);
    if (have) { place(have.id, at); return; }
    let saveTo, id;
    try {
        saveTo = await saveFolder();
        id = await createMark(saveTo, title || hostOf(url), url);
    } catch { toast('ブックマークを作れませんでした'); return; }
    place(id, at, folderLabel(saveTo));
}

export async function askLink(it) {
    const got = await formBox({
        title: it.data?.url ? 'リンクを変える' : '新しいリンクのウィジェット',
        ok: it.data?.url ? '変える' : '置く',
        fields: [
            { name: 'title', label: '名前', value: it.data?.title || '', placeholder: '空ならサイトの名前' },
            { name: 'url', label: 'URL', value: it.data?.url || '', placeholder: 'https://…', note: 'リンクのウィジェットは TAB Aq の中だけのもので、Firefox のブックマークには入りません' }
        ]
    });
    if (!got) return null;
    if (!isWebUrl(got.url)) { toast('URL は http:// か https:// から入れてください'); return null; }
    return { title: got.title || hostOf(got.url), url: got.url };
}

const ASK = { link: askLink };

export function widgetAsks(kind) {
    return !!ASK[kind];
}

export async function addWidget(kind, at) {
    const data = ASK[kind] ? await ASK[kind]({}) : null;
    if (ASK[kind] && !data) return;
    placeWidget(kind, data, at);
}

export function openUrl(url, how) {
    if (!/^(https?|ftp|file|data|about|moz-extension):/i.test(url || '')) { toast('この URL は TAB Aq からは開けません。Firefox のブックマークから開いてください'); return; }
    let p;
    if (how === 'tab') p = browser.tabs.create({ url, active: true });
    else if (how === 'back') p = browser.tabs.create({ url, active: false });
    else if (how === 'window') p = browser.windows.create({ url });
    else p = browser.tabs.update({ url });
    Promise.resolve(p).catch(() => toast('開けませんでした'));
}


export function openHow(e) {
    if (e.button === 1) return 'back';
    return e.ctrlKey || e.metaKey ? 'tab' : null;
}

export function markEntries(id, openFolder, extra) {
    const m = mark(id);
    const entries = [];
    if (m.folder) entries.push({ label: '開く', run: openFolder });
    else entries.push({ label: '開く', run: () => openUrl(m.url) }, { label: '新しいタブで開く', run: () => openUrl(m.url, 'tab') }, { label: '新しいウィンドウで開く', run: () => openUrl(m.url, 'window') });
    if (!isFixed(id)) entries.push('-', { label: '名前を変える…', run: () => rename(id) });
    if (!m.folder) entries.push({ label: 'URL を変える…', run: () => changeUrl(id) });
    entries.push('-', ...extra);
    if (!isFixed(id)) entries.push({ label: 'ブックマークを削除…', error: true, run: () => deleteMark(id) });
    return entries;
}

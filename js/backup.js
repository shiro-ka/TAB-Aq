import { store, change, setWallpaper, showDesktop } from './store.js';
import { sharedSettings, isWebUrl, cleanWallpaper } from './state.js';
import { flatten } from './picture.js';
import { loadMarks, mark, findByUrl, findSaveFolder, useSaveFolder, createMark } from './marks.js';

export function exportBackup(from = { layout: store.layout, settings: store.settings, wallpaper: store.wallpaper }, name = 'tabaq') {
    const layout = from.layout && Array.isArray(from.layout.desktops) ? from.layout : { desktops: [] };
    const marks = {};
    for (const d of layout.desktops) for (const it of d?.items || []) {
        const m = it?.ref && mark(it.ref);
        if (m) marks[it.ref] = m.folder ? { folder: true, title: m.title } : { title: m.title, url: m.url };
    }
    const data = { app: 'tabaq', v: 2, at: new Date().toISOString(), layout, settings: sharedSettings(from.settings || {}), saveTo: from.settings?.saveTo || null, marks, wallpaper: from.wallpaper || null };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `${name}-${new Date(data.at).toLocaleDateString('sv-SE')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readBackup(file) {
    let data = null;
    try { data = JSON.parse(await file.text()); } catch { return null; }
    return data && data.app === 'tabaq' && data.v === 2 && Array.isArray(data.layout?.desktops) ? data : null;
}

export async function restoreBackup(data) {
    if (!data.layout.desktops.length) throw new Error('empty backup');
    await loadMarks();
    const wanted = data.saveTo || data.settings?.saveTo;
    const saveTo = wanted && findSaveFolder(wanted) === wanted ? wanted : null;
    let folder = null;
    let made = 0, lost = 0, unsafe = 0;
    const layout = structuredClone(data.layout);
    try {
    for (const d of layout.desktops) {
        const keep = [];
        for (const it of d.items || []) {
            if (!it.ref || mark(it.ref)) { keep.push(it); continue; }
            const m = data.marks?.[it.ref];
            if (!m?.url) { lost++; continue; }
            if (!isWebUrl(m.url)) { unsafe++; continue; }
            const have = findByUrl(m.url);
            if (have) it.ref = have.id;
            else {
                folder ||= await useSaveFolder(saveTo || store.settings.saveTo, made => { if (!saveTo) change({ t: 'set', values: { saveTo: made } }); });
                it.ref = await createMark(folder, m.title || m.url, m.url);
                made++;
            }
            keep.push(it);
        }
        d.items = keep;
    }
    } catch (e) {
        e.made = made;
        throw e;
    }
    await change({ t: 'replace', layout, settings: data.settings || {}, why: 'バックアップから戻す前' }).done;
    if (saveTo) await change({ t: 'set', values: { saveTo } }).done;
    showDesktop(0);
    const wall = data.wallpaper ? cleanWallpaper(await flatten(data.wallpaper)) : null;
    if (data.wallpaper && !wall) unsafe++;
    else await setWallpaper(wall);
    return { made, lost, unsafe };
}

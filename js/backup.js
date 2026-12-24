import { store, saveNow, setWallpaper, sharedSettings, LOCAL_ONLY } from './store.js';
import { loadMarks, mark, findByUrl, saveFolder, createMark } from './marks.js';

export function exportBackup() {
    const marks = {};
    for (const d of store.layout.desktops) for (const it of d.items) {
        const m = it.ref && mark(it.ref);
        if (m) marks[it.ref] = m.folder ? { folder: true, title: m.title } : { title: m.title, url: m.url };
    }
    const data = { app: 'tabaq', v: 2, at: new Date().toISOString(), layout: store.layout, settings: sharedSettings(store.settings), marks, wallpaper: store.wallpaper };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `tabaq-${new Date(data.at).toLocaleDateString('sv-SE')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readBackup(file) {
    let data = null;
    try { data = JSON.parse(await file.text()); } catch { return null; }
    return data && data.app === 'tabaq' && data.v === 2 && Array.isArray(data.layout?.desktops) ? data : null;
}

export async function restoreBackup(data) {
    await loadMarks();
    const folder = await saveFolder(data.settings?.saveTo || store.settings.saveTo);
    let made = 0, lost = 0;
    for (const d of data.layout.desktops) {
        const keep = [];
        for (const it of d.items) {
            if (!it.ref || mark(it.ref)) { keep.push(it); continue; }
            const m = data.marks?.[it.ref];
            if (!m?.url) { lost++; continue; }
            const have = findByUrl(m.url);
            it.ref = have ? have.id : await createMark(folder, m.title || m.url, m.url);
            if (!have) made++;
            keep.push(it);
        }
        d.items = keep;
    }
    store.layout = data.layout;
    const keep = Object.fromEntries(LOCAL_ONLY.map(k => [k, store.settings[k]]));
    Object.assign(store.settings, sharedSettings(data.settings || {}), keep);
    store.page = 0;
    await saveNow();
    await setWallpaper(data.wallpaper || null);
    await loadMarks();
    return { made, lost };
}

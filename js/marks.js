const OTHER = 'unfiled_____';

let nodes = new Map();
let kids = new Map();
const listeners = new Set();

export function onMarksChange(fn) { listeners.add(fn); }

function walk(into, byParent, node, parentId) {
    const n = { id: node.id, title: node.title, url: node.url, parentId, folder: !node.url && node.type !== 'separator', separator: node.type === 'separator', index: node.index };
    into.set(node.id, n);
    if (parentId) {
        if (!byParent.has(parentId)) byParent.set(parentId, []);
        byParent.get(parentId).push(n);
    }
    for (const child of node.children || []) walk(into, byParent, child, node.id);
}

export async function loadMarks() {
    const [root] = await browser.bookmarks.getTree();
    const next = new Map();
    const byParent = new Map();
    walk(next, byParent, root, null);
    for (const list of byParent.values()) list.sort((a, b) => a.index - b.index);
    nodes = next;
    kids = byParent;
}


let timer = null;
function refresh() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
        try { await loadMarks(); } catch { return; }
        for (const fn of listeners) fn();
    }, 80);
}
for (const ev of ['onCreated', 'onRemoved', 'onChanged', 'onMoved']) browser.bookmarks[ev].addListener(refresh);

export function mark(id) { return nodes.get(id); }

export function childrenOf(id) {
    return (kids.get(id) || []).filter(n => !n.separator);
}

export function pathOf(id) {
    const out = [];
    let n = nodes.get(id);
    n = n && nodes.get(n.parentId);
    while (n && n.parentId) { out.unshift(n.title); n = nodes.get(n.parentId); }
    return out.join(' › ');
}

export function allMarks() {
    return [...nodes.values()].filter(n => n.parentId && !n.separator);
}

export function folders() {
    return [...nodes.values()].filter(n => n.folder && n.parentId);
}

export function folderLabel(id) {
    const p = pathOf(id);
    const n = nodes.get(id);
    return p ? p + ' › ' + n.title : n.title;
}

export function findSaveFolder(saveTo) {
    if (saveTo && nodes.get(saveTo)?.folder) return saveTo;
    return childrenOf(OTHER).find(n => n.folder && n.title === 'TABaq')?.id || null;
}

async function ensureSaveFolder(saveTo) {
    const found = findSaveFolder(saveTo);
    if (found) return found;
    const made = await browser.bookmarks.create({ parentId: OTHER, title: 'TABaq' });
    await loadMarks();
    return made.id;
}

export async function useSaveFolder(saveTo, remember) {
    const folder = await ensureSaveFolder(saveTo);
    if (folder !== saveTo) await remember(folder);
    return folder;
}

export async function createMark(parentId, title, url) {
    const made = await browser.bookmarks.create({ parentId, title, url });
    await loadMarks();
    return made.id;
}

export function findByUrl(url) {
    return [...nodes.values()].find(n => n.url === url) || null;
}

export async function removeMark(id) {
    const n = nodes.get(id);
    if (!n) return;
    if (n.folder) await browser.bookmarks.removeTree(id);
    else await browser.bookmarks.remove(id);
    await loadMarks();
}

export async function renameMark(id, title) {
    await browser.bookmarks.update(id, { title });
    await loadMarks();
}

export async function changeMarkUrl(id, url) {
    await browser.bookmarks.update(id, { url });
    await loadMarks();
}

export function isFixed(id) {
    return /_{3,}$/.test(id);
}

export function countInside(id) {
    let n = 0;
    for (const x of descendants(id)) if (x !== id && mark(x) && !mark(x).folder) n++;
    return n;
}

export function descendants(id) {
    const out = new Set([id]);
    for (const x of out) for (const n of kids.get(x) || []) out.add(n.id);
    return out;
}

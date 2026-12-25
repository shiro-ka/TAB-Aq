import { el, button, overlay, toast, confirmBox, choiceBox } from './ui.js';
import { exportBackup, readBackup, restoreBackup } from './backup.js';
import { store, change, ask, setWallpaper, setPage, onSyncState, onStoreChange, newKey } from './store.js';
import { WALLS, CELLS } from './state.js';
import { folders, folderLabel, findSaveFolder } from './marks.js';
import { forgetIcons } from './favicon.js';

const set = values => change({ t: 'set', values }).done.catch(() => toast('設定を保存できませんでした'));

export function syncLine() {
    const s = store.syncState || {};
    if (!store.settings.sync) return '';
    if (s.error) return s.error;
    if (s.dirty) return '同期にまだ書いていない変更があります。書き終わるまで、この Firefox の並びを使います';
    return '同期しています';
}

function countText(c) {
    return `デスクトップ ${c.desktops} 枚・ブックマーク ${c.marks} 個・ウィジェット ${c.widgets} 個`;
}

async function turnSyncOn() {
    let r = await ask({ t: 'sync-on', use: 'ask' });
    if (r?.ask) {
        const use = await choiceBox({
            title: '同期とこの Firefox で並びが違います',
            message: `同期にある並び: ${countText(r.remote)}\nこの Firefox の並び: ${countText(r.local)}\n選ばなかったほうの並びは1つ残し、設定の「置き換える前の並びに戻す」で戻せます。`,
            choices: [
                { value: null, label: 'やめる' },
                { value: 'local', label: 'この Firefox の並びを使う' },
                { value: 'remote', label: '同期の並びに合わせる', cls: 'primary' }
            ]
        });
        if (!use) return null;
        r = await ask({ t: 'sync-on', use });
    }
    return r;
}

export function applyLook() {
    const root = document.documentElement;
    const wall = WALLS.find(w => w.key === store.settings.wall);
    const image = store.settings.wall === 'image' && store.wallpaper;
    root.style.setProperty('--wall', image ? `url("${store.wallpaper}")` : (wall || WALLS[0]).color);
    document.body.classList.toggle('light', !image && !!wall?.light);
    document.body.classList.toggle('image', !!image);
    const font = store.settings.font.trim();
    if (font) root.style.setProperty('--font', `"${font.replace(/"/g, '')}", sans-serif`);
    else root.style.removeProperty('--font');
}

export function fontAvailable(name) {
    const probe = 'abcdefghijklmnopqrstuvwxyz0123456789あいうえお漢字';
    const c = document.createElement('canvas').getContext('2d');
    const width = family => { c.font = `32px ${family}`; return c.measureText(probe).width; };
    const safe = `"${name.replace(/"/g, '')}"`;
    return ['monospace', 'serif', 'sans-serif'].some(base => width(`${safe}, ${base}`) !== width(base));
}

function readImage(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
    });
}

export async function openSettings() {
    const s = store.settings;
    const box = el('div', 'dialog');
    box.setAttribute('role', 'dialog');
    box.append(el('h2', null, '設定'));

    const multi = el('label', 'check', '複数のデスクトップを使う');
    const multiBox = el('input');
    multiBox.type = 'checkbox';
    multiBox.checked = s.multi;
    multi.append(multiBox);
    multiBox.addEventListener('change', () => {
        const on = multiBox.checked;
        change({ t: 'set', values: { multi: on }, desk: newKey('d') }).done.catch(() => toast('設定を保存できませんでした'));
        if (!on) setPage(0);
        toast(on ? '下の点でデスクトップを切り替えられます。横スクロールや ← → でもめくれます' : 'デスクトップ 1 だけを出します（ほかのデスクトップは残っています）');
    });

    const star = el('label', 'check', 'Firefox の星ボタンで作ったブックマークを自動で置く');
    const starBox = el('input');
    starBox.type = 'checkbox';
    starBox.checked = s.autoStar;
    star.append(starBox);
    starBox.addEventListener('change', () => set({ autoStar: starBox.checked }));

    const learn = el('label', 'check', '開いたサイトのアイコンを覚える（TAB Aq に置いたサイトだけ）');
    const learnBox = el('input');
    learnBox.type = 'checkbox';
    learnBox.checked = s.learnIcons;
    learn.append(learnBox);
    learnBox.addEventListener('change', () => set({ learnIcons: learnBox.checked }));
    const forget = el('div', 'btn-row');
    forget.append(button('btn', '覚えたアイコンを消す', async () => {
        try { await forgetIcons(); toast('覚えたアイコンを消しました'); } catch { toast('消せませんでした'); }
    }));

    const sync = el('label', 'check', 'Firefox アカウントで並びと設定を同期する');
    const syncBox = el('input');
    syncBox.type = 'checkbox';
    syncBox.checked = s.sync;
    sync.append(syncBox);
    const syncNote = el('small', 'sync-line');
    const showSync = () => { syncNote.textContent = syncLine(); syncNote.hidden = !syncNote.textContent; };
    showSync();
    const offSync = onSyncState(() => box.isConnected ? showSync() : offSync());
    syncBox.addEventListener('change', async () => {
        syncBox.disabled = true;
        try {
            if (!syncBox.checked) {
                await change({ t: 'set', values: { sync: false } }).done;
                toast('同期をやめました。今の並びはこの Firefox に残ります');
                return;
            }
            const r = await turnSyncOn();
            if (!r || r.error) {
                syncBox.checked = false;
                if (r?.error) toast(r.error);
                return;
            }
            toast(r.took ? '同期の並びに合わせました。前の並びは「置き換える前の並びに戻す」で戻せます'
                : r.wrote ? '同期を始めました。ほかの Firefox でもオンにすると、この並びを選べます'
                : '同期を始めました');
        } catch {
            syncBox.checked = store.settings.sync;
            toast('同期を切り替えられませんでした');
        } finally {
            syncBox.disabled = false;
            showSync();
        }
    });

    const beforeField = el('div', 'field before-field');
    const showBefore = () => {
        const b = store.before;
        beforeField.hidden = !b;
        if (!b) return;
        const when = new Date(b.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        beforeField.replaceChildren(el('span', null, `残してある並び: ${b.why}（${when}）`), button('btn', '置き換える前の並びに戻す', async () => {
            const ok = await confirmBox({ title: '残してある並びに戻す', message: '今の並びと入れ替えます。今の並びは代わりに残すので、もう一度押すと戻せます。', ok: '戻す' });
            if (!ok) return;
            try {
                const r = await ask({ t: 'restore-before' });
                toast(r?.restored ? '戻しました' : '残してある並びがありません');
            } catch { toast('戻せませんでした'); }
        }));
    };
    const preField = el('div', 'field before-field');
    const showPre = () => {
        const p = store.pre;
        preField.hidden = !p?.layout;
        if (preField.hidden) return;
        const when = new Date(p.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        const row = el('div', 'btn-row');
        preField.replaceChildren(el('span', null, `このバージョンに更新する前の並び（${when}）`), row);
        row.append(button('btn', '書き出す', () => exportBackup({ layout: p.layout, settings: p.settings, wallpaper: p.wallpaper }, 'tabaq-before-update')), button('btn', '戻す', async () => {
            const ok = await confirmBox({ title: '更新する前の並びに戻す', message: '今の並びと入れ替えます。今の並びは「残してある並び」として残すので、そこから戻せます。', ok: '戻す' });
            if (!ok) return;
            try {
                const r = await ask({ t: 'restore-pre' });
                toast(r?.restored ? '更新する前の並びに戻しました' : '更新する前の並びがありません');
            } catch { toast('戻せませんでした'); }
        }));
    };
    showPre();
    showBefore();
    const offBefore = onStoreChange(() => { if (!box.isConnected) return offBefore(); showBefore(); showPre(); });

    const saveField = el('label', 'field', 'TAB Aq で作ったブックマークの既定の保存先');
    const saveSel = el('select');
    const current = findSaveFolder(s.saveTo);
    if (!current) {
        const o = el('option', null, 'その他のブックマーク › TABaq（最初に保存するときに作ります）');
        o.value = '';
        o.selected = true;
        saveSel.append(o);
    }
    for (const f of folders().map(f => ({ id: f.id, label: folderLabel(f.id) })).sort((a, b) => a.label.localeCompare(b.label, 'ja'))) {
        const o = el('option', null, f.label);
        o.value = f.id;
        if (f.id === current) o.selected = true;
        saveSel.append(o);
    }
    saveSel.addEventListener('change', () => set({ saveTo: saveSel.value || null }));
    saveField.append(saveSel);

    const gridField = el('label', 'field', '並べ方');
    const gridSel = el('select');
    for (const [v, t] of [['fixed', '固定（10×6。窓に合わせて大きさが変わる）'], ['down', '縦に伸びる（横は 10 マス、下へいくらでも）'], ['wide', '右下に伸びる'], ['all', '全方向に伸びる']]) {
        const o = el('option', '', t);
        o.value = v;
        o.selected = s.grid === v;
        gridSel.append(o);
    }
    gridField.append(gridSel);
    const cellField = el('label', 'field', 'マスの大きさ（この Firefox だけ）');
    const cellSel = el('select');
    for (const [v, t] of CELLS.map((v, i) => [v, ['小', '中', '大'][i]])) {
        const o = el('option', '', t);
        o.value = v;
        o.selected = s.cell === v;
        cellSel.append(o);
    }
    cellField.append(cellSel);
    cellField.hidden = s.grid === 'fixed';
    gridSel.addEventListener('change', () => {
        cellField.hidden = gridSel.value === 'fixed';
        set({ grid: gridSel.value });
    });
    cellSel.addEventListener('change', () => set({ cell: Number(cellSel.value) }));

    const wallField = el('div', 'field', '壁紙');
    const swatches = el('div', 'swatches');
    const mark = () => swatches.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === store.settings.wall)));
    for (const w of WALLS) {
        const b = button('swatch');
        b.dataset.key = w.key;
        b.style.background = w.color;
        b.setAttribute('aria-label', w.label);
        b.title = w.label;
        b.addEventListener('click', () => { set({ wall: w.key }); applyLook(); mark(); });
        swatches.append(b);
    }
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    const pick = button('swatch swatch-pick', '画像を選ぶ', () => file.click());
    pick.dataset.key = 'image';
    file.addEventListener('change', async () => {
        const f = file.files[0];
        if (!f) return;
        try {
            await setWallpaper(await readImage(f));
            await change({ t: 'set', values: { wall: 'image' } }).done;
            mark();
        } catch {
            toast('画像を読み込めませんでした');
        }
    });
    swatches.append(pick, file);
    wallField.append(swatches);
    mark();

    const fontField = el('label', 'field', 'フォント（空ならブラウザの既定）');
    const fontInput = el('input');
    fontInput.type = 'text';
    fontInput.value = s.font;
    fontInput.placeholder = 'パソコンに入っているフォントの名前';
    const fontNote = el('small');
    const checkFont = () => {
        const v = fontInput.value.trim();
        fontNote.textContent = !v ? '' : fontAvailable(v) ? `「${v}」で表示しています` : `「${v}」は見つかりません。ブラウザの既定のフォントで表示しています`;
    };
    let fontTimer;
    fontInput.addEventListener('input', () => {
        clearTimeout(fontTimer);
        fontTimer = setTimeout(() => { set({ font: fontInput.value.trim() }); applyLook(); checkFont(); }, 300);
    });
    fontField.append(fontInput, fontNote);
    checkFont();

    const backField = el('div', 'field', 'バックアップ（並び・設定・壁紙と、並べたブックマークの URL）');
    const backRow = el('div', 'btn-row');
    const backFile = el('input');
    backFile.type = 'file';
    backFile.accept = 'application/json,.json';
    backFile.hidden = true;
    backFile.addEventListener('change', async () => {
        const f = backFile.files[0];
        backFile.value = '';
        if (!f) return;
        const data = await readBackup(f);
        if (!data) { toast('TAB Aq のバックアップのファイルではありません'); return; }
        const ok = await confirmBox({ title: 'バックアップから戻す', message: `${new Date(data.at).toLocaleDateString('sv-SE')} のバックアップで、今の並びと設定を置き換えます。この Firefox に無いブックマークは、控えの URL から作り直します。`, ok: '戻す', error: true });
        if (!ok) return;
        let r;
        try { r = await restoreBackup(data); } catch (e) { toast(e.made ? `途中で止まりました。作り直したブックマーク ${e.made} 件は残っています` : '戻せませんでした'); return; }
        o.remove();
        toast(`戻しました${r.made ? `（ブックマークを ${r.made} 件作り直しました）` : ''}${r.lost ? `。フォルダ ${r.lost} 件は見つからず外しました` : ''}${r.unsafe ? `。http(s) 以外の URL や画像でない壁紙 ${r.unsafe} 件は読み込みませんでした` : ''}`);
    });
    backRow.append(button('btn', '書き出す', exportBackup), button('btn', 'ファイルから戻す…', () => backFile.click()), backFile);
    backField.append(backRow);

    const act = el('div', 'actions');
    const o = overlay(box);
    act.append(button('btn primary', '閉じる', () => o.remove()));
    box.append(multi, gridField, cellField, star, learn, forget, sync, syncNote, beforeField, saveField, wallField, fontField, backField, preField, act);
    multiBox.focus();
}

import { el, button, overlay, toast, confirmBox } from './ui.js';
import { exportBackup, readBackup, restoreBackup } from './backup.js';
import { store, save, WALLS, CELLS, setWallpaper, setSync, refit } from './store.js';
import { folders, folderLabel, saveFolder } from './marks.js';
import { render } from './bus.js';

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
        s.multi = multiBox.checked;
        if (s.multi && store.layout.desktops.length < 2) store.layout.desktops.push({ items: [] });
        if (!s.multi) store.page = 0;
        save(); render();
        toast(s.multi ? '下の点でデスクトップを切り替えられます。横スクロールや ← → でもめくれます' : '1枚目のデスクトップだけを出します（ほかのデスクトップは残っています）');
    });

    const star = el('label', 'check', 'Firefox の星ボタンで作ったブックマークを自動で置く');
    const starBox = el('input');
    starBox.type = 'checkbox';
    starBox.checked = s.autoStar && await browser.permissions.contains({ permissions: ['tabs'] });
    star.append(starBox);
    starBox.addEventListener('change', async () => {
        if (starBox.checked) {
            const ok = await browser.permissions.request({ permissions: ['tabs'] });
            if (!ok) { starBox.checked = false; return; }
        }
        s.autoStar = starBox.checked;
        save();
    });

    const sync = el('label', 'check', 'Firefox アカウントで並びと設定を同期する');
    const syncBox = el('input');
    syncBox.type = 'checkbox';
    syncBox.checked = s.sync;
    sync.append(syncBox);
    syncBox.addEventListener('change', async () => {
        const took = await setSync(syncBox.checked);
        if (took) { o.remove(); render(); }
        toast(!syncBox.checked ? '同期をやめました。今の並びはこの Firefox に残ります'
            : took ? 'ほかの Firefox で同期した並びに揃えました'
            : '同期を始めました。ほかの Firefox でもオンにすると、この並びに揃います');
    });

    const saveField = el('label', 'field', 'TABaq で作ったブックマークの既定の保存先');
    const saveSel = el('select');
    const current = await saveFolder(s.saveTo);
    if (s.saveTo !== current) { s.saveTo = current; save(); }
    for (const f of folders().map(f => ({ id: f.id, label: folderLabel(f.id) })).sort((a, b) => a.label.localeCompare(b.label, 'ja'))) {
        const o = el('option', null, f.label);
        o.value = f.id;
        if (f.id === current) o.selected = true;
        saveSel.append(o);
    }
    saveSel.addEventListener('change', () => { s.saveTo = saveSel.value; save(); });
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
        s.grid = gridSel.value;
        cellField.hidden = s.grid === 'fixed';
        const left = refit();
        if (left) toast(`入りきらない ${left} 個は、はみ出したまま残しています`);
        save(); render();
    });
    cellSel.addEventListener('change', () => { s.cell = Number(cellSel.value); save(); render(); });

    const wallField = el('div', 'field', '壁紙');
    const swatches = el('div', 'swatches');
    const mark = () => swatches.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === s.wall)));
    for (const w of WALLS) {
        const b = button('swatch');
        b.dataset.key = w.key;
        b.style.background = w.color;
        b.setAttribute('aria-label', w.key);
        b.addEventListener('click', () => { s.wall = w.key; save(); applyLook(); mark(); });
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
            s.wall = 'image';
            save(); applyLook(); mark();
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
        fontTimer = setTimeout(() => { s.font = fontInput.value.trim(); save(); applyLook(); checkFont(); }, 300);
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
        if (!data) { toast('TABaq のバックアップのファイルではありません'); return; }
        const ok = await confirmBox({ title: 'バックアップから戻す', message: `${data.at.slice(0, 10)} のバックアップで、今の並びと設定を置き換えます。この Firefox に無いブックマークは、控えの URL から作り直します。`, ok: '戻す', danger: true });
        if (!ok) return;
        const r = await restoreBackup(data);
        o.remove();
        applyLook(); render();
        toast(`戻しました${r.made ? `（ブックマークを ${r.made} 件作り直しました）` : ''}${r.lost ? `。フォルダ ${r.lost} 件は見つからず外しました` : ''}`);
    });
    backRow.append(button('btn', '書き出す', exportBackup), button('btn', 'ファイルから戻す…', () => backFile.click()), backFile);
    backField.append(backRow);

    const act = el('div', 'actions');
    const o = overlay(box);
    act.append(button('btn primary', '閉じる', () => o.remove()));
    box.append(multi, gridField, cellField, star, sync, saveField, wallField, fontField, backField, act);
    multiBox.focus();
}

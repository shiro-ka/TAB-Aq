import { el, button, overlay, toast, confirmBox, choiceBox, checkField, selectField } from './ui.js';
import { applyLook } from './look.js';
import { folderOptions } from './actions.js';
import { exportBackup, readBackup, restoreBackup } from './backup.js';
import { store, change, ask, setWallpaper, showDesktop, onSyncState, onOutsideChange, currentDeskId, newKey } from './store.js';
import { WALLS, CELLS, CELL_LABELS, GROWTH, THEMES, THEME_LABELS, ACCENTS, cleanWallpaper } from './state.js';
import { hasThemeApi } from './firefox-theme.js';
import { findSaveFolder } from './marks.js';
import { forgetIcons } from './favicon.js';

const set = values => change({ t: 'set', values }).done.catch(() => toast('設定を保存できませんでした'));

export function syncLine() {
    const s = store.syncState || {};
    if (!store.settings.sync) return '';
    if (s.error) return s.error;
    if (s.choose) return 'ほかの Firefox の配置が届きました。どちらを使うか選ぶまで、同期を止めています';
    if (s.dirty) return '同期にまだ書いていない変更があります。書き終わるまで、この Firefox の配置を使います';
    if (s.met) return '同期しています';
    return 'まだほかの Firefox とつながっていません';
}

function syncHelp() {
    if (!store.settings.sync) return '';
    const how = store.syncState?.met ? '' : 'どの Firefox でも、アカウントにログインし、Firefox の同期の「アドオン」とこの設定をオンにしてください（届くまで10分ほどかかります）。\n';
    return how + '90日より長く使っていなかった Firefox をつなぐと、そのあいだに消したものが戻ることがあります。\nパソコンの時計が大きくずれていると、古いほうの変更が残ることがあります。';
}

function countText(c) {
    return `デスクトップ ${c.desktops} 枚・ブックマーク ${c.marks} 個・ウィジェット ${c.widgets} 個`;
}

async function turnSyncOn() {
    let r = await ask({ t: 'sync-on', use: 'ask' });
    if (r?.ask) {
        const what = r.layout ? '配置' : '設定';
        const use = await choiceBox({
            title: `同期とこの Firefox で${what}が違います`,
            message: (r.layout ? `同期にある配置: ${countText(r.remote)}\nこの Firefox の配置: ${countText(r.local)}\n` : 'テーマや壁紙などの設定が違います。配置は同じです。\n') + `選ばなかったほうの${what}は1つ残し、設定の「置き換える前の配置に戻す」で戻せます。`,
            choices: [
                { value: null, label: 'やめる' },
                { value: 'local', label: `この Firefox の${what}を使う` },
                { value: 'remote', label: `同期の${what}に合わせる`, cls: 'primary' }
            ]
        });
        if (!use) return null;
        r = await ask({ t: 'sync-on', use });
    }
    return r;
}

function fontAvailable(name) {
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

    const multi = checkField('複数のデスクトップを使う', s.multi, on => {
        change({ t: 'set', values: { multi: on }, desk: newKey('d') }).done.catch(() => toast('設定を保存できませんでした'));
        if (!on) showDesktop(0);
        toast(on ? '下の点でデスクトップを切り替えられます。横スクロールや ← → でもめくれます' : 'デスクトップ 1 だけを出します（ほかのデスクトップは残っています）');
    });

    const star = checkField('Firefox の星ボタンで作ったブックマークを自動で置く', s.autoStar, on => set({ autoStar: on }));
    const learn = checkField('開いたサイトのアイコンを覚える（TAB Aq に置いたサイトだけ）', s.learnIcons, on => set({ learnIcons: on }));
    const forget = el('div', 'btn-row');
    forget.append(button('btn', '覚えたアイコンを消す', async () => {
        try { await forgetIcons(); toast('覚えたアイコンを消しました'); } catch { toast('消せませんでした'); }
    }));

    const sync = checkField('Firefox アカウントで配置と設定を同期する', s.sync);
    const syncBox = sync.input;
    const syncNote = el('small', 'sync-line');
    const syncMore = el('small', 'sync-help');
    const chooseRow = el('div', 'btn-row');
    chooseRow.append(button('btn', '配置を選ぶ…', async () => {
        try {
            const r = await turnSyncOn();
            if (r?.error) toast(r.error);
            else if (r) toast(r.took ? '同期のほうに合わせました。前の配置と設定は「置き換える前の配置に戻す」で戻せます' : 'この Firefox のほうで同期を始めました');
        } catch { toast('切り替えられませんでした'); }
    }));
    const showSync = () => { syncNote.textContent = syncLine(); syncNote.hidden = !syncNote.textContent; syncMore.textContent = syncHelp(); syncMore.hidden = !syncMore.textContent; chooseRow.hidden = !(store.settings.sync && store.syncState?.choose); };
    showSync();
    const offSync = onSyncState(() => box.isConnected ? showSync() : offSync());
    syncBox.addEventListener('change', async () => {
        syncBox.disabled = true;
        try {
            if (!syncBox.checked) {
                await change({ t: 'set', values: { sync: false } }).done;
                toast('同期をやめました。今の配置はこの Firefox に残ります');
                return;
            }
            const r = await turnSyncOn();
            if (!r || r.error) {
                syncBox.checked = false;
                if (r?.error) toast(r.error);
                return;
            }
            toast(r.took ? '同期のほうに合わせました。前の配置と設定は「置き換える前の配置に戻す」で戻せます'
                : r.wrote ? '同期を始めました。ほかの Firefox でもオンにすると、この配置を選べます'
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
        beforeField.replaceChildren(el('span', null, `残してある配置: ${b.why.replaceAll('並び', '配置')}（${when}）`), button('btn', '置き換える前の配置に戻す', async () => {
            const ok = await confirmBox({ title: '残してある配置に戻す', message: '今の配置と入れ替えます。今の配置は代わりに残すので、もう一度押すと戻せます。', ok: '戻す' });
            if (!ok) return;
            try {
                const r = await ask({ t: 'restore-before' });
                toast(r?.restored ? '戻しました' : '残してある配置がありません');
            } catch { toast('戻せませんでした'); }
        }));
    };
    const lostField = el('div', 'field');
    const showLost = () => {
        lostField.hidden = !store.lost.length;
        lostField.replaceChildren('ほかの Firefox と重なって、残らなかったメモの文', ...store.lost.map(x => {
            const row = el('div', 'before-field lost-row');
            const text = el('span', 'clip', x.text.trim().split('\n')[0]);
            text.title = x.text;
            const act = el('div', 'btn-row');
            act.append(button('btn', 'メモに戻す', async () => {
                try {
                    const r = await change({ t: 'widget', widget: 'memo', k: newKey('w'), desk: currentDeskId(), data: { text: x.text } }).done;
                    if (r.full) { toast('空いているマスがありません'); return; }
                    await ask({ t: 'forget-lost', id: x.id });
                    toast('新しいメモにしました');
                } catch { toast('戻せませんでした'); }
            }), button('btn', '消す', () => ask({ t: 'forget-lost', id: x.id }).catch(() => toast('消せませんでした'))));
            row.append(text, act);
            return row;
        }));
    };
    const preField = el('div', 'field before-field');
    const showPre = () => {
        const p = store.pre;
        preField.hidden = !p?.layout;
        if (preField.hidden) return;
        const when = new Date(p.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        const row = el('div', 'btn-row');
        preField.replaceChildren(el('span', null, `このバージョンに更新する前の配置（${when}）`), row);
        row.append(button('btn', '書き出す', () => exportBackup({ layout: p.layout, settings: p.settings, wallpaper: p.wallpaper }, 'tabaq-before-update')), button('btn', '戻す', async () => {
            const ok = await confirmBox({ title: '更新する前の配置に戻す', message: '今の配置と入れ替えます。今の配置は「残してある配置」として残すので、そこから戻せます。', ok: '戻す' });
            if (!ok) return;
            try {
                const r = await ask({ t: 'restore-pre' });
                toast(r?.restored ? '更新する前の配置に戻しました' : '更新する前の配置がありません');
            } catch { toast('戻せませんでした'); }
        }));
    };
    showPre();
    showBefore();
    showLost();
    const showValues = () => {
        const now = store.settings;
        multi.input.checked = now.multi;
        star.input.checked = now.autoStar;
        learn.input.checked = now.learnIcons;
        if (!syncBox.disabled) syncBox.checked = now.sync;
        showSync();
        saveField.select.value = findSaveFolder(now.saveTo) || '';
        gridField.select.value = now.grid;
        cellField.select.value = now.cell;
        cellField.hidden = now.grid === 'fixed';
        themeField.select.value = now.theme;
        accentField.select.value = now.accent;
        if (!fontTimer && document.activeElement !== fontInput) fontInput.value = now.font;
        showPicked();
    };
    const offBefore = onOutsideChange(() => { if (!box.isConnected) return offBefore(); showBefore(); showPre(); showLost(); showValues(); });

    const current = findSaveFolder(s.saveTo);
    const saveOptions = [...(current ? [] : [{ value: '', label: 'その他のブックマーク › TABaq（最初に保存するときに作ります）' }]), ...folderOptions()];
    const saveField = selectField('TAB Aq で作ったブックマークの既定の保存先', saveOptions, current || '', v => set({ saveTo: v || null }));

    const cellField = selectField('マスの大きさ（この Firefox だけ）', CELLS.map((v, i) => ({ value: v, label: CELL_LABELS[i] })), s.cell, v => set({ cell: Number(v) }));
    cellField.hidden = s.grid === 'fixed';
    const gridField = selectField('並べ方', Object.entries(GROWTH).map(([value, g]) => ({ value, label: g.label })), s.grid, v => {
        cellField.hidden = v === 'fixed';
        set({ grid: v });
    });

    const themeField = selectField('テーマ', THEMES.filter(v => v !== 'firefox' || hasThemeApi()).map(v => ({ value: v, label: THEME_LABELS[v] || v })), s.theme, v => { set({ theme: v }); applyLook(); });
    const accentField = selectField('アクセント', ACCENTS.map(v => ({ value: v, label: v })), s.accent, v => { set({ accent: v }); applyLook(); });

    const wallField = el('div', 'field', '壁紙');
    const swatches = el('div', 'swatches');
    const showPicked = () => swatches.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === store.settings.wall)));
    for (const w of WALLS) {
        const b = button('swatch');
        b.dataset.key = w.key;
        b.style.background = w.color;
        b.setAttribute('aria-label', w.label);
        b.title = w.label;
        b.addEventListener('click', () => { set({ wall: w.key }); applyLook(); showPicked(); });
        swatches.append(b);
    }
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp';
    file.hidden = true;
    const pick = button('swatch swatch-pick', '画像を選ぶ', () => file.click());
    pick.dataset.key = 'image';
    file.addEventListener('change', async () => {
        const f = file.files[0];
        file.value = '';
        if (!f) return;
        try {
            const image = cleanWallpaper(await readImage(f));
            if (!image) { toast('この形式の画像は壁紙に使えません'); return; }
            await setWallpaper(image);
            await change({ t: 'set', values: { wall: 'image' } }).done;
            showPicked();
        } catch {
            toast('画像を読み込めませんでした');
        }
    });
    swatches.append(pick, file);
    wallField.append(swatches);
    showPicked();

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
    let fontTimer = 0;
    fontInput.addEventListener('input', () => {
        clearTimeout(fontTimer);
        fontTimer = setTimeout(() => { fontTimer = 0; set({ font: fontInput.value.trim() }); applyLook(); checkFont(); }, 300);
    });
    fontField.append(fontInput, fontNote);
    checkFont();

    const backField = el('div', 'field', 'バックアップ（配置・設定・壁紙と、並べたブックマークの URL）');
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
        if (!data.layout.desktops.length) { toast('このバックアップは中身が空なので読み込みませんでした。今の配置はそのままです'); return; }
        const ok = await confirmBox({ title: 'バックアップから戻す', message: `${new Date(data.at).toLocaleDateString('sv-SE')} のバックアップで、今の配置と設定を置き換えます。この Firefox に無いブックマークは、控えの URL から作り直します。`, ok: '戻す', error: true });
        if (!ok) return;
        let r;
        try { r = await restoreBackup(data); } catch (e) { toast(e.made ? `途中で止まりました。作り直したブックマーク ${e.made} 件は残っています` : '戻せませんでした'); return; }
        layer.close();
        toast(`戻しました${r.made ? `（ブックマークを ${r.made} 件作り直しました）` : ''}${r.lost ? `。フォルダ ${r.lost} 件は見つからず外しました` : ''}${r.unsafe ? `。http(s) 以外の URL や画像でない壁紙 ${r.unsafe} 件は読み込みませんでした` : ''}`);
    });
    backRow.append(button('btn', '書き出す', () => exportBackup()), button('btn', 'ファイルから戻す…', () => backFile.click()), backFile);
    backField.append(backRow);

    const act = el('div', 'actions');
    const layer = overlay(box);
    act.append(button('btn primary', '閉じる', () => layer.close()));
    box.append(multi, gridField, cellField, star, learn, forget, sync, syncNote, chooseRow, syncMore, lostField, beforeField, saveField, themeField, accentField, wallField, fontField, backField, preField, act);
    multi.input.focus();
}

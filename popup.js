import { store, loadStore, desktops } from './js/store.js';
import { applyTheme } from './js/look.js';

const $ = sel => document.querySelector(sel);

$('.pop-open').addEventListener('click', async () => {
    await browser.tabs.create({ url: browser.runtime.getURL('newtab.html') });
    window.close();
});

async function init() {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    await loadStore();
    applyTheme(store.settings);
    const page = $('.pop-page');
    if (!tab || !/^https?:/.test(tab.url || '')) {
        page.hidden = true;
        return;
    }
    $('.pop-title').textContent = tab.title || tab.url;
    if (store.settings.multi) {
        const sel = $('.pop-desk-sel');
        desktops().forEach((d, i) => {
            const o = document.createElement('option');
            o.value = d.id;
            o.textContent = `デスクトップ ${i + 1}`;
            sel.append(o);
        });
        $('.pop-desk').hidden = false;
    }
    const button = $('.pop-place');
    button.addEventListener('click', async () => {
        button.disabled = true;
        const desk = $('.pop-desk-sel').value || desktops()[0].id;
        try {
            const r = await browser.runtime.sendMessage({ type: 'place-page', url: tab.url, title: tab.title, desk });
            $('.pop-result').textContent = r.full ? '空いているマスがありません' : r.have ? '選んだデスクトップにもう置いてあります' : '置きました';
        } catch {
            $('.pop-result').textContent = '置けませんでした';
        }
        button.disabled = false;
    });
}

init();

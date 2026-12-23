import { store, loadStore, desktops } from './js/store.js';

const $ = sel => document.querySelector(sel);

$('.pop-open').addEventListener('click', async () => {
    await browser.tabs.create({ url: browser.runtime.getURL('newtab.html') });
    window.close();
});

async function init() {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    await loadStore();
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
            o.value = String(i);
            o.textContent = `${i + 1}枚目`;
            sel.append(o);
        });
        $('.pop-desk').hidden = false;
    }
    const button = $('.pop-place');
    button.addEventListener('click', async () => {
        button.disabled = true;
        const desk = Number($('.pop-desk-sel').value || 0);
        const r = await browser.runtime.sendMessage({ type: 'place-page', url: tab.url, title: tab.title, desk });
        $('.pop-result').textContent = r.full ? '空いている升目がありません' : r.have ? 'このデスクトップにもう置いてあります' : '置きました';
        button.disabled = false;
    });
}

init();

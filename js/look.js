import { store } from './store.js';
import { WALLS } from './state.js';
import { hasThemeApi, readLook, paint, remember, isLight, lightQuery } from './firefox-theme.js';

let asked = 0;
let shown = '';
let watching = false;

export function applyTheme(s, done = () => {}) {
    const key = `${s.theme} ${s.accent}`;
    if (key === shown) return done();
    shown = key;
    const root = document.documentElement;
    const firefox = s.theme === 'firefox' && hasThemeApi();
    root.dataset.tabaqTheme = `${firefox ? 'trench' : s.theme} ${s.accent}`;
    const turn = ++asked;
    if (!firefox) {
        paint(root, null);
        remember('');
        return done();
    }
    if (!watching) {
        watching = true;
        const again = () => {
            if (store.settings.theme !== 'firefox') return;
            shown = '';
            applyTheme(store.settings, done);
        };
        browser.theme.onUpdated?.addListener(again);
        lightQuery().addEventListener('change', again);
    }
    readLook(s.accent).then(next => {
        if (turn !== asked) return;
        paint(root, next);
        remember('firefox', next);
        done();
    });
}

export function applyLook() {
    applyTheme(store.settings, applyWall);
    applyWall();
    const root = document.documentElement;
    const font = store.settings.font.trim();
    if (font) root.style.setProperty('--font', `"${font.replace(/"/g, '')}", sans-serif`);
    else root.style.removeProperty('--font');
}

function applyWall() {
    const root = document.documentElement;
    const wall = WALLS.find(w => w.key === store.settings.wall);
    const image = store.settings.wall === 'image' && store.wallpaper;
    root.style.setProperty('--wall', image ? `url("${store.wallpaper}")` : (wall || WALLS[0]).color);
    const themeLight = isLight(getComputedStyle(root).getPropertyValue('--tabaq-color-bg').trim());
    const light = !image && (wall?.light || (!wall || wall.key === 'theme') && themeLight);
    document.body.classList.toggle('light', !!light);
    document.body.classList.toggle('dark-wall', !light && themeLight);
    document.body.classList.toggle('image', !!image);
}

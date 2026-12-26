import { store } from './store.js';
import { WALLS } from './state.js';
import { toBlob } from './picture.js';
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
    const theme = `${firefox ? 'trench' : s.theme} ${s.accent}`;
    root.dataset.tabaqTheme = theme;
    const turn = ++asked;
    if (!firefox) {
        paint(root, null);
        remember({ theme, look: null });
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
        remember({ theme, look: next });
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

let picture = { data: null, url: null };

function pictureUrl(data) {
    if (data === picture.data) return picture.url;
    if (picture.url) URL.revokeObjectURL(picture.url);
    const blob = data && toBlob(data);
    picture = { data, url: blob && URL.createObjectURL(blob) };
    return picture.url;
}

function applyWall() {
    const root = document.documentElement;
    const wall = WALLS.find(w => w.key === store.settings.wall);
    const image = store.settings.wall === 'image' && store.wallpaper;
    const color = (wall || WALLS[0]).color;
    const url = pictureUrl(image || null);
    root.style.setProperty('--wall', url ? `url("${url}")` : color);
    remember({ wall: color });
    const themeLight = isLight(getComputedStyle(root).getPropertyValue('--tabaq-color-bg').trim());
    const light = !image && (wall?.light || (!wall || wall.key === 'theme') && themeLight);
    document.body.classList.toggle('light', !!light);
    document.body.classList.toggle('dark-wall', !light && themeLight);
    document.body.classList.toggle('image', !!image);
}

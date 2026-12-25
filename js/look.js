import { store } from './store.js';
import { WALLS } from './state.js';

export function applyTheme(s) {
    document.documentElement.dataset.tabaqTheme = `${s.theme} ${s.accent}`;
}

export function applyLook() {
    const root = document.documentElement;
    applyTheme(store.settings);
    const wall = WALLS.find(w => w.key === store.settings.wall);
    const image = store.settings.wall === 'image' && store.wallpaper;
    root.style.setProperty('--wall', image ? `url("${store.wallpaper}")` : (wall || WALLS[0]).color);
    document.body.classList.toggle('light', !image && !!wall?.light);
    document.body.classList.toggle('image', !!image);
    const font = store.settings.font.trim();
    if (font) root.style.setProperty('--font', `"${font.replace(/"/g, '')}", sans-serif`);
    else root.style.removeProperty('--font');
}

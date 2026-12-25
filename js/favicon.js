const CACHE_KEY = 'tabaq-favicon-cache';
export const SEEN_KEY = 'tabaq-favicon-seen';
const PATHS = ['/favicon.ico', '/favicon.svg', '/favicon.png'];
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const MISS_AGE = 3 * 24 * 60 * 60 * 1000;
const SEEN_MAX = 400;
const SEEN_SIDE = 64;
const SEEN_BYTES = 24000;

let cache = {};
let seen = {};
let saveTimer = null;
let learning = Promise.resolve();

export async function loadFaviconCache() {
    try {
        const got = await browser.storage.local.get([CACHE_KEY, SEEN_KEY]);
        cache = got[CACHE_KEY] || {};
        seen = got[SEEN_KEY] || {};
    } catch {
        cache = {};
        seen = {};
    }
    const old = Object.keys(cache).filter(h => cache[h]?.url?.startsWith('https://icons.duckduckgo.com/'));
    if (old.length) {
        for (const h of old) delete cache[h];
        persist();
    }
}

function persist() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        browser.storage.local.set({ [CACHE_KEY]: cache }).catch(() => {});
    }, 1000);
}

function remember(host, url) {
    const prev = cache[host];
    if (prev && prev.url === url && Date.now() - prev.ts < MAX_AGE) return;
    cache[host] = { url, ts: Date.now() };
    persist();
}

function missed(host) {
    if (globalThis.navigator?.onLine === false) return;
    if (cache[host]?.url) return;
    cache[host] = { url: null, ts: Date.now() };
    persist();
}

function letter(box, title) {
    box.textContent = (title || '?').trim().slice(0, 1).toUpperCase();
}

export function fillFavicon(box, url, title) {
    let u;
    try { u = new URL(url); } catch { letter(box, title); return; }
    if (!/^https?:$/.test(u.protocol)) { letter(box, title); return; }
    const host = u.hostname;
    const learned = seen[host]?.src;
    const entry = cache[host];
    const fresh = entry && Date.now() - entry.ts < (entry.url === null ? MISS_AGE : MAX_AGE);
    if (!learned && fresh && entry.url === null) { letter(box, title); return; }
    const order = [...new Set([learned, fresh && entry.url, ...PATHS.map(p => u.origin + p)].filter(Boolean))];
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    let i = 0;
    img.onload = () => {
        if (img.naturalWidth <= 1) { img.onerror(); return; }
        if (order[i] !== learned) remember(host, order[i]);
    };
    img.onerror = () => {
        i++;
        if (i < order.length) { img.src = order[i]; return; }
        missed(host);
        img.remove();
        letter(box, title);
    };
    img.src = order[0];
    box.replaceChildren(img);
}

function siteOf(host) {
    return host.replace(/^www\./, '');
}

function shrink(src) {
    return new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
            const w = img.naturalWidth, h = img.naturalHeight;
            if (w <= 1) { resolve(null); return; }
            if (w <= SEEN_SIDE && h <= SEEN_SIDE && src.length <= SEEN_BYTES) { resolve(src); return; }
            const k = SEEN_SIDE / Math.max(w, h, SEEN_SIDE);
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round((w || SEEN_SIDE) * k));
            c.height = Math.max(1, Math.round((h || SEEN_SIDE) * k));
            try {
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                const out = c.toDataURL('image/png');
                resolve(out.length <= SEEN_BYTES ? out : null);
            } catch { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

export async function learnIcon(pageUrl, iconUrl) {
    let page, icon;
    try { page = new URL(pageUrl); icon = new URL(iconUrl); } catch { return; }
    if (!/^https?:$/.test(page.protocol)) return;
    const host = page.hostname;
    let src;
    if (icon.protocol === 'data:') {
        if (!/^data:image\//i.test(iconUrl)) return;
        src = /^data:image\/svg/i.test(iconUrl) ? (iconUrl.length <= SEEN_BYTES ? iconUrl : null) : await shrink(iconUrl);
    } else if (/^https?:$/.test(icon.protocol)) {
        const site = siteOf(host);
        if (icon.hostname !== site && !icon.hostname.endsWith('.' + site)) return;
        src = icon.href.length <= 2000 ? icon.href : null;
    }
    if (!src) return;
    learning = learning.then(() => keepIcon(host, src), () => keepIcon(host, src));
    return learning;
}

async function keepIcon(host, src) {
    const all = (await browser.storage.local.get(SEEN_KEY))[SEEN_KEY] || {};
    if (all[host]?.src === src && Date.now() - all[host].ts < MAX_AGE) return;
    all[host] = { src, ts: Date.now() };
    const hosts = Object.keys(all);
    if (hosts.length > SEEN_MAX) hosts.sort((a, b) => all[a].ts - all[b].ts).slice(0, hosts.length - SEEN_MAX).forEach(h => delete all[h]);
    await browser.storage.local.set({ [SEEN_KEY]: all });
}

export function forgetIcons() {
    seen = {};
    return browser.storage.local.remove(SEEN_KEY);
}

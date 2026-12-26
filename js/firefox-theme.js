const BG = ['ntp_background', 'frame', 'toolbar', 'popup'];
const PANEL = ['ntp_card_background', 'popup', 'toolbar', 'frame'];
const ITEM = ['toolbar_field', 'button_background_active'];
const TEXT = ['ntp_text', 'popup_text', 'toolbar_text', 'tab_background_text', 'toolbar_field_text'];
const ACCENT = ['tab_line', 'icons_attention', 'toolbar_field_border_focus', 'popup_highlight', 'tab_loading'];
const LIGHT = { ntp_background: '#f0f0f4', ntp_card_background: '#ffffff', toolbar_field: '#e0e0e6', ntp_text: '#15141a' };
const LIGHT_ERROR = '#c50042';
const NAMES = ['bg', 'panel', 'item', 'tint', 'text', 'text-control', 'text-note', 'text-disabled', 'accent', 'accent-tint', 'error', 'error-tint', 'line-weak', 'line-strong', 'hover', 'field', 'backdrop'];
const LOOK_KEY = 'tabaq-look';
const OLD_KEYS = ['tabaq-firefox-look', 'tabaq-theme-mode'];

export const hasThemeApi = () => typeof browser !== 'undefined' && !!browser.theme?.getCurrent;

let pen = null;
function rgba(value) {
    if (Array.isArray(value)) {
        const [r, g, b, a = 1] = value.map(Number);
        return [r, g, b].every(v => Number.isFinite(v) && v >= 0 && v <= 255) ? [r, g, b, Number.isFinite(a) ? a : 1] : null;
    }
    if (typeof value !== 'string' || !value.trim()) return null;
    pen ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    if (!pen) return null;
    pen.fillStyle = '#010203';
    pen.fillStyle = value;
    const first = pen.fillStyle;
    pen.fillStyle = '#040506';
    pen.fillStyle = value;
    if (first !== pen.fillStyle) return null;
    pen.clearRect(0, 0, 1, 1);
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
}

const over = (c, under) => c[3] >= 1 || !under ? [c[0], c[1], c[2], 1] : [0, 1, 2].map(i => c[i] * c[3] + under[i] * (1 - c[3])).concat(1);
const mix = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t).concat(1);
const css = c => `rgb(${c.slice(0, 3).map(Math.round).join(' ')}${c[3] < 1 ? ` / ${c[3]}` : ''})`;
const alpha = (c, a) => [c[0], c[1], c[2], a];

function lum(c) {
    const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function ratio(a, b) {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

function readable(fg, grounds, target = 4.5) {
    if (grounds.every(g => ratio(fg, g) >= target)) return fg;
    const dark = grounds.reduce((s, g) => s + lum(g), 0) / grounds.length > 0.18;
    const end = dark ? [0, 0, 0, 1] : [255, 255, 255, 1];
    for (let t = 0.05; t <= 1; t += 0.05) {
        const c = mix(fg, end, t);
        if (grounds.every(g => ratio(c, g) >= target)) return c;
    }
    return end;
}

function pick(colors, keys, under, ok = () => true) {
    for (const k of keys) {
        const c = rgba(colors[k]);
        if (!c || c[3] <= 0) continue;
        const shown = over(c, under);
        if (ok(shown)) return shown;
    }
    return null;
}

export function isLight(value) {
    const c = rgba(value);
    return !!c && lum(c) > 0.18;
}

const colorful = c => Math.max(...c.slice(0, 3)) - Math.min(...c.slice(0, 3)) >= 40;

export function lookFrom(colors, fallbackAccent, fallbackError) {
    if (!colors) return null;
    const bg = pick(colors, BG);
    if (!bg) return null;
    const light = lum(bg) > 0.18;
    const toward = light ? [0, 0, 0, 1] : [255, 255, 255, 1];
    const sameSide = c => lum(c) > 0.18 === light;
    let panel = pick(colors, PANEL, bg, sameSide) || mix(bg, toward, 0.06);
    if (ratio(panel, bg) < 1.08) panel = mix(bg, toward, 0.06);
    const item = pick(colors, ITEM, panel, sameSide) || mix(panel, toward, 0.08);
    const textRaw = pick(colors, TEXT, panel) || (light ? [20, 20, 24, 1] : [240, 240, 244, 1]);
    const text = readable(textRaw, [bg, panel, item]);
    const note = readable(mix(text, panel, 0.3), [panel, item]);
    const accentRaw = pick(colors, ACCENT, panel, colorful) || rgba(fallbackAccent) || [143, 180, 255, 1];
    const accent = readable(accentRaw, [panel, bg]);
    const error = readable(rgba(fallbackError) || [255, 143, 143, 1], [panel, bg]);
    const vars = {
        bg, panel, item, tint: mix(panel, text, 0.14),
        text, 'text-control': text, 'text-note': note, 'text-disabled': mix(text, panel, 0.5),
        accent, 'accent-tint': mix(panel, accent, 0.3), error, 'error-tint': mix(panel, error, 0.3),
        'line-weak': alpha(text, 0.15), 'line-strong': alpha(text, 0.25), hover: alpha(text, 0.08), field: alpha(text, 0.07),
        backdrop: [0, 0, 0, 0.6]
    };
    return { light, vars: Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, css(v)])) };
}

export function paint(root, look) {
    for (const n of NAMES) {
        if (look) root.style.setProperty('--tabaq-color-' + n, look.vars[n]);
        else root.style.removeProperty('--tabaq-color-' + n);
    }
    root.style.colorScheme = look ? (look.light ? 'light' : 'dark') : '';
}

export const lightQuery = () => matchMedia('(prefers-color-scheme: light)');

function wantsLight(theme) {
    const scheme = theme?.properties?.color_scheme;
    if (scheme === 'light' || scheme === 'dark') return scheme === 'light';
    return lightQuery().matches;
}

export async function readLook(accent) {
    let theme = null;
    try { theme = await browser.theme.getCurrent(); } catch {}
    const probe = document.createElement('div');
    probe.hidden = true;
    probe.dataset.tabaqTheme = `trench ${accent}`;
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const accentColor = style.getPropertyValue('--tabaq-color-accent').trim();
    const look = lookFrom(theme?.colors, accentColor, style.getPropertyValue('--tabaq-color-error').trim())
        || (!theme?.colors && wantsLight(theme) ? lookFrom(LIGHT, accentColor, LIGHT_ERROR) : null);
    probe.remove();
    return look;
}

export function remember(part) {
    try {
        const was = localStorage.getItem(LOOK_KEY);
        const next = JSON.stringify({ ...JSON.parse(was || '{}'), ...part });
        if (next === was) return;
        localStorage.setItem(LOOK_KEY, next);
        for (const k of OLD_KEYS) localStorage.removeItem(k);
    } catch {}
}

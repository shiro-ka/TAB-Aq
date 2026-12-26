const WIDE = 2560;
const TALL = 1440;
const MOST = 4096;

export function toBlob(dataUrl) {
    try {
        const comma = dataUrl.indexOf(',');
        const text = atob(dataUrl.slice(comma + 1));
        const out = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
        return new Blob([out], { type: dataUrl.slice(5, comma).split(';')[0] });
    } catch { return null; }
}

export const isSvg = v => typeof v === 'string' && /^data:image\/svg\+xml[;,]/i.test(v);

function sized(text) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.localName !== 'svg') return null;
    const length = name => { const v = svg.getAttribute(name) || ''; return /%\s*$/.test(v) ? 0 : parseFloat(v) || 0; };
    const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const boxed = box.length === 4 && box[2] > 0 && box[3] > 0;
    const w = length('width') || (boxed ? box[2] : 0);
    const h = length('height') || (boxed ? box[3] : 0);
    if (w && h && !boxed) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const scale = w && h ? Math.min(Math.max(WIDE / w, TALL / h), MOST / w, MOST / h) : 0;
    const width = scale ? Math.max(1, Math.round(w * scale)) : WIDE;
    const height = scale ? Math.max(1, Math.round(h * scale)) : TALL;
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    return { text: new XMLSerializer().serializeToString(doc), width, height };
}

export async function flatten(dataUrl) {
    if (!isSvg(dataUrl)) return dataUrl;
    let url = null;
    try {
        const svg = sized(await (await fetch(dataUrl)).text());
        if (!svg) return null;
        url = URL.createObjectURL(new Blob([svg.text], { type: 'image/svg+xml' }));
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: svg.width, height: svg.height });
        canvas.getContext('2d').drawImage(image, 0, 0, svg.width, svg.height);
        return canvas.toDataURL('image/png');
    } catch {
        return null;
    } finally {
        if (url) URL.revokeObjectURL(url);
    }
}

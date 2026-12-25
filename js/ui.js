export function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
}

export function button(cls, text, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
}

let toastTimer;
export function toast(msg) {
    document.querySelector('.toast')?.remove();
    const t = el('div', 'toast', msg);
    t.setAttribute('role', 'status');
    document.body.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 2800);
}

export function closeMenu() { document.querySelector('.menu')?.remove(); }

export function menu(x, y, entries) {
    closeMenu();
    const m = el('div', 'menu');
    m.setAttribute('role', 'menu');
    for (const e of entries) {
        if (e === '-') { m.append(el('hr')); continue; }
        if (e.head) { m.append(el('div', 'menu-head clip', e.head)); continue; }
        const b = button('menu-item' + (e.error ? ' error' : ''), e.label, () => { closeMenu(); e.run(); });
        b.setAttribute('role', 'menuitem');
        m.append(b);
    }
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    m.querySelector('.menu-item')?.focus();
}

addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) closeMenu(); });
addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.menu')) { closeMenu(); return; }
    const layer = [...document.querySelectorAll('.overlay')].pop();
    if (layer) { dismiss(layer); return; }
    document.querySelector('.drawer')?.classList.remove('open');
});

function dismiss(layer) {
    layer.remove();
    layer.onDismiss?.();
}

export function overlay(content, onDismiss) {
    const layer = el('div', 'overlay');
    layer.onDismiss = onDismiss;
    layer.addEventListener('pointerdown', e => { if (e.target === layer) dismiss(layer); });
    layer.append(content);
    document.body.append(layer);
    return layer;
}

export function closeOverlays() { document.querySelectorAll('.overlay').forEach(dismiss); }

export function confirmBox({ title, message, ok, error }) {
    return new Promise(resolve => {
        const box = el('div', 'dialog');
        box.setAttribute('role', 'dialog');
        box.append(el('h2', null, title));
        if (message) box.append(el('p', null, message));
        const act = el('div', 'actions');
        const layer = overlay(box, () => resolve(false));
        const done = v => { layer.remove(); resolve(v); };
        const no = button('btn', 'やめる', () => done(false));
        act.append(no, button('btn ' + (error ? 'error' : 'primary'), ok, () => done(true)));
        box.append(act);
        no.focus();
    });
}

export function choiceBox({ title, message, choices }) {
    return new Promise(resolve => {
        const box = el('div', 'dialog');
        box.setAttribute('role', 'dialog');
        box.append(el('h2', null, title));
        if (message) box.append(el('p', null, message));
        const act = el('div', 'actions choices');
        const layer = overlay(box, () => resolve(null));
        const done = v => { layer.remove(); resolve(v); };
        const buttons = choices.map(c => button('btn ' + (c.cls || ''), c.label, () => done(c.value)));
        act.append(...buttons);
        box.append(act);
        buttons[buttons.length - 1].focus();
    });
}

export function selectInput(options, value) {
    const select = el('select');
    for (const opt of options) {
        const option = el('option', null, opt.label);
        option.value = opt.value;
        option.selected = String(opt.value) === String(value);
        select.append(option);
    }
    return select;
}

export function checkField(label, checked, onChange) {
    const row = el('label', 'check', label);
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    row.append(input);
    if (onChange) input.addEventListener('change', () => onChange(input.checked));
    row.input = input;
    return row;
}

export function selectField(label, options, value, onChange) {
    const field = el('label', 'field', label);
    const select = selectInput(options, value);
    field.append(select);
    select.addEventListener('change', () => onChange(select.value));
    field.select = select;
    return field;
}

export function formBox({ title, fields, ok }) {
    return new Promise(resolve => {
        const box = el('form', 'dialog');
        box.setAttribute('role', 'dialog');
        box.append(el('h2', null, title));
        const inputs = {};
        for (const f of fields) {
            const label = el('label', 'field', f.label);
            let input;
            if (f.options) {
                input = selectInput(f.options, f.value);
            } else {
                input = el('input');
                input.type = 'text';
                input.value = f.value || '';
                if (f.placeholder) input.placeholder = f.placeholder;
            }
            input.name = f.name;
            label.append(input);
            if (f.note) label.append(el('small', null, f.note));
            inputs[f.name] = input;
            box.append(label);
        }
        const act = el('div', 'actions');
        const layer = overlay(box, () => resolve(null));
        act.append(button('btn', 'やめる', () => { layer.remove(); resolve(null); }));
        const go = el('button', 'btn primary', ok);
        go.type = 'submit';
        act.append(go);
        box.append(act);
        box.addEventListener('submit', e => {
            e.preventDefault();
            const out = {};
            for (const [k, v] of Object.entries(inputs)) out[k] = v.value.trim();
            layer.remove();
            resolve(out);
        });
        (Object.values(inputs).find(i => !i.value) || Object.values(inputs)[0])?.focus();
    });
}

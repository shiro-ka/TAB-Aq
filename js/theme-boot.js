try {
    const look = localStorage.getItem('tabaq-theme-mode') === 'firefox' && JSON.parse(localStorage.getItem('tabaq-firefox-look'));
    if (look) {
        const root = document.documentElement;
        for (const [k, v] of Object.entries(look.vars)) root.style.setProperty('--tabaq-color-' + k, v);
        root.style.colorScheme = look.light ? 'light' : 'dark';
    }
} catch {}

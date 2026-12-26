try {
    const { theme, look, wall } = JSON.parse(localStorage.getItem('tabaq-look') || '{}');
    const root = document.documentElement;
    if (theme) root.dataset.tabaqTheme = theme;
    if (look) {
        for (const [k, v] of Object.entries(look.vars)) root.style.setProperty('--tabaq-color-' + k, v);
        root.style.colorScheme = look.light ? 'light' : 'dark';
    }
    if (wall) root.style.setProperty('--wall', wall);
} catch {}

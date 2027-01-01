/* Theme policy shared by the popup and content script. No persistent page state. */
'use strict';
const Theme = (() => {
    const PORT = 'ts-switcher-theme-v1';
    // Add future CSS families here only when both light/dark palettes exist.
    const families = ['classic', 'oldschool', 'catppuccin', 'colorblind'];
    const schemes = ['light', 'dark'];
    // Use the eight base colors while TS generates the four palettes in #fl-theme.
    const ownRoles = {
        'bg-page': 'page', 'bg-surface': 'paper', 'bg-elevated': 'paper', 'bg-input': 'paper',
        'bg-surface-alt': 'paper', 'bg-strong': 'page', text: 'ink', 'text-strong': 'ink',
        'text-muted': 'muted', border: 'muted', 'border-strong': 'muted',
        link: 'link', 'link-hover': 'link', 'info-text': 'link', 'info-bg': 'paper',
        'success-text': 'good', 'success-border': 'good', 'success-bg': 'paper',
        'danger-text': 'bad', 'warning-text': 'warn', 'warning-border': 'warn', 'warning-bg': 'paper'
    };
    const ownKeys = Object.keys(ownRoles);
    const color = /^#(?:[0-9a-f]{3}){1,2}$/i;
    function ownColors(root) {
        const raw = root.getAttribute('data-own-theme');
        if (!raw || raw.length > 2048) return;
        try {
            const parsed = JSON.parse(raw);
            const result = {};
            for (const mode of schemes) {
                const palette = parsed?.[mode];
                if (Object.values(ownRoles).every(k => typeof palette?.[k] === 'string' && color.test(palette[k]))) {
                    const base = Object.fromEntries(ownKeys.map(k => [k, palette[ownRoles[k]]]));
                    result[mode] = {normal: base, more: {...base, 'text-muted': palette.ink, border: palette.ink}};
                }
            }
            const sheet = root.ownerDocument?.querySelector('style#fl-theme')?.sheet;
            for (const rule of sheet?.cssRules || []) {
                if (!rule.selectorText) continue;
                const mode = rule.selectorText.includes('[data-bs-theme="dark"]') ? 'dark' : 'light';
                const contrast = rule.selectorText.includes('[data-contrast="high"]') ? 'more' : 'normal';
                const colors = result[mode]?.[contrast];
                if (!colors) continue;
                for (const key of ownKeys) {
                    const value = rule.style.getPropertyValue('--' + key).trim();
                    if (color.test(value)) colors[key] = value;
                }
            }
            return result;
        } catch { return; }
    }
    function scheme(value, fallback) { return schemes.includes(value) ? value : fallback; }
    function family(value) {
        return families.includes(value) || families.some(f => value === 'new-' + f) ? value : 'classic';
    }
    function resolve(host, settings, page, system) {
        const ts = Sites.isTsHost(host);
        const rating = Sites.isRatingHost(host);
        const automatic = host === 'rating.chgk.gg' || ts;
        const source = automatic && page ? page : {};
        const mode = scheme(ts ? settings.tsColorScheme : settings.ratingColorScheme,
            scheme(source.scheme, system.dark ? 'dark' : 'light'));
        return {
            group: ts ? 'ts' : rating ? 'rating' : 'other',
            family: ts ? family(settings.tsTheme === 'auto' ? source.family : settings.tsTheme) : 'rating',
            scheme: mode,
            contrast: ts && (settings.tsContrast === 'more' ||
                (settings.tsContrast !== 'normal' && source.contrast === 'more')) ? 'more' : 'normal'
        };
    }
    function readPage(host, root, dark) {
        if (Sites.isTsHost(host)) {
            const facelift = root.classList?.contains('facelift');
            const name = root.getAttribute('data-site-theme');
            const result = {
                family: (facelift ? 'new-' : '') + (families.includes(name) ? name : 'classic'),
                scheme: scheme(root.getAttribute('data-bs-theme'),
                    scheme(root.getAttribute('data-theme-pref'), dark ? 'dark' : 'light')),
                contrast: root.getAttribute('data-contrast') === 'high' ? 'more' : 'normal'
            };
            // Only a known built-in theme clears the saved colors. Ignore missing or malformed data.
            if (facelift && root.getAttribute('data-own-theme')) {
                const own = ownColors(root);
                if (own) result.own = own;
            } else if (families.includes(name)) result.own = null;
            return result;
        }
        return {family: 'rating', scheme: dark ? 'dark' : 'light'};
    }
    return {PORT, families, resolve, readPage, ownKeys};
})();

const extensionPath = /^(\/scripts\/extensions\/(?:third-party\/)?[^/]+)\//;

function extensionFromUrl(raw, win) {
    try {
        const url = new win.URL(raw, win.location.href);
        if (url.origin !== win.location.origin) return null;
        const path = url.pathname.match(extensionPath)?.[1];
        return path ? { id: decodeURIComponent(path.slice('/scripts/extensions/'.length)), path } : null;
    } catch {
        return null;
    }
}

export function trackSelectionShadows(win, opened) {
    const prototype = win.Element.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'attachShadow');
    if (!descriptor?.writable || typeof descriptor.value !== 'function') return () => {};
    const original = descriptor.value;
    // Open shadow hosts can be anonymous, and MutationObserver provides no
    // information about the script that created them. Read only the creator URL.
    function attachShadow(options) {
        const root = original.call(this, options);
        if (root.mode === 'open') {
            try {
                const frames = new Error().stack?.split('\n') || [];
                const caller = frames.findIndex(frame => frame.includes('attachShadow')) + 1;
                const urls = frames.slice(caller).join('\n').match(/https?:\/\/[^\s()]+/g) || [];
                const origin = urls.map(url => extensionFromUrl(url, win)).find(Boolean);
                opened(root, origin);
            } catch (error) {
                console.debug('[鱼板面] 开放控件归属读取失败', error.message);
            }
        }
        return root;
    }
    Object.defineProperty(prototype, 'attachShadow', {...descriptor, value: attachShadow});
    return () => { if (prototype.attachShadow === attachShadow) Object.defineProperty(prototype, 'attachShadow', descriptor); };
}

export function selectionOwners(doc, updated) {
    const names = new Map();
    function fromStyles(node) {
        const win = doc.defaultView;
        const tokens = [node.id && '#'+win.CSS.escape(node.id), ...[...node.classList].map(name => '.'+win.CSS.escape(name))].filter(Boolean);
        if (!tokens.length) return null;
        const owners = new Map();
        function references(rules) {
            for (const rule of rules) {
                if (rule.selectorText && tokens.some(token => rule.selectorText.includes(token)) && node.matches(rule.selectorText)) return true;
                if (rule.cssRules && references(rule.cssRules)) return true;
            }
            return false;
        }
        for (const sheet of doc.styleSheets) {
            if (!sheet.href) continue;
            const origin = extensionFromUrl(sheet.href, win);
            if (!origin || owners.has(origin.id)) continue;
            try { if (references(sheet.cssRules)) owners.set(origin.id, origin); }
            catch { /* The stylesheet is inaccessible or does not match this document. */ }
        }
        return owners.size === 1 ? owners.values().next().value : null;
    }
    function lookup(origin) {
        if (names.has(origin.id)) return;
        names.set(origin.id, '');
        doc.defaultView.fetch(origin.path + '/manifest.json', {credentials: 'same-origin'})
            .then(response => response.ok ? response.json() : null)
            .then(manifest => {
                if (typeof manifest?.display_name !== 'string' || !manifest.display_name.trim()) return;
                names.set(origin.id, manifest.display_name.trim());
                updated();
            }).catch(error => console.debug('[鱼板面] 选文扩展名称读取失败', {extension: origin.id, error: error.message}));
    }
    function describe(node, host, origin) {
        const element = node.closest('[data-selection-provider],[data-extension-id]');
        const outer = host?.closest('[data-selection-provider],[data-extension-id]');
        const attr = name => node.getAttribute(name) || element?.getAttribute(name) || outer?.getAttribute(name);
        const extensionId = attr('data-extension-id') || origin?.id || '';
        const provider = attr('data-selection-provider');
        const explicit = attr('data-selection-provider-name') || attr('data-extension-name');
        if (origin?.id === extensionId) lookup(origin);
        const declared = node.matches('[role="toolbar"],[role="menu"],[role="group"],[data-selection-toolbar]') ? node.getAttribute('aria-label') : '';
        const name = explicit || names.get(extensionId) || declared || provider || extensionId.split('/').at(-1) || '';
        return { extensionId, group: extensionId || provider || '', name };
    }
    return { describe, fromStyles };
}

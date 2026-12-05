const overlayCss = `
 [data-awm-selection-hidden]{display:none!important}
 [data-awm-selection-overlay]{position:fixed!important;inset:auto!important;left:var(--awm-slot-x)!important;top:var(--awm-slot-y)!important;transform:none!important;translate:none!important;margin:0!important;min-width:0!important;max-width:var(--awm-slot-max)!important;z-index:2147483647!important;pointer-events:auto!important;animation:none!important;transition:none!important}
 [data-awm-selection-overlay-control]{width:max-content!important;height:auto!important;min-height:30px!important;padding:3px 6px!important;box-sizing:border-box!important;border:0!important;border-radius:5px!important;background:transparent!important;box-shadow:none!important;color:var(--SmartThemeBodyColor,#333)!important;font-size:12px!important;white-space:nowrap!important;touch-action:manipulation!important}
 @media(pointer:coarse){[data-awm-selection-overlay-control]{min-height:38px!important;min-width:38px!important}}
`;

// Use the actual plugin control. Its DOM ancestors, shadow root, handlers and
// the native pointer/touch event path stay intact.
export function selectionOverlays(doc, toolbar, style) {
    style.textContent += overlayCss;
    const scopes = new Map();
    const spaces = new Map();
    let serial = 0;
    function stylesheet(root) {
        if (root === doc) return style.sheet;
        let local = scopes.get(root);
        if (!local) {
            local = doc.createElement('style');
            local.dataset.awmSelectionOverlayStyle = '';
            local.textContent = overlayCss;
            root.append(local);
            scopes.set(root, local);
        }
        return local.sheet;
    }
    function hide(node, entry) {
        if (!entry.visible) return;
        node.removeAttribute('data-awm-selection-overlay');
        node.removeAttribute('data-awm-selection-overlay-control');
        entry.slot.hidden = true;
        entry.visible = false;
    }
    function reserve(node, standalone, maximum) {
        let entry = spaces.get(node);
        if (!entry) {
            const sheet = stylesheet(node.getRootNode());
            if (!sheet) return;
            const id = String(++serial);
            const index = sheet.insertRule(`[data-awm-selection-overlay="${id}"]{}`, sheet.cssRules.length);
            const rule = sheet.cssRules[index];
            const slot = doc.createElement('span');
            slot.className = 'awm-selection-slot awm-selection-space';
            slot.setAttribute('aria-hidden', 'true');
            toolbar.append(slot);
            entry = {id, slot, sheet, rule, visible: false};
            spaces.set(node, entry);
        }
        if (!entry.visible) {
            entry.rule.style.setProperty('--awm-slot-x', '0px');
            entry.rule.style.setProperty('--awm-slot-y', '0px');
            node.setAttribute('data-awm-selection-overlay', entry.id);
            if (standalone) node.setAttribute('data-awm-selection-overlay-control', '');
            entry.slot.hidden = false;
            entry.visible = true;
        }
        entry.rule.style.setProperty('--awm-slot-max', maximum + 'px');
        const rect = node.getBoundingClientRect();
        entry.slot.style.width = Math.ceil(rect.width) + 'px';
        entry.slot.style.height = Math.ceil(rect.height) + 'px';
    }
    function align() {
        for (const [node, entry] of spaces) {
            if (!entry.visible) continue;
            const slot = entry.slot.getBoundingClientRect();
            const rule = entry.rule.style;
            rule.setProperty('--awm-slot-x', slot.left + 'px');
            rule.setProperty('--awm-slot-y', slot.top + 'px');
            const rect = node.getBoundingClientRect();
            if (Math.abs(rect.left-slot.left)>1) rule.setProperty('--awm-slot-x', (slot.left*2-rect.left) + 'px');
            if (Math.abs(rect.top-slot.top)>1) rule.setProperty('--awm-slot-y', (slot.top*2-rect.top) + 'px');
        }
    }
    function releaseMissing(wanted) {
        for (const [node, entry] of spaces) {
            if (!wanted.has(node)) hide(node, entry);
            if (node.isConnected) continue;
            entry.slot.remove();
            const index = [...entry.sheet.cssRules].indexOf(entry.rule);
            if (index >= 0) entry.sheet.deleteRule(index);
            spaces.delete(node);
        }
        for (const [root, local] of scopes) {
            if (root.host.isConnected) continue;
            local.remove();
            scopes.delete(root);
        }
    }
    return {
        prepare: stylesheet, reserve, align, releaseMissing,
        contains(path) { return path.some(node => spaces.get(node)?.visible); },
        dispose() {
            for (const [node, entry] of spaces) hide(node, entry);
            for (const local of scopes.values()) local.remove();
        },
    };
}

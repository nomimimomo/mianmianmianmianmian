// The BaiBai worldbook list/layout is started as a unit on mobile. The
// fish panel's loaded-book links and verified find/replace have separate owners.
import { applyWorldInfoDrawerOptimization, removeWorldInfoDrawerOptimization } from './drawer.js';
import {
    applyWorldInfoMobileExpandedLayouts, applyWorldInfoMobileHeaderLayouts, applyWorldInfoPopupLayout,
    installWorldInfoMobileLayoutMutationObserver, removeWorldInfoMobileLayoutMutationObserver,
} from './mobileLayout.js';
import { applyWorldInfoListOptimization } from './vueList.js';
import { LOG_PREFIX, settings, isWorldInfoMobileLayoutActive, setWorldInfoMobileLayoutActive } from './state.js';

let viewport = null;
let observedList = null;
let headersObserver = null;
let lastMode = '';

export function startMobileWorldbook() {
    if (viewport) return;
    viewport = globalThis.matchMedia?.('(max-width: 600px)');
    if (!viewport) return;
    if (viewport.addEventListener) viewport.addEventListener('change', refreshMobileWorldbook);
    else viewport.addListener(refreshMobileWorldbook);
    refreshMobileWorldbook();
}

export function refreshMobileWorldbook() {
    if (!viewport) return;
    const popup = document.getElementById('world_popup');
    const list = popup?.querySelector('#world_popup_entries_list');
    const other = globalThis.__baiBaiToolkitExtensionInstalled
        && globalThis.SillyTavern?.getContext?.()?.extensionSettings?.baiBaiToolkit?.worldInfoListOptimizationEnabled !== false;
    const mode = !viewport.matches ? 'desktop'
        : settings.worldInfoMobileLayoutEnabled === false ? 'off'
        : other || popup?.dataset.baiBaiWorldInfoPopupLayout === 'true' ? 'external'
        : !list ? 'missing' : 'baibaoku';
    const active = mode === 'baibaoku';
    if (active !== isWorldInfoMobileLayoutActive()) {
        setWorldInfoMobileLayoutActive(active);
        applyWorldInfoListOptimization();
        if (active) applyWorldInfoDrawerOptimization();
        else removeWorldInfoDrawerOptimization();
    }
    const next = active ? list : null;
    if (next !== observedList) {
        headersObserver?.disconnect();
        headersObserver = null;
        observedList = next;
        removeWorldInfoMobileLayoutMutationObserver();
        if (next) {
            installWorldInfoMobileLayoutMutationObserver();
            refreshRows();
            headersObserver = new MutationObserver(records => {
                if (records.some(record => [...record.addedNodes].some(node => node.matches?.('.world_entry')))) refreshRows();
            });
            headersObserver.observe(next, {childList:true});
        }
    }
    if (mode !== lastMode) {
        lastMode = mode;
        console[mode === 'missing' ? 'warn' : 'info'](LOG_PREFIX, '世界书移动版', {layout:mode});
    }
}

function refreshRows() {
    if (!observedList) return;
    applyWorldInfoPopupLayout();
    applyWorldInfoMobileHeaderLayouts(observedList);
    applyWorldInfoMobileExpandedLayouts(observedList);
}

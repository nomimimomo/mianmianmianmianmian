import { callGenericPopup, POPUP_RESULT, POPUP_TYPE } from '@sillytavern/scripts/popup';
import { getRequestHeaders } from '@sillytavern/script';
import { loadWorldInfo, saveWorldInfo, setWIOriginalDataValue, showWorldEditor, worldInfoCache, world_names } from '@sillytavern/scripts/world-info';
import { WORLD_INFO_SEARCH_REPLACE_PANEL_CLASS } from './constants.js';
import { LOG_PREFIX, settings } from './state.js';
// Independent of the retired list/grouping manager.
const nativeSearchReplaceState={worldInfoSearchReplacePanel:null,worldInfoSearchReplaceHandlers:[],worldInfoSearchReplaceStats:null};
const getWorldInfoVueListOptimizationState=()=>nativeSearchReplaceState;
const savingBooks = new Set();

function installWorldInfoSearchReplacePanel(state = getWorldInfoVueListOptimizationState()) {
    if (settings.worldInfoSearchReplaceEnabled !== true) {
        removeWorldInfoSearchReplacePanel(state);
        return;
    }

    const list = document.getElementById('world_popup_entries_list');
    const editorSelect = document.getElementById('world_editor_select');

    if (!(list instanceof HTMLElement) || !(editorSelect instanceof HTMLSelectElement)) {
        return;
    }

    if (state.worldInfoSearchReplacePanel instanceof HTMLElement
        && state.worldInfoSearchReplacePanel.isConnected
        && state.worldInfoSearchReplacePanel.parentElement === list.parentElement
        && state.worldInfoSearchReplaceEditor === editorSelect) {
        return;
    }

    removeWorldInfoSearchReplacePanel(state);

    const panel = document.createElement('details');
    panel.className = WORLD_INFO_SEARCH_REPLACE_PANEL_CLASS;

    const header = document.createElement('summary');
    header.className = 'standoutHeader awm-compat-wi-search-replace-header';

    const title = document.createElement('span');
    title.className = 'awm-compat-wi-search-replace-title';
    title.textContent = '查找替换';

    const summary = document.createElement('span');
    summary.className = 'awm-compat-wi-search-replace-summary';
    summary.setAttribute('role', 'status');

    header.append(title, summary);

    const body = document.createElement('div');
    body.className = 'awm-compat-wi-search-replace-body';

    const form = document.createElement('div');
    form.className = 'awm-compat-wi-search-replace-form';

    const findInput = document.createElement('input');
    findInput.type = 'text';
    findInput.className = 'text_pole awm-compat-wi-search-replace-find';
    findInput.placeholder = '查找正文内容';
    findInput.setAttribute('aria-label',findInput.placeholder);
    findInput.autocomplete = 'off';

    const replaceInput = document.createElement('input');
    replaceInput.type = 'text';
    replaceInput.className = 'text_pole awm-compat-wi-search-replace-replace';
    replaceInput.placeholder = '替换为';
    replaceInput.setAttribute('aria-label',replaceInput.placeholder);
    replaceInput.autocomplete = 'off';

    const caseLabel = document.createElement('label');
    caseLabel.className = 'checkbox_label awm-compat-wi-search-replace-case';
    const caseInput = document.createElement('input');
    caseInput.type = 'checkbox';
    const caseText = document.createElement('span');
    caseText.textContent = '区分大小写';
    caseLabel.append(caseInput, caseText);

    const commentLabel = document.createElement('label');
    commentLabel.className = 'checkbox_label awm-compat-wi-search-replace-comment';
    const commentInput = document.createElement('input');
    commentInput.type = 'checkbox';
    const commentText = document.createElement('span');
    commentText.textContent = '包含条目名称';
    commentLabel.append(commentInput, commentText);

    const countButton = document.createElement('button');
    countButton.type = 'button';
    countButton.className = 'menu_button awm-compat-wi-search-replace-count';
    countButton.textContent = '统计命中';

    const replaceButton = document.createElement('button');
    replaceButton.type = 'button';
    replaceButton.className = 'menu_button danger_button awm-compat-wi-search-replace-apply';
    replaceButton.textContent = '全部替换';

    form.append(findInput, replaceInput, caseLabel, commentLabel, countButton, replaceButton);
    body.append(form);
    panel.append(header, body);
    list.before(panel);
    if (!document.getElementById('awm-worldinfo-search-replace-style')) {
        const style = document.createElement('style');
        style.id = 'awm-worldinfo-search-replace-style';
        style.textContent = `
            .${WORLD_INFO_SEARCH_REPLACE_PANEL_CLASS}{min-width:0;max-width:100%;box-sizing:border-box;margin-block:5px}
            .awm-compat-wi-search-replace-header{display:list-item;padding:5px;cursor:pointer;white-space:normal}
            .awm-compat-wi-search-replace-summary{margin-inline-start:8px;overflow-wrap:anywhere}
            .awm-compat-wi-search-replace-form{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:5px;min-width:0}
            .awm-compat-wi-search-replace-find,.awm-compat-wi-search-replace-replace{flex:1 1 130px;min-width:0;margin:0}
            .awm-compat-wi-search-replace-form .menu_button{width:auto;max-width:100%;margin:0;white-space:normal}
        `;
        document.head.append(style);
    }

    const controls = { panel, summary, findInput, replaceInput, caseInput, commentInput, countButton, replaceButton, busy:false, selectionRevision:0 };
    const handlers = [];
    const addHandler = (target, eventName, handler) => {
        target.addEventListener(eventName, handler);
        handlers.push({ target, eventName, handler });
    };

    const refreshControls = () => refreshWorldInfoSearchReplacePanelControls(state, controls);

    const selectionChanged = () => {
        controls.selectionRevision++;
        state.worldInfoSearchReplaceStats = null;
        refreshControls();
    };
    const editorEvents = globalThis.jQuery?.(editorSelect);
    if (editorEvents) editorEvents.on('change.awmWorldInfoSearchReplace', selectionChanged);
    else addHandler(editorSelect, 'change', selectionChanged);

    addHandler(findInput, 'input', () => {
        state.worldInfoSearchReplaceStats = null;
        refreshControls();
    });
    addHandler(replaceInput, 'input', () => {
        state.worldInfoSearchReplaceStats = null;
        refreshControls();
    });
    addHandler(caseInput, 'change', () => {
        state.worldInfoSearchReplaceStats = null;
        refreshControls();
    });
    addHandler(commentInput, 'change', () => {
        state.worldInfoSearchReplaceStats = null;
        refreshControls();
    });
    addHandler(countButton, 'click', () => handleWorldInfoSearchReplaceCount(state, controls));
    addHandler(replaceButton, 'click', () => handleWorldInfoSearchReplaceApply(state, controls));

    state.worldInfoSearchReplacePanel = panel;
    state.worldInfoSearchReplaceHandlers = handlers;
    state.worldInfoSearchReplaceEditor = editorSelect;
    state.worldInfoSearchReplaceDetach = () => editorEvents?.off('change.awmWorldInfoSearchReplace', selectionChanged);
    console.debug(`${LOG_PREFIX} 世界书查找替换：入口已显示`);
    refreshControls();
}

function removeWorldInfoSearchReplacePanel(state = getWorldInfoVueListOptimizationState()) {
    for (const entry of state.worldInfoSearchReplaceHandlers || []) {
        entry.target?.removeEventListener?.(entry.eventName, entry.handler);
    }

    if (state.worldInfoSearchReplacePanel) console.debug(`${LOG_PREFIX} 世界书查找替换：入口已隐藏`);
    state.worldInfoSearchReplaceHandlers = [];
    state.worldInfoSearchReplaceDetach?.();
    state.worldInfoSearchReplaceDetach = null;
    state.worldInfoSearchReplaceEditor = null;
    state.worldInfoSearchReplacePanel?.remove?.();
    state.worldInfoSearchReplacePanel = null;
    state.worldInfoSearchReplaceStats = null;
}

function refreshWorldInfoSearchReplacePanelControls(state, controls) {
    const findValue = controls.findInput.value;
    const hasQuery = findValue.length > 0;
    const worldName = getCurrentWorldInfoEditorName();

    controls.countButton.disabled = controls.replaceButton.disabled = controls.busy || !hasQuery || !worldName;

    const stats = state.worldInfoSearchReplaceStats;
    if (hasQuery
        && worldName
        && stats
        && stats.worldName === worldName
        && stats.findValue === findValue
        && stats.caseSensitive === controls.caseInput.checked
        && stats.includeComment === controls.commentInput.checked) {
        controls.summary.textContent = `命中 ${stats.matchedEntries} 条 / ${stats.replacementCount} 处`;
        return;
    }

    controls.summary.textContent = worldName ? '' : '请先选择世界书';
}

async function handleWorldInfoSearchReplaceCount(state, controls) {
    if (controls.busy) return;
    const query = getWorldInfoSearchReplaceQuery(controls);

    if (!query) {
        refreshWorldInfoSearchReplacePanelControls(state, controls);
        showWorldInfoSearchReplaceToast('warning', '请先选择世界书。');
        return;
    }

    setWorldInfoSearchReplaceBusy(controls, true);

    try {
        const stats = await getWorldInfoSearchReplaceStats(query);
        if (!isCurrentSearch(controls, query)) return;
        state.worldInfoSearchReplaceStats = stats;
        refreshWorldInfoSearchReplacePanelControls(state, controls);
        console.debug(`${LOG_PREFIX} 世界书查找替换：统计完成`,{entries:stats.matchedEntries,count:stats.replacementCount});

        if (stats.replacementCount === 0) {
            showWorldInfoSearchReplaceToast('warning', '没有找到匹配的正文内容。');
        }
    } catch (error) {
        console.error(`${LOG_PREFIX} 世界书查找替换：统计失败`, error);
        showWorldInfoSearchReplaceToast('error', `统计失败：${error?.message || String(error)}`);
    } finally {
        setWorldInfoSearchReplaceBusy(controls, false);
        refreshWorldInfoSearchReplacePanelControls(state, controls);
    }
}

async function handleWorldInfoSearchReplaceApply(state, controls) {
    if (controls.busy) return;
    const query = getWorldInfoSearchReplaceQuery(controls);

    if (!query) {
        refreshWorldInfoSearchReplacePanelControls(state, controls);
        showWorldInfoSearchReplaceToast('warning', '请先选择世界书。');
        return;
    }

    setWorldInfoSearchReplaceBusy(controls, true);

    try {
        const stats = await getWorldInfoSearchReplaceStats(query);
        if (!isCurrentSearch(controls, query)) return;
        state.worldInfoSearchReplaceStats = stats;
        refreshWorldInfoSearchReplacePanelControls(state, controls);

        if (stats.replacementCount === 0) {
            showWorldInfoSearchReplaceToast('warning', '没有找到匹配的正文内容。');
            return;
        }

        const confirmed = await confirmWorldInfoSearchReplace(stats);
        if (!confirmed || !isCurrentSearch(controls, query)) return;

        const appliedStats = await applyWorldInfoSearchReplace(query, stats, () => isCurrentSearch(controls, query));
        if (!appliedStats || !isCurrentSearch(controls, query)) return;
        if (appliedStats.replacementCount === 0) {
            showWorldInfoSearchReplaceToast('info', '没有需要保存的改动。');
            return;
        }
        // Recreate the host entry handlers with the verified version of this book.
        // Assigning textarea values alone leaves the old entry object in its handlers.
        try {
            await showWorldEditor(query.worldName);
        } catch (error) {
            console.error(`${LOG_PREFIX} 世界书查找替换：重新打开已保存世界书失败`, error);
            showWorldInfoSearchReplaceToast('warning', '已写入并重新读取世界书，但当前编辑器刷新失败，请重新打开该书。');
            return;
        }
        if (isCurrentSearch(controls, query)) {
            state.worldInfoSearchReplaceStats = appliedStats.remaining;
            refreshWorldInfoSearchReplacePanelControls(state, controls);
            showWorldInfoSearchReplaceToast('success', `已替换 ${appliedStats.matchedEntries} 条 / ${appliedStats.replacementCount} 处。`);
        }
    } catch (error) {
        console.error(`${LOG_PREFIX} 世界书查找替换：替换或保存失败`, error);
        showWorldInfoSearchReplaceToast('error', `替换失败：${error?.message || String(error)}`);
    } finally {
        setWorldInfoSearchReplaceBusy(controls, false);
        refreshWorldInfoSearchReplacePanelControls(state, controls);
    }
}

function getWorldInfoSearchReplaceQuery(controls) {
    const worldName = getCurrentWorldInfoEditorName();
    const findValue = controls.findInput.value;

    if (!worldName || findValue.length === 0) {
        return null;
    }

    return {
        worldName,
        findValue,
        replaceValue: controls.replaceInput.value,
        caseSensitive: controls.caseInput.checked,
        includeComment: controls.commentInput.checked,
        selectionRevision: controls.selectionRevision,
    };
}

function isCurrentSearch(controls, query) {
    return controls.panel.isConnected && settings.worldInfoSearchReplaceEnabled === true
        && controls.selectionRevision === query.selectionRevision
        && getCurrentWorldInfoEditorName() === query.worldName;
}

async function getWorldInfoSearchReplaceStats(query) {
    const data = await loadWorldInfo(query.worldName);

    if (!data?.entries || typeof data.entries !== 'object') {
        throw new Error('无法读取当前世界书数据');
    }

    return countWorldInfoSearchReplaceMatches(data, query);
}

async function applyWorldInfoSearchReplace(query, expected, canWrite = () => true) {
    if (savingBooks.has(query.worldName)) throw new Error('该世界书正在保存，请稍后重试');
    savingBooks.add(query.worldName);
    try {
        return await replaceAndVerify(query, expected, canWrite);
    } finally {
        savingBooks.delete(query.worldName);
    }
}

async function replaceAndVerify(query, expected, canWrite) {
    const source = await loadWorldInfo(query.worldName);

    if (!source?.entries || typeof source.entries !== 'object') {
        throw new Error('无法读取当前世界书数据');
    }
    if (!canWrite()) return null;
    if (expected) {
        const latest = countWorldInfoSearchReplaceMatches(source, query);
        if (latest.matchedEntries !== expected.matchedEntries || latest.replacementCount !== expected.replacementCount) {
            throw new Error('世界书内容已变化，请重新统计后再替换');
        }
    }

    const data = structuredClone(source);
    const regex = createWorldInfoSearchReplaceRegex(query.findValue, query.caseSensitive);
    let matchedEntries = 0;
    let replacementCount = 0;
    const updatedEntries = [];

    for (const [key, entry] of Object.entries(data.entries)) {
        if (!entry) {
            continue;
        }

        let entryCount = 0;
        const updatedEntry = { key };

        if (typeof entry.content === 'string') {
            const { value, count } = replaceWorldInfoSearchReplaceValue(entry.content, regex, query.replaceValue);

            if (count > 0 && value !== entry.content) {
                entryCount += count;
                entry.content = value;
                setWIOriginalDataValue(data, entry.uid, 'content', value);
                updatedEntry.content = value;
            }
        }

        if (query.includeComment && typeof entry.comment === 'string') {
            const { value, count } = replaceWorldInfoSearchReplaceValue(entry.comment, regex, query.replaceValue);

            if (count > 0 && value !== entry.comment) {
                entryCount += count;
                entry.comment = value;
                setWIOriginalDataValue(data, entry.uid, 'comment', value);
                updatedEntry.comment = value;
            }
        }

        if (entryCount > 0) {
            matchedEntries += 1;
            replacementCount += entryCount;
            updatedEntries.push(updatedEntry);
        }
    }

    if (!replacementCount) return {matchedEntries,replacementCount,updatedEntries};

    let stored;
    try {
        await saveWorldInfo(query.worldName, data, true);
        // Native 1.19.1 save does not check its HTTP response and optimistically
        // updates its cache. Verify a fresh server read before showing success.
        const response = await fetch('/api/worldinfo/get', {
            method: 'POST', headers: {...getRequestHeaders(), 'Cache-Control':'no-cache'}, body: JSON.stringify({name:query.worldName}), cache: 'no-store',
        });
        if (!response.ok) throw new Error(`保存后读取失败（HTTP ${response.status}）`);
        stored = await response.json();
        if (!stored?.entries || updatedEntries.some(({key, ...fields}) =>
            Object.entries(fields).some(([field,value]) => stored.entries[key]?.[field] !== value))) {
            throw new Error('保存后读回的内容与替换结果不一致');
        }
    } catch (error) {
        // Drop the optimistic cache on an unverified write, so a reopen reads the server.
        if (stored?.entries) worldInfoCache.set(query.worldName, stored);
        else worldInfoCache.delete(query.worldName);
        throw error;
    }
    worldInfoCache.set(query.worldName, stored);
    console.info(`${LOG_PREFIX} 世界书查找替换：已保存并读回`,{entries:matchedEntries,count:replacementCount});
    return { matchedEntries, replacementCount, updatedEntries, remaining: countWorldInfoSearchReplaceMatches(stored, query) };
}

function replaceWorldInfoSearchReplaceValue(source, regex, replaceValue) {
    let count = 0;
    regex.lastIndex = 0;
    const value = source.replace(regex, () => {
        count += 1;
        return replaceValue;
    });

    return { value, count };
}

function countWorldInfoSearchReplaceMatches(data, query) {
    const regex = createWorldInfoSearchReplaceRegex(query.findValue, query.caseSensitive);
    let matchedEntries = 0;
    let replacementCount = 0;

    for (const entry of Object.values(data.entries)) {
        if (!entry) {
            continue;
        }

        const contentCount = typeof entry.content === 'string'
            ? countWorldInfoSearchReplaceValue(entry.content, regex)
            : 0;
        const commentCount = query.includeComment && typeof entry.comment === 'string'
            ? countWorldInfoSearchReplaceValue(entry.comment, regex)
            : 0;
        const entryCount = contentCount + commentCount;

        if (entryCount === 0) {
            continue;
        }

        matchedEntries += 1;
        replacementCount += entryCount;
    }

    return {
        worldName: query.worldName,
        findValue: query.findValue,
        caseSensitive: query.caseSensitive,
        includeComment: query.includeComment,
        matchedEntries,
        replacementCount,
    };
}

function countWorldInfoSearchReplaceValue(source, regex) {
    regex.lastIndex = 0;
    return source.match(regex)?.length ?? 0;
}

function createWorldInfoSearchReplaceRegex(value, caseSensitive) {
    return new RegExp(escapeWorldInfoSearchReplaceRegExp(value), caseSensitive ? 'g' : 'gi');
}

function escapeWorldInfoSearchReplaceRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function confirmWorldInfoSearchReplace(stats) {
    const scopeText = stats.includeComment ? '正文内容和条目名称' : '正文内容';
    const result = await callGenericPopup(`
        <div class="awm-compat-wi-search-replace-confirm">
            <p>即将替换当前世界书 <strong>${escapeWorldInfoSearchReplaceHtml(stats.worldName)}</strong> 的${scopeText}。</p>
            <p>命中条目：<strong>${stats.matchedEntries}</strong> 条<br>替换次数：<strong>${stats.replacementCount}</strong> 处</p>
            <p>此操作会立即保存，请确认后继续。</p>
        </div>
    `, POPUP_TYPE.CONFIRM, '', {
        okButton: '全部替换',
        cancelButton: '取消',
    });

    return result === POPUP_RESULT.AFFIRMATIVE || result === true;
}

function escapeWorldInfoSearchReplaceHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[character]));
}

function getCurrentWorldInfoEditorName() {
    const select = document.getElementById('world_editor_select');

    if (!(select instanceof HTMLSelectElement) || select.value === '') {
        return null;
    }

    const selectedValue = select.value.trim();
    const selectedIndex = Number.parseInt(selectedValue, 10);
    if (/^\d+$/.test(selectedValue) && Number.isInteger(selectedIndex) && world_names?.[selectedIndex]) {
        return world_names[selectedIndex];
    }

    if (world_names?.includes?.(selectedValue)) {
        return selectedValue;
    }

    const selectedName = select.selectedOptions?.[0]?.textContent?.trim();
    return selectedName && world_names?.includes?.(selectedName) ? selectedName : null;
}

function setWorldInfoSearchReplaceBusy(controls, busy) {
    controls.busy = busy;
    controls.countButton.disabled = controls.replaceButton.disabled = busy || controls.findInput.value.length === 0 || !getCurrentWorldInfoEditorName();
    controls.findInput.disabled = busy;
    controls.replaceInput.disabled = busy;
    controls.caseInput.disabled = busy;
    controls.commentInput.disabled = busy;
    controls.countButton.classList.toggle('disabled', busy);
    controls.replaceButton.classList.toggle('disabled', busy);
}

function showWorldInfoSearchReplaceToast(type, message) {
    const toastr = globalThis.toastr;
    const title = '世界书查找替换';

    if (typeof toastr?.[type] === 'function') {
        toastr[type](message, title);
        return;
    }

    console[type === 'error' ? 'error' : 'info'](`${title}: ${message}`);
}

export {
    applyWorldInfoSearchReplace,
    confirmWorldInfoSearchReplace,
    countWorldInfoSearchReplaceMatches,
    countWorldInfoSearchReplaceValue,
    createWorldInfoSearchReplaceRegex,
    escapeWorldInfoSearchReplaceHtml,
    escapeWorldInfoSearchReplaceRegExp,
    getCurrentWorldInfoEditorName,
    getWorldInfoSearchReplaceQuery,
    getWorldInfoSearchReplaceStats,
    handleWorldInfoSearchReplaceApply,
    handleWorldInfoSearchReplaceCount,
    installWorldInfoSearchReplacePanel,
    refreshWorldInfoSearchReplacePanelControls,
    removeWorldInfoSearchReplacePanel,
    replaceWorldInfoSearchReplaceValue,
    setWorldInfoSearchReplaceBusy,
    showWorldInfoSearchReplaceToast,
};

import { event_types, eventSource, saveSettings } from '@sillytavern/script';
import { t } from '@sillytavern/scripts/i18n';
import { oai_settings, promptManager } from '@sillytavern/scripts/openai';
import { readEntryGrouping, writeEntryGrouping } from './entryGrouping.js';
import { beginOpenAiPresetRenameSaveGate, markOpenAiPresetRenameSaveGateRenamed } from './autoBackup.js';
import { PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH, PRESET_GROUP_EXTENSION_PATH, PRESET_GROUP_PRESET_DELETED_HANDLER_KEY, PRESET_GROUP_PRESET_IMPORT_HANDLER_KEY, PRESET_GROUP_PRESET_RENAMED_HANDLER_KEY } from './constants.js';
import { preparePromptManagerCustomDragList } from './dragCustom.js';
import { flushScheduledPresetVuePromptOrderSave, getOpenAiPresetSaveRequestStates, getPendingOpenAiPresetSaves, getPendingPresetPromptGroupSaves, getPendingPresetPromptServiceSaves, getPresetPromptSaveRevisions, markOpenAiPresetSavePending, markPresetPromptGroupSettingsSavePending } from './pendingChanges.js';
import { LOG_PREFIX, extensionState } from './state.js';
import { getObjectPath, isPresetGroupingEnabled, readCurrentPresetExtensionField, setObjectPath } from './util.js';
import { getPresetVuePromptListManagerState, getPromptManagerListElement, isPresetVuePromptListManagerActive, schedulePresetVuePromptListManagerSync, syncPresetVuePromptListManagerState } from './vueList.js';

function getPresetPromptGroupState() {
    const presetName = getPresetPromptGroupRuntimePresetName();
    const liveToolkitState = getObjectPath(oai_settings?.extensions, PRESET_GROUP_EXTENSION_PATH);
    const liveEntryGrouping = getObjectPath(oai_settings?.extensions, PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH);

    if (
        extensionState.presetPromptGroupRuntimePresetName !== presetName
        || !extensionState.presetPromptGroupRuntimeState
        || typeof extensionState.presetPromptGroupRuntimeState !== 'object'
        // The stitcher can replace extension data in place without changing the preset name.
        || extensionState.presetPromptGroupRuntimeToolkitSource !== liveToolkitState
        || extensionState.presetPromptGroupRuntimeEntrySource !== liveEntryGrouping
        || (extensionState.presetPromptGroupRuntimeNeedsOrder && getPresetGroupingOrderIds().length > 0)
    ) {
        const loaded = loadCurrentPresetPromptGroupStateFromPreset();
        extensionState.presetPromptGroupRuntimePresetName = presetName;
        extensionState.presetPromptGroupRuntimeState = loaded.state;

        extensionState.presetPromptGroupRuntimeExtensionPath = loaded.extensionPath;
        extensionState.presetPromptGroupRuntimeNeedsOrder = loaded.needsOrder;
        extensionState.presetPromptGroupRuntimeToolkitSource = liveToolkitState;
        extensionState.presetPromptGroupRuntimeEntrySource = liveEntryGrouping;
    }

    return extensionState.presetPromptGroupRuntimeState;
}

function getPresetPromptGroupRuntimePresetName() {
    return oai_settings?.preset_settings_openai || 'current';
}

function createEmptyPresetPromptGroupState() {
    return {
        groups: [],
        prompts: {},
    };
}

function loadCurrentPresetPromptGroupStateFromPreset() {
    const validPromptIds = getPresetGroupingOrderIds();
    const toolkitState = readCurrentPresetExtensionField(PRESET_GROUP_EXTENSION_PATH);
    if (Array.isArray(toolkitState?.groups)) {
        const state = structuredClone(toolkitState);
        normalizePresetPromptGroupState(state, validPromptIds.length ? new Set(validPromptIds) : null);
        logPresetPromptGroupLoad(PRESET_GROUP_EXTENSION_PATH, state, {
            ignoredGroups: toolkitState.groups.length - state.groups.length,
            ignoredMembers: Object.keys(toolkitState.prompts ?? {}).length - Object.keys(state.prompts).length,
        });
        return { state, extensionPath: PRESET_GROUP_EXTENSION_PATH, needsOrder: !validPromptIds.length };
    }

    const entryGrouping = readCurrentPresetExtensionField(PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH);
    if (entryGrouping !== null && entryGrouping !== undefined) {
        const extensionPath = PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH;
        if (!validPromptIds.length) {
            return { state: createEmptyPresetPromptGroupState(), extensionPath, needsOrder: true };
        }
        const { state, report } = readEntryGrouping(entryGrouping, validPromptIds);
        normalizePresetPromptGroupState(state, new Set(validPromptIds));
        logPresetPromptGroupLoad(extensionPath, state, report);
        return { state, extensionPath };
    }

    return { state: createEmptyPresetPromptGroupState(), extensionPath: PRESET_GROUP_EXTENSION_PATH };
}

function logPresetPromptGroupLoad(format, state, report) {
    const details = { format, groups: state.groups.length, members: Object.keys(state.prompts).length, ...report };
    if (Object.values(report).some(count => count > 0)) {
        console.warn(`${LOG_PREFIX} 预设分组存在无效或重叠引用`, details);
    } else if (details.groups) {
        console.debug(`${LOG_PREFIX} 已读取预设分组`, details);
    }
}

function getPresetGroupingOrderIds() {
    const order = promptManager?.serviceSettings?.prompt_order ?? oai_settings?.prompt_order;
    const groupOrder = order?.find?.(entry => Number(entry?.character_id) === 100001)
        ?? order?.find?.(entry => Number(entry?.character_id) === 100000)
        ?? order?.at?.(-1);
    return Array.isArray(groupOrder?.order)
        ? groupOrder.order.map(entry => entry?.identifier).filter(Boolean)
        : getCurrentPresetPromptOrderIds();
}

function normalizePresetPromptGroupState(groupState, validPromptIds = null) {
    const seenGroupIds = new Set();
    groupState.groups = groupState.groups
        .filter(group => group && typeof group === 'object' && group.id)
        .map((group, index) => ({
            ...group,
            id: String(group.id),
            name: String(group.name || t`未命名分组`),
            order: Number.isFinite(Number(group.order)) ? Number(group.order) : index,
            collapsed: Boolean(group.collapsed),
            enabled: group.enabled !== false,
        }))
        .sort((a, b) => a.order - b.order)
        .filter(group => {
            if (seenGroupIds.has(group.id)) {
                return false;
            }

            seenGroupIds.add(group.id);
            return true;
        })
        .map((group, index) => ({ ...group, order: index }));

    const validGroupIds = new Set(groupState.groups.map(group => group.id));
    const normalizedPrompts = Object.create(null);

    for (const [promptId, meta] of Object.entries(groupState.prompts ?? {})) {
        const groupId = meta?.groupId ? String(meta.groupId) : null;

        if (!groupId || !validGroupIds.has(groupId)) {
            continue;
        }

        if (validPromptIds instanceof Set && !validPromptIds.has(promptId)) {
            continue;
        }

        normalizedPrompts[promptId] = { ...meta, groupId };
    }

    groupState.prompts = normalizedPrompts;
}

function getCurrentPresetPromptOrderIds() {
    return (promptManager?.getPromptOrderForCharacter?.(promptManager.activeCharacter) ?? [])
        .map(entry => entry?.identifier)
        .filter(Boolean);
}

function savePresetPromptGroupSettings({ force = false } = {}) {
    const payload = getCurrentPresetPromptGroupExtensionPayload();
    const changed = syncCurrentPresetPromptGroupStateToPresetExtensionField({ force, persist: false, payload });

    if (changed) {
        markPresetPromptGroupSettingsSavePending(payload);
    }

    return changed;
}

function getCurrentPresetPromptGroupExtensionPayload({ preserveSource = false } = {}) {
    const presetName = oai_settings?.preset_settings_openai;
    if (!presetName) {
        return null;
    }
    const promptIds = getPresetGroupingOrderIds();
    if (!promptIds.length) {
        return null;
    }

    const state = getSerializableCurrentPresetPromptGroupState(promptIds);
    const extensionPath = extensionState.presetPromptGroupRuntimeExtensionPath;
    const existing = readCurrentPresetExtensionField(extensionPath);
    if (!state.groups.length && existing == null) {
        return null;
    }

    const groupState = extensionPath === PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH
        ? (preserveSource && existing != null ? existing : writeEntryGrouping(state, promptIds))
        : state;
    return {
        presetName,
        extensionPath,
        groupState,
        syncKey: getPresetPromptGroupSyncKey(presetName, extensionPath, groupState),
    };
}

function getPresetPromptGroupSyncKey(presetName, extensionPath, groupState) {
    return `${presetName}:${extensionPath}:${JSON.stringify(groupState)}`;
}

function applyPresetPromptGroupExtensionPayloadToMemory(payload) {
    if (!payload) {
        return;
    }

    const extensionPath = payload.extensionPath ?? PRESET_GROUP_EXTENSION_PATH;
    if (oai_settings?.preset_settings_openai === payload.presetName) {
        oai_settings.extensions = oai_settings.extensions && typeof oai_settings.extensions === 'object'
            ? oai_settings.extensions
            : {};
        setObjectPath(oai_settings.extensions, extensionPath, payload.groupState);
        if (extensionState.presetPromptGroupRuntimePresetName === payload.presetName) {
            if (extensionPath === PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH) {
                extensionState.presetPromptGroupRuntimeEntrySource = payload.groupState;
            } else {
                extensionState.presetPromptGroupRuntimeToolkitSource = payload.groupState;
            }
        }

        if (promptManager?.serviceSettings && typeof promptManager.serviceSettings === 'object') {
            promptManager.serviceSettings.extensions = promptManager.serviceSettings.extensions && typeof promptManager.serviceSettings.extensions === 'object'
                ? promptManager.serviceSettings.extensions
                : {};
            setObjectPath(promptManager.serviceSettings.extensions, extensionPath, payload.groupState);
        }
    }

}

function syncCurrentPresetPromptGroupStateToPresetExtensionField({ force = false, persist = true, payload = null } = {}) {
    payload ||= getCurrentPresetPromptGroupExtensionPayload({ preserveSource: true });

    if (!payload) {
        return false;
    }

    if (!force && persist && extensionState.presetPromptGroupExtensionSyncKey === payload.syncKey) {
        return false;
    }

    applyPresetPromptGroupExtensionPayloadToMemory(payload);

    if (persist) {
        extensionState.presetPromptGroupExtensionSyncKey = payload.syncKey;
    }

    return true;
}

async function flushCurrentPresetPromptGroupSettings({ force = false } = {}) {
    const payload = getCurrentPresetPromptGroupExtensionPayload();

    if (!payload) {
        return false;
    }

    if (!force && extensionState.presetPromptGroupExtensionSyncKey === payload.syncKey) {
        return false;
    }

    applyPresetPromptGroupExtensionPayloadToMemory(payload);
    extensionState.presetPromptGroupExtensionSyncKey = payload.syncKey;
    markOpenAiPresetSavePending(payload.presetName);
    await saveSettings();

    return true;
}

function getSerializableCurrentPresetPromptGroupState(promptIds = getPresetGroupingOrderIds()) {
    const groupState = getPresetPromptGroupState();
    const serializable = {
        ...groupState,
        version: groupState.version ?? 1,
        groups: structuredClone(groupState.groups ?? []),
        prompts: structuredClone(groupState.prompts ?? {}),
    };

    normalizePresetPromptGroupState(serializable, new Set(promptIds));
    return serializable;
}

function applyPresetGroupDeletedCleanup() {
    if (extensionState[PRESET_GROUP_PRESET_DELETED_HANDLER_KEY]) {
        return;
    }

    const handler = (event) => {
        if (event?.apiId !== 'openai' || !event?.name) {
            return;
        }

        resetPresetPromptGroupRuntimeState(event.name);
    };

    extensionState[PRESET_GROUP_PRESET_DELETED_HANDLER_KEY] = handler;
    eventSource.on(event_types.PRESET_DELETED, handler);
}

function applyPresetGroupImportCleanup() {
    if (extensionState[PRESET_GROUP_PRESET_IMPORT_HANDLER_KEY]) {
        return;
    }

    const handler = (event) => {
        const presetName = event?.presetName;

        if (!presetName) {
            return;
        }

        collapseImportedPresetPromptGroups(event?.data);
        resetPresetPromptGroupRuntimeState(presetName);
    };

    extensionState[PRESET_GROUP_PRESET_IMPORT_HANDLER_KEY] = handler;
    eventSource.on(event_types.OAI_PRESET_IMPORT_READY, handler);
}

function applyPresetGroupRenameCleanup() {
    if (
        extensionState[PRESET_GROUP_PRESET_RENAMED_HANDLER_KEY]
        || !event_types.PRESET_RENAMED_BEFORE
        || !event_types.PRESET_RENAMED
    ) {
        return;
    }

    const beforeHandler = event => handlePresetPromptGroupRenamedBefore(event);
    const renamedHandler = event => {
        handlePresetPromptGroupRenamed(event);
    };

    extensionState[PRESET_GROUP_PRESET_RENAMED_HANDLER_KEY] = { beforeHandler, renamedHandler };
    eventSource.on(event_types.PRESET_RENAMED_BEFORE, beforeHandler);
    eventSource.on(event_types.PRESET_RENAMED, renamedHandler);
}

async function handlePresetPromptGroupRenamedBefore(event) {
    if (event?.apiId !== 'openai' || !event.oldName || !event.newName) {
        return;
    }

    const activeSaveRequests = beginOpenAiPresetRenameSaveGate(event.oldName, event.newName);

    try {
        await activeSaveRequests;

        if (!isPresetGroupingEnabled()) {
            return;
        }

        await flushScheduledPresetVuePromptOrderSave();
        if (extensionState.presetPromptGroupRuntimePresetName === event.oldName) {
            syncCurrentPresetPromptGroupStateToPresetExtensionField({ force: true, persist: false });
        }

        // ST 重命名 openai 预设时,会先保存一个空的新预设并触发预设切换;在开启预设切换
        // 优化后该切换被异步推迟,等它执行时会用空预设覆盖 oai_settings.extensions,导致分组丢失。
        // 这里在数据仍完整时(RENAMED_BEFORE)把分组状态深拷贝暂存,等 RENAMED 时再写回。
        extensionState.renamedPresetGroupStash = captureRenamedPresetGroupStash(event.oldName, event.newName);
    } catch (error) {
        console.debug(`${LOG_PREFIX} Failed to prepare preset prompt groups before preset rename`, error);
    }
}

function captureRenamedPresetGroupStash(oldName, newName) {
    if (oai_settings?.preset_settings_openai !== oldName) {
        return null;
    }
    const payload = getCurrentPresetPromptGroupExtensionPayload({ preserveSource: true });
    return payload ? { ...payload, newName, groupState: structuredClone(payload.groupState) } : null;
}

function restoreRenamedPresetGroupStash(newName) {
    const stash = extensionState.renamedPresetGroupStash;
    delete extensionState.renamedPresetGroupStash;
    if (!stash || stash.newName !== newName) {
        return false;
    }

    const payload = {
        ...stash,
        presetName: newName,
        syncKey: getPresetPromptGroupSyncKey(newName, stash.extensionPath, stash.groupState),
    };
    applyPresetPromptGroupExtensionPayloadToMemory(payload);
    extensionState.presetPromptGroupExtensionSyncKey = payload.syncKey;
    resetPresetPromptGroupRuntimeState(newName);
    markOpenAiPresetSavePending(newName);
    return true;
}

function handlePresetPromptGroupRenamed(event) {
    if (event?.apiId !== 'openai' || !event.oldName || !event.newName) {
        return;
    }

    migratePendingPresetPromptSavesAfterRename(event.oldName, event.newName);
    markOpenAiPresetRenameSaveGateRenamed(event.oldName, event.newName);

    if (!isPresetGroupingEnabled()) {
        return;
    }

    if (extensionState.presetPromptGroupRuntimePresetName === event.oldName) {
        extensionState.presetPromptGroupRuntimePresetName = event.newName;
    } else if (extensionState.presetPromptGroupRuntimePresetName === event.newName) {
        resetPresetPromptGroupRuntimeState(event.newName);
    }

    delete extensionState.presetPromptGroupExtensionSyncKey;

    // 把 RENAMED_BEFORE 暂存的分组数据写回新预设(此时内存中的分组已被异步预设切换清空)。
    restoreRenamedPresetGroupStash(event.newName);

    if (isPresetVuePromptListManagerActive()) {
        syncPresetVuePromptListManagerState();
        preparePromptManagerCustomDragList(getPromptManagerListElement(), {
            signature: getPresetVuePromptListManagerState().lastStructureSignature,
        });
    } else {
        schedulePresetVuePromptListManagerSync(0);
    }
}

function migratePendingPresetPromptSavesAfterRename(oldName, newName) {
    const manager = getPresetVuePromptListManagerState();
    migratePendingPresetPromptSaveMapAfterRename(getPendingPresetPromptServiceSaves(manager), oldName, newName);
    migratePendingPresetPromptSaveMapAfterRename(getPendingPresetPromptGroupSaves(manager), oldName, newName);
    migratePendingOpenAiPresetSaveSetAfterRename(getPendingOpenAiPresetSaves(manager), oldName, newName);
    migratePendingPresetPromptSaveRevisionAfterRename(getPresetPromptSaveRevisions(manager), oldName, newName);
    migrateOpenAiPresetSaveRequestStateAfterRename(getOpenAiPresetSaveRequestStates(manager), oldName, newName);
}

function migratePendingPresetPromptSaveMapAfterRename(map, oldName, newName) {
    if (!(map instanceof Map) || !map.has(oldName)) {
        return false;
    }

    const entry = map.get(oldName);
    map.delete(oldName);

    if (!entry || typeof entry !== 'object') {
        return false;
    }

    const migratedEntry = {
        ...entry,
        presetName: newName,
    };

    if (migratedEntry.groupState) {
        migratedEntry.syncKey = getPresetPromptGroupSyncKey(newName, migratedEntry.extensionPath, migratedEntry.groupState);
    }

    map.set(newName, migratedEntry);
    return true;
}

function migratePendingOpenAiPresetSaveSetAfterRename(set, oldName, newName) {
    if (!(set instanceof Set) || !set.has(oldName)) {
        return false;
    }

    set.delete(oldName);
    set.add(newName);
    return true;
}

function migratePendingPresetPromptSaveRevisionAfterRename(map, oldName, newName) {
    if (!(map instanceof Map) || !map.has(oldName)) {
        return false;
    }

    const revision = map.get(oldName);
    map.delete(oldName);
    map.set(newName, Math.max(Number(map.get(newName)) || 0, Number(revision) || 0));
    return true;
}

function migrateOpenAiPresetSaveRequestStateAfterRename(map, oldName, newName) {
    if (!(map instanceof Map) || !map.has(oldName)) {
        return false;
    }

    const sourceState = map.get(oldName);
    const targetState = map.get(newName);
    map.delete(oldName);

    if (!sourceState || typeof sourceState !== 'object') {
        return false;
    }

    sourceState.presetName = newName;

    if (!targetState || targetState === sourceState) {
        map.set(newName, sourceState);
        return true;
    }

    const sourceRevision = Number(sourceState.requestedRevision);
    const targetRevision = Number(targetState.requestedRevision);

    if (
        sourceState.requestedRevision !== null
        && (targetState.requestedRevision === null || sourceRevision >= targetRevision)
    ) {
        targetState.requestedRevision = sourceState.requestedRevision;
        targetState.requestedSnapshot = sourceState.requestedSnapshot;
    }

    targetState.presetName = newName;

    if (!targetState.promise && sourceState.promise) {
        map.set(newName, sourceState);
    } else {
        map.set(newName, targetState);
    }

    return true;
}

function collapseImportedPresetPromptGroups(presetData) {
    const groups = getObjectPath(presetData?.extensions, PRESET_GROUP_EXTENSION_PATH)?.groups;

    if (!Array.isArray(groups)) {
        return false;
    }

    for (const group of groups) {
        if (group && typeof group === 'object') {
            group.collapsed = true;
        }
    }

    return true;
}

function resetPresetPromptGroupRuntimeState(presetName = null) {
    if (presetName && extensionState.presetPromptGroupRuntimePresetName !== presetName) {
        return;
    }

    delete extensionState.presetPromptGroupRuntimePresetName;
    delete extensionState.presetPromptGroupRuntimeState;
    delete extensionState.presetPromptGroupRuntimeExtensionPath;
    delete extensionState.presetPromptGroupRuntimeNeedsOrder;
    delete extensionState.presetPromptGroupRuntimeToolkitSource;
    delete extensionState.presetPromptGroupRuntimeEntrySource;
}

export {
    applyPresetGroupDeletedCleanup,
    applyPresetGroupImportCleanup,
    applyPresetGroupRenameCleanup,
    applyPresetPromptGroupExtensionPayloadToMemory,
    captureRenamedPresetGroupStash,
    collapseImportedPresetPromptGroups,
    createEmptyPresetPromptGroupState,
    flushCurrentPresetPromptGroupSettings,
    getCurrentPresetPromptGroupExtensionPayload,
    getCurrentPresetPromptOrderIds,
    getPresetPromptGroupRuntimePresetName,
    getPresetPromptGroupState,
    getSerializableCurrentPresetPromptGroupState,
    handlePresetPromptGroupRenamed,
    handlePresetPromptGroupRenamedBefore,
    loadCurrentPresetPromptGroupStateFromPreset,
    migrateOpenAiPresetSaveRequestStateAfterRename,
    migratePendingOpenAiPresetSaveSetAfterRename,
    migratePendingPresetPromptSaveMapAfterRename,
    migratePendingPresetPromptSaveRevisionAfterRename,
    migratePendingPresetPromptSavesAfterRename,
    normalizePresetPromptGroupState,
    resetPresetPromptGroupRuntimeState,
    restoreRenamedPresetGroupStash,
    savePresetPromptGroupSettings,
    syncCurrentPresetPromptGroupStateToPresetExtensionField,
};

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const sourceDirectory = path.join(__dirname, '../upstream/preset');

async function loadModule(file, context, mocks) {
    const code = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
    const root = new vm.SourceTextModule(code, { context });
    await root.link(source => {
        if (source === './entryGrouping.js') {
            return new vm.SourceTextModule(fs.readFileSync(path.join(sourceDirectory, source), 'utf8'), { context });
        }
        const imports = [...code.matchAll(/^import\s*\{([^}]+)\}\s*from\s*'([^']+)'/gm)]
            .filter(match => match[2] === source)
            .flatMap(match => match[1].split(',').map(name => name.trim()));
        return new vm.SyntheticModule(imports, function () {
            for (const id of imports) this.setExport(id, mocks[source]?.[id] ?? (() => {}));
        }, { context });
    });
    await root.evaluate();
    return root.namespace;
}

async function loadGrouping() {
    const settings = { preset_settings_openai: 'fixture', extensions: {}, prompt_order: [] };
    const promptManager = {
        serviceSettings: settings,
        getPromptOrderForCharacter: () => (settings.prompt_order.find(entry => Number(entry.character_id) === 100001)
            ?? settings.prompt_order.find(entry => Number(entry.character_id) === 100000)
            ?? settings.prompt_order.at(-1))?.order ?? [],
    };
    const logs = [];
    const queuedSaves = [];
    const getObjectPath = (value, keys) => keys.split('.').reduce((parent, key) => parent?.[key], value) ?? null;
    const setObjectPath = (value, keys, data) => {
        const pieces = keys.split('.');
        const last = pieces.pop();
        for (const piece of pieces) value = value[piece] ??= {};
        value[last] = data;
    };
    const mocks = {
        '@sillytavern/scripts/openai': { oai_settings: settings, promptManager },
        '@sillytavern/scripts/i18n': { t: ([translated]) => translated },
        './constants.js': {
            PRESET_GROUP_EXTENSION_PATH: 'baibaiToolkit.presetPromptGroups',
            PRESET_COMPAT_ENTRY_GROUPING_EXTENSION_PATH: 'entryGrouping',
        },
        './pendingChanges.js': { markPresetPromptGroupSettingsSavePending: payload => queuedSaves.push(payload) },
        './state.js': { extensionState: {}, LOG_PREFIX: '[preset grouping]' },
        './util.js': {
            getObjectPath,
            setObjectPath,
            readCurrentPresetExtensionField: keys => getObjectPath(settings.extensions, keys),
        },
    };
    const context = vm.createContext({
        structuredClone,
        console: {
            debug: (message, details) => logs.push({ type: 'debug', message, details }),
            warn: (message, details) => logs.push({ type: 'warning', message, details }),
        },
    });
    const api = await loadModule('groupState.js', context, mocks);
    const { buildPresetVuePromptListItems } = await loadModule('vueRender.js', context, {
        ...mocks,
        './groupState.js': api,
        './favorites.js': { getCurrentPresetPromptFavoritesState: () => ({ promptIds: [] }) },
        './switchFast.js': { getPromptTokenWarning: () => ({}) },
    });
    return { api, settings, logs, queuedSaves, buildPresetVuePromptListItems };
}

function order(ids) {
    return { character_id: 100001, order: ids.map((identifier, index) => ({ identifier, enabled: index % 2 === 0 })) };
}

function groupAssignments(state, ids) {
    return ids.map(id => state.prompts[id]?.groupId ?? null);
}

function visibleRows(items) {
    const rows = [];
    for (const item of items) {
        if (item.type === 'group') rows.push(...item.children.map(child => [child.id, item.group.id, child.enabled]));
        if (item.type === 'prompt') rows.push([item.id, null, item.enabled]);
    }
    return rows;
}

test('mixed records preserve membership, overlapping precedence, disabled groups and the source format', async () => {
    const { api, settings, logs, queuedSaves, buildPresetVuePromptListItems } = await loadGrouping();
    const ids = ['free', 'start', 'middle', 'end', 'tail', 'loose'];
    const records = [
        { id: 'range', name: '范围', startIdentifier: 'end', endIdentifier: 'start', enabled: false },
        { id: 'members', name: '成员', memberIdentifiers: ['middle', 'tail', 'missing'] },
        { id: 'invalid', startIdentifier: 'unknown', endIdentifier: 'end' },
    ];
    settings.extensions = { entryGrouping: records, unrelated: { retained: true } };
    assert.deepEqual(Object.keys(api.getPresetPromptGroupState().prompts), []);
    settings.prompt_order = [order(ids)];
    const state = api.getPresetPromptGroupState();
    assert.deepEqual(groupAssignments(state, ids), [null, 'range', 'members', 'range', 'members', null]);
    assert.equal(state.groups[0].enabled, false);
    assert.equal(logs[0].type, 'warning');
    assert.equal(logs[0].details.overlaps, 1);
    assert.equal(logs[0].details.missingMembers, 1);
    assert.equal(logs[0].details.invalidRanges, 1);
    assert.equal(queuedSaves.length, 0);
    settings.prompts = ids.map(identifier => ({ identifier }));
    const items = buildPresetVuePromptListItems();
    assert.deepEqual(visibleRows(items), ids.map((id, index) => [id, groupAssignments(state, ids)[index], index % 2 === 0]));
    const rangeSegments = Array.from(items).filter(item => item.type === 'group' && item.group.id === 'range');
    assert.equal(rangeSegments.length, 2);
    assert.notEqual(rangeSegments[0].groupId, rangeSegments[1].groupId);
    assert.equal(rangeSegments[1].enabled, false);
    api.syncCurrentPresetPromptGroupStateToPresetExtensionField({ persist: false });
    assert.equal(settings.extensions.entryGrouping, records);
    state.groups[1].name = '成员已编辑';
    delete state.prompts.tail;
    state.prompts.loose = { groupId: 'members' };
    api.savePresetPromptGroupSettings();
    assert.equal(queuedSaves[0].extensionPath, 'entryGrouping');
    assert.equal(settings.extensions.baibaiToolkit, undefined);
    assert.deepEqual(settings.extensions.unrelated, { retained: true });
    api.resetPresetPromptGroupRuntimeState();
    const reloaded = api.getPresetPromptGroupState();
    assert.deepEqual(groupAssignments(reloaded, ids), [null, 'range', 'members', 'range', null, 'members']);
    assert.equal(reloaded.groups[1].name, '成员已编辑');
    assert.deepEqual(settings.prompt_order, [order(ids)]);

    // A save from the stitcher can update this preset without selecting another one.
    settings.extensions.entryGrouping = [{ id: 'latest', name: '已缝合', memberIdentifiers: ['loose'] }];
    assert.deepEqual(groupAssignments(api.getPresetPromptGroupState(), ids), [null, null, null, null, null, 'latest']);
});

test('canonical grouping takes precedence over old mirrors and keeps empty group metadata', async () => {
    const { api, settings } = await loadGrouping();
    settings.prompt_order = [order(['a', 'b'])];
    const mirror = [{ id: 'old', memberIdentifiers: ['a', 'b'] }];
    settings.extensions = {
        entryGrouping: mirror,
        baibaiToolkit: {
            presetPromptGroups: {
                version: 1,
                groups: [{ id: 'first', anchor: 'a', name: '空组' }, { id: 'active', name: '已有组' }],
                prompts: { b: { groupId: 'active' } },
            },
        },
    };
    const state = api.getPresetPromptGroupState();
    assert.deepEqual(groupAssignments(state, ['a', 'b']), [null, 'active']);
    assert.equal(state.groups[0].anchor, 'a');
    api.savePresetPromptGroupSettings();
    assert.equal(settings.extensions.entryGrouping, mirror);
    assert.equal(settings.extensions.baibaiToolkit.presetPromptGroups.groups[0].anchor, 'a');
});

const backup = process.env.ST_GROUPING_REFERENCE_BACKUP;
test('local real presets match the reference editor on group membership and enable state', { skip: !backup }, async (t) => {
    const ref = process.env.ST_GROUPING_REFERENCE_SOURCE ?? path.join(backup, 'extensions/Burnt-chicken-wings/src/core/model.js');
    const source = fs.readFileSync(ref, 'utf8');
    const start = source.indexOf('var GLOBAL_ORDER_ID');
    const nextModule = source.indexOf('// src/core/regex.js', start);
    assert.ok(start >= 0);
    const versionedSource = source.slice(start, nextModule < 0 ? undefined : nextModule);
    const Draft = vm.runInNewContext(`${versionedSource}\nDraft`);
    const folder = path.join(backup, 'OpenAI Settings');
    const { api, settings, buildPresetVuePromptListItems } = await loadGrouping();
    let presets = 0;
    let members = 0;
    let stitchedPresets = 0;
    let splitPresets = 0;
    const groupFields = group => [String(group.id), group.name || '分组', group.enabled !== false];
    const check = preset => {
        const draft = new Draft('reference', preset);
        settings.extensions = structuredClone(preset.extensions);
        settings.prompt_order = structuredClone(preset.prompt_order);
        settings.prompts = preset.prompts;
        api.resetPresetPromptGroupRuntimeState();
        const state = api.getPresetPromptGroupState();
        const ids = draft.order.map(row => row.identifier);
        const referenceAssignments = ids.map(id => draft.groupOf(id));
        assert.ok(JSON.stringify(groupAssignments(state, ids)) === JSON.stringify(referenceAssignments), 'group assignments match');
        const actualGroups = new Map(state.groups.map(groupFields).map(g => [g[0], g.slice(1)]));
        for (const group of draft.groups.groups) {
            const [id, name, enabled] = groupFields(group);
            if (referenceAssignments.includes(id)) {
                const fields = actualGroups.get(id);
                assert.ok(fields?.[0] === name && fields?.[1] === enabled, 'group metadata matches');
            }
        }
        const items = buildPresetVuePromptListItems();
        const referenceRows = draft.order.map(row => [row.identifier, draft.groupOf(row.identifier), row.enabled !== false]);
        assert.ok(JSON.stringify(visibleRows(items)) === JSON.stringify(referenceRows), 'displayed order and row enable flags match');
        const actualBlocks = Array.from(items).filter(item => item.type === 'group')
            .map(item => [item.group.id, item.name, item.enabled, item.children.length]);
        const referenceBlocks = draft.blocks().filter(block => block.groupId)
            .map(block => [block.groupId, draft.group(block.groupId).name, draft.group(block.groupId).enabled !== false, block.ids.length]);
        assert.ok(JSON.stringify(actualBlocks) === JSON.stringify(referenceBlocks), 'group segment order and member counts match');
        members += referenceAssignments.filter(Boolean).length;
        if (draft.blocks().some(block => block.parts > 1)) splitPresets++;
        return draft;
    };
    for (const file of fs.readdirSync(folder)) {
        if (!file.endsWith('.json')) continue;
        let preset;
        try { preset = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8').replace(/^\uFEFF/, '')); }
        catch { continue; }
        if (!preset.extensions?.entryGrouping?.length && !preset.extensions?.baibaiToolkit?.presetPromptGroups?.groups?.length) continue;
        presets++;
        const draft = check(preset);
        const groupId = draft.order.map(row => draft.groupOf(row.identifier)).find(Boolean);
        if (!groupId) continue;
        const anchor = draft.order.find(row => draft.groupOf(row.identifier) === groupId);
        draft.insertPrompts([{ prompt: { identifier: '__group_fixture_stitched__', name: 'fixture' }, enabled: false }], { after: anchor.identifier }, groupId);
        const stitched = draft.toPreset();
        check(stitched);
        assert.equal(api.getPresetPromptGroupState().prompts.__group_fixture_stitched__.groupId, groupId);
        stitchedPresets++;
    }
    assert.ok(presets > 0);
    assert.equal(stitchedPresets, presets);
    t.diagnostic(JSON.stringify({ presets, stitchedPresets, members, splitPresets }));
});

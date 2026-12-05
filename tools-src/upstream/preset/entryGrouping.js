// The Burnt-chicken-wings 2.6.8 Draft reads both record formats in one pass.
// A later record owns a prompt if the original groups overlap.
function readEntryGrouping(value, promptIds) {
    const records = Array.isArray(value)
        ? value
        : ['groups', 'entries', 'entryGroups', 'items']
            .map(key => value?.[key])
            .find(Array.isArray);
    const report = { missingMembers: 0, invalidRanges: 0, overlaps: 0, invalidRecords: 0 };
    const state = { groups: [], prompts: Object.create(null) };
    if (!records) {
        report.invalidRecords++;
        return { state, report };
    }

    const positions = new Map();
    for (const [index, id] of promptIds.entries()) {
        if (!positions.has(id)) positions.set(id, index);
    }
    const ids = new Set(records.map(record => record?.id).filter(Boolean).map(String));
    for (const [index, record] of records.entries()) {
        if (!record || typeof record !== 'object') {
            report.invalidRecords++;
            continue;
        }

        let members;
        if (Array.isArray(record.memberIdentifiers)) {
            members = record.memberIdentifiers.filter(id => positions.has(id));
            report.missingMembers += record.memberIdentifiers.length - members.length;
        } else {
            const start = positions.get(record.startIdentifier);
            const end = positions.get(record.endIdentifier);
            if (start === undefined || end === undefined) {
                report.invalidRanges++;
                continue;
            }
            // Older wrapped formats used explicit exclusive ranges. The reference
            // editor's direct array format always includes the boundary prompts.
            const offset = !Array.isArray(value) && record.mode === 'exclusive' ? 1 : 0;
            members = promptIds.slice(Math.min(start, end) + offset, Math.max(start, end) + 1 - offset);
        }
        if (!members.length) continue;

        let id = record.id ? String(record.id) : `entry-group-${index + 1}`;
        if (!record.id) {
            while (ids.has(id)) id += '-';
            ids.add(id);
        }
        state.groups.push({
            id,
            name: record.name || '分组',
            order: index,
            collapsed: record.collapsed !== false,
            enabled: record.enabled !== false,
        });
        for (const member of new Set(members)) {
            if (Object.hasOwn(state.prompts, member) && state.prompts[member].groupId !== id) report.overlaps++;
            state.prompts[member] = { groupId: id };
        }
    }
    return { state, report };
}

function writeEntryGrouping(state, promptIds) {
    const membersByGroup = new Map();
    for (const id of new Set(promptIds)) {
        const groupId = state.prompts[id]?.groupId;
        if (!groupId) continue;
        if (!membersByGroup.has(groupId)) membersByGroup.set(groupId, []);
        membersByGroup.get(groupId).push(id);
    }

    return state.groups.flatMap(({ id, name, enabled, collapsed }) => {
        const memberIdentifiers = membersByGroup.get(id);
        if (!memberIdentifiers?.length) return [];
        // Explicit IDs keep an unrelated insert or reorder from widening a range.
        return [{ id, name, enabled, collapsed, mode: 'inclusive', memberIdentifiers }];
    });
}

export { readEntryGrouping, writeEntryGrouping };

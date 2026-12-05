export function hasBranchText(item) {
    return typeof item.text === 'string' && item.text.trim().length > 0;
}

export function groupBranchDisplay(versions, history) {
    const items = [
        ...versions.map(version => ({...version, archived: false})),
        ...history.map(version => ({...version, archived: true})),
    ];
    const groups = [];
    const positions = new Map();
    for (const item of items) {
        if (!hasBranchText(item)) continue;
        // Exact copies share a card. Different full texts stay independently
        // accessible even when only punctuation or formatting changed.
        const existing = positions.get(item.text);
        if (!existing) {
            const group = {item, related: []};
            positions.set(item.text, group);
            groups.push(group);
            continue;
        }
        if (item.current && !existing.item.current) {
            existing.related.push(existing.item);
            existing.item = item;
        } else {
            existing.related.push(item);
        }
    }
    return groups;
}

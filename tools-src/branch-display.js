function normalizeForDisplay(text) {
    return text.normalize('NFC').replace(/[\uFF01-\uFF5E]/g, char =>
        String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
        .replace(/<\/?(?:b|strong|em|i|u)>/gi, '')
        .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
        .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, '')
        .replace(/\s+/g, ' ')
        .replace(/(?<!\d)[,.，。；;、]+(?!\d)\s*/g, ' ')
        .replace(/(?<=[\p{Script=Han}]) +(?=[\p{Script=Han}])/gu, '')
        .replace(/[,.，。；;、]+\s*$/, '')
        .trim();
}

function normalizeSmallWording(text) {
    // Limit automatic merging to small, neutral variants. A one-character change
    // can reverse an action or change a name, time, quotation or number.
    return text
        .replace(/(轻轻|缓缓|慢慢|默默|悄悄|静静|低声|轻声)地(?=\p{Script=Han})/gu, '$1')
        .replace(/稍稍|稍微|略微/g, '稍微');
}

export function groupBranchDisplay(versions, history) {
    const items = [
        ...versions.map(version => ({...version, archived: false})),
        ...history.map(version => ({...version, archived: true})),
    ];
    const groups = [];
    const positions = new Map();
    for (const item of items) {
        const text = normalizeForDisplay(item.text);
        const key = text ? normalizeSmallWording(text) : item.text;
        const existing = positions.get(key);
        if (!existing) {
            const group = {item, related: []};
            positions.set(key, group);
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

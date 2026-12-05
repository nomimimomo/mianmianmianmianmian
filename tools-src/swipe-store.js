import { getStringHash } from '/scripts/utils.js';

// The stock SillyTavern file attachment API writes into the authenticated user's
// storage. A dedicated file keeps history separate from native chat backups.
export const fingerprint = text => [0, 1].map(seed => getStringHash(text, seed).toString(36)).join('-');
const filename = owner => 'awm-swipe-' + fingerprint(owner.key) + '.json';
const path = owner => '/user/files/' + filename(owner);
const empty = owner => ({ version: 2, owner: owner.key, items: [], removed: [], indexed: {} });
const validRecord = record => typeof record?.id === 'string' && typeof record.messageId === 'string' && typeof record.text === 'string';
const copy = value => JSON.parse(JSON.stringify(value));
const log = '[鱼板面] 分支记录';

export async function readStore(owner) {
    const response = await fetch(path(owner), { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) throw Error('无法读取分支数据（' + response.status + '）');
    const data = await response.json();
    if (data?.version !== 2 || data.owner !== owner.key || !Array.isArray(data.items) ||
        !data.items.every(validRecord) || !Array.isArray(data.removed) ||
        !data.removed.every(key => typeof key === 'string') ||
        !data.indexed || typeof data.indexed !== 'object' || Array.isArray(data.indexed)) {
        throw Error('分支数据格式或聊天身份不匹配，已停止写入');
    }
    return data;
}

export function newStore(owner, legacy) {
    const data = empty(owner);
    if (Array.isArray(legacy?.items)) {
        data.items = legacy.items.filter(validRecord).map(item => ({ ...copy(item), sources: [] }));
    }
    return data;
}

export async function writeStore(owner, data, headers) {
    const body = JSON.stringify(data);
    const bytes = new TextEncoder().encode(body);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const response = await fetch('/api/files/upload', {
        method: 'POST', credentials: 'same-origin', headers: headers(),
        body: JSON.stringify({ name: filename(owner), data: btoa(binary) }),
    });
    if (!response.ok) throw Error('酒馆未能保存分支数据（' + response.status + '）');
    const receipt = await response.json();
    if (String(receipt?.path).replace(/^\//, '') !== path(owner).slice(1)) throw Error('酒馆分支数据保存位置不符');
    const saved = await readStore(owner);
    if (JSON.stringify(saved) !== body) throw Error('分支数据保存后回读不一致');
    console.debug(log, '保存并回读', { records: data.items.length, excluded: data.removed.length });
}

export function recordKey(id, text) { return id + ':' + fingerprint(text); }

export function hasReplyText(text) {
    return typeof text === 'string' && !!text
        .replace(/<\/?(?:content|p|div|span)\s*>|<br\s*\/?>|&nbsp;/gi, '')
        .replace(/[\s\u200B\uFEFF]/gu, '');
}

export function branchNumbers(records) {
    const byText = new Map();
    const used = new Set();
    function numberFor(text, preferred) {
        if (byText.has(text)) return byText.get(text);
        let number = preferred;
        if (!Number.isSafeInteger(number) || number < 1 || used.has(number)) {
            number = 1;
            for (const previous of used) number = Math.max(previous + 1, number);
        }
        byText.set(text, number);
        used.add(number);
        return number;
    }
    for (const item of records) if (hasReplyText(item.text)) numberFor(item.text, item.number ?? (item.sourceVersion + 1));
    return numberFor;
}

export function appendRecord(data, record) {
    if (!hasReplyText(record.text)) return false;
    if (data.removed.includes(recordKey(record.messageId, record.text))) return false;
    if (data.items.some(item => item.messageId === record.messageId && item.text === record.text)) return false;
    const numberFor = branchNumbers(data.items.filter(item => item.messageId === record.messageId));
    data.items.push({...record, number:numberFor(record.text, record.number ?? (record.sourceVersion + 1))});
    return true;
}

import { parseBackupChat } from './backup-restore.js';
import { appendRecord, hasReplyText, recordKey } from './swipe-store.js';

const prefix = '[鱼板面] 分支备份';
const eligible = message => message && !message.is_user && !message.is_system && typeof message.mes === 'string';
const values = message => [...new Set([message.mes, ...(Array.isArray(message.swipes) ? message.swipes : [])].filter(text => typeof text === 'string'))];
const actor = message => message?.original_avatar || message?.name || '';
const hasDate = value => typeof value === 'string' && value.length > 0;
const dates = message => new Set([message.send_date, message.gen_started,
    ...(Array.isArray(message.swipe_info) ? message.swipe_info.flatMap(info => [info?.send_date, info?.gen_started]) : [])].filter(hasDate));

async function post(url, headers, body) {
    const response = await fetch(url, {
        method: 'POST', credentials: 'same-origin', headers: headers(), cache: 'no-store',
        ...(body ? {body: JSON.stringify(body)} : {}),
    });
    if (!response.ok) throw Error('酒馆备份接口读取失败（' + response.status + '）');
    return response;
}

function knownBackup(filename, owner) {
    const actorName = String(owner.group ? owner.file : owner.character.avatar.replace('.png', ''));
    const stem = actorName.replace(/[<>:"/\\|?*\x00-\x1F\x80-\x9F]/g, '').replace(/[. ]+$/, '').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const prefix = 'chat_' + stem + '_';
    if (!filename.startsWith(prefix)) return false;
    return /^(?:[0-9a-f]{8}_)?\d{8}-\d{6}(?:-\d+)?\.jsonl$/i.test(filename.slice(prefix.length));
}

function backupDate(name) {
    const match = name.match(/_(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.jsonl$/i);
    return match ? new Date(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +match[6]).getTime() : Date.now();
}

// Old backups lack our floor ID. A same actor with a unique timestamp or
// exact overlap can still prove a match, including when a floor moved.
function findFloor(message, backup, live) {
    const byId = backup.filter(row => eligible(row) && row._awmSwipeId === message._awmSwipeId);
    if (byId.length) return byId.length === 1 ? byId[0] : null;
    const ownDates = dates(message), ownTexts = new Set(values(message));
    const strong = row => eligible(row) && actor(row) === actor(message) &&
        [...dates(row)].some(date => ownDates.has(date));
    const sameContent = row => eligible(row) && actor(row) === actor(message) &&
        values(row).some(text => text && ownTexts.has(text));
    for (const matches of [strong, sameContent]) {
        const possible = backup.filter(row => !row?._awmSwipeId && matches(row));
        const otherLiveMatches = row => matches(row) && row !== message;
        if (possible.length === 1 && !live.some(otherLiveMatches)) return possible[0];
    }
    return null;
}

function versionRows(message) {
    const texts = Array.isArray(message.swipes) && message.swipes.length ? [...message.swipes] : [message.mes];
    const current = Number.isInteger(message.swipe_id) && message.swipe_id >= 0 && message.swipe_id < texts.length ? message.swipe_id : 0;
    if (hasReplyText(message.mes)) texts[current] = message.mes;
    return texts.map((text, index) => ({
        text, index, info: index === current ? {
            ...(message.swipe_info?.[index] || {}), extra: message.extra ?? message.swipe_info?.[index]?.extra,
            send_date: message.send_date, gen_started: message.gen_started, gen_finished: message.gen_finished,
        } : message.swipe_info?.[index] || {},
    })).filter(row => hasReplyText(row.text));
}

// Inventory is read outside the panel open path. Only previously unseen files
// (or an explicit scan) need content reads. No failed read can prove absence.
export async function reconcileSwipeBackups({ owner, state, live, headers, selectedId = null, recoverAll = false, validate, uuid }) {
    const catalog = await (await post('/api/backups/chat/get', headers)).json();
    if (!Array.isArray(catalog) || catalog.some(row => typeof row?.file_name !== 'string')) throw Error('酒馆备份列表格式不正确，未清理分支');
    validate();
    const result = { matched: 0, added: 0, pruned: 0, failed: 0 };
    const known = new Map(catalog.filter(row => /^chat_[^/\\]+\.jsonl$/i.test(row.file_name) && !row.file_name.includes('..'))
        .map(row => [row.file_name, row]));
    const eligibleRows = live.filter(row => eligible(row) && row._awmSwipeId);
    const active = new Set(eligibleRows.flatMap(row => values(row).map(text => recordKey(row._awmSwipeId, text))));
    const linked = new Set(state.items.flatMap(record => record.sources || []));
    const byRecord = new Map(state.items.map(record => [recordKey(record.messageId, record.text), record]));
    const links = new Map();
    for (const [name, row] of known) {
        if (!knownBackup(name, owner) && !linked.has(name)) continue;
        const stamp = JSON.stringify([row.file_size, row.date, row.mtime, row.timestamp]);
        try {
            const indexed = state.indexed[name];
            if (!selectedId && indexed?.stamp === stamp && Array.isArray(indexed.versions) && (!recoverAll || indexed.recoveredAll)) {
                for (const key of indexed.versions) {
                    if (!links.has(key)) links.set(key, []);
                    links.get(key).push(name);
                }
                continue;
            }
            const response = await post('/api/backups/chat/download', headers, { name });
            const { header, messages } = parseBackupChat(await response.text());
            validate();
            const backupIntegrity = header?.chat_metadata?.integrity;
            const sameChat = Boolean(owner.integrity && backupIntegrity === owner.integrity);
            const differentChat = Boolean(owner.integrity && backupIntegrity && !sameChat);
            if (differentChat) {
                state.indexed[name] = { stamp, versions: [], recoveredAll:recoverAll };
                continue;
            }
            const versionKeys = new Set();
            let matchedFloor = false;
            for (const message of eligibleRows) {
                const exact = sameChat ? null : messages.filter(row => eligible(row) && row._awmSwipeId === message._awmSwipeId);
                const found = sameChat ? findFloor(message, messages, live) : exact.length === 1 ? exact[0] : null;
                if (!found) continue;
                matchedFloor = true;
                for (const version of versionRows(found)) {
                    const key = recordKey(message._awmSwipeId, version.text);
                    if (versionKeys.has(key)) continue;
                    versionKeys.add(key);
                    if (!links.has(key)) links.set(key, []);
                    links.get(key).push(name);
                    if ((!recoverAll && selectedId !== message._awmSwipeId) || active.has(key) || byRecord.has(key)) continue;
                    const record = {
                        id: uuid(), messageId: message._awmSwipeId, text: version.text,
                        deletedAt: backupDate(name), sourceFloor: live.indexOf(message), sourceVersion: version.index,
                        info: version.info, sources: [name],
                    };
                    if (appendRecord(state, record)) {
                        byRecord.set(key, record);
                        result.added++;
                    }
                }
            }
            if (sameChat || matchedFloor) result.matched++;
            state.indexed[name] = { stamp, versions: [...versionKeys], recoveredAll: recoverAll || (indexed?.stamp === stamp && indexed.recoveredAll) || false };
        } catch (error) {
            validate();
            result.failed++;
            console.warn(prefix, '备份读取失败', error.message);
        }
    }
    for (const name of Object.keys(state.indexed)) if (!known.has(name)) delete state.indexed[name];
    state.items = state.items.filter(record => {
        const key = recordKey(record.messageId, record.text);
        const prior = record.sources || [];
        const retained = [...new Set([...prior.filter(name => known.has(name)), ...(links.get(key) || [])])].sort();
        if (prior.length && !retained.length && !result.failed && !active.has(key)) {
            result.pruned++;
            return false;
        }
        // Keep evidence that a backup link existed if the last source was
        // removed while another source could not be read, and retry later.
        if (retained.length || !prior.length) record.sources = retained;
        return true;
    });
    console.debug(prefix, '检索与清理完成', result);
    return result;
}

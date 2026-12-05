import * as native from '/script.js';

const context = () => globalThis.SillyTavern?.getContext?.() || {};
export const currentMessages = () => context().chat ?? native.chat ?? [];

export function getBranchChat() {
    const ctx = context();
    const group = ctx.groupId || '';
    const id = ctx.characterId ?? native.this_chid;
    const character = ctx.characters?.[id] ?? native.characters?.[id];
    const file = String(ctx.getCurrentChatId?.() ?? native.getCurrentChatId?.() ?? character?.chat ?? '');
    if (!file || (!group && !character?.avatar)) throw Error('请先打开一个已保存的聊天');
    const integrity = (ctx.chatMetadata ?? native.chat_metadata)?.integrity || '';
    return {group, character, file, integrity, key: JSON.stringify([String(group), group ? '' : character.avatar, file, integrity])};
}

function requireChat(chat) {
    if (getBranchChat().key !== chat.key) throw Error('聊天已切换，请重新打开弹窗');
}

export function getCharacterGreetings(owner) {
    requireChat(owner);
    if (owner.group || !owner.character) return [];
    const character = getBranchChat().character;
    const alternatives = character.data?.alternate_greetings ?? character.alternate_greetings;
    return [character.data?.first_mes ?? character.first_mes, ...(Array.isArray(alternatives) ? alternatives : [])]
        .map((text, index) => ({index, text}))
        .filter(item => typeof item.text === 'string' && item.text.trim());
}

export async function copyReply(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
    } catch {
        // A local tavern may use HTTP. Its visible dialog still supports the
        // browser's selection-based clipboard operation.
    }
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0.01';
    const focused = document.activeElement;
    (document.querySelector('#awm-swipe-manager[open]') || document.body).append(field);
    try {
        field.focus({preventScroll:true});
        field.select();
        field.setSelectionRange(0, field.value.length);
        if (!document.execCommand?.('copy')) throw Error('浏览器未允许复制，请在预览中手动复制原文');
    } finally {
        field.remove();
        focused?.focus({preventScroll:true});
    }
}

export async function appendReply(owner, text, insertionId, readBack, sender) {
    requireChat(owner);
    const ctx = context();
    if (native.isGenerating?.() || ctx.isGenerating?.() || native.is_send_press) {
        throw Error('请等待生成结束后再插入');
    }
    const source = ctx.eventSource ?? native.eventSource;
    const events = ctx.eventTypes ?? native.event_types ?? {};
    const add = native.addOneMessage ?? ctx.addOneMessage;
    const save = native.saveChatConditional ?? ctx.saveChat;
    const chat = currentMessages();
    if (typeof add !== 'function' || typeof save !== 'function' || !Array.isArray(chat)) {
        throw Error('酒馆的消息与保存接口尚未就绪');
    }
    const isInsertion = message => message.extra?.awmReplyInsertion === insertionId;
    let message = chat.find(isInsertion);
    if (!message) {
        message = {
            name: sender || owner.character?.name || ctx.name2 || '助手',
            is_user: false, is_system: false, send_date: new Date().toISOString(),
            mes: text, extra: {awmReplyInsertion: insertionId},
        };
        chat.push(message);
        try {
            add(message);
        } catch (error) {
            const index = chat.indexOf(message);
            if (index >= 0) chat.splice(index, 1);
            throw error;
        }
        const index = chat.indexOf(message);
        if (events.MESSAGE_RECEIVED) await source?.emit?.(events.MESSAGE_RECEIVED, index, 'extension');
        requireChat(owner);
        if (events.CHARACTER_MESSAGE_RENDERED) await source?.emit?.(events.CHARACTER_MESSAGE_RENDERED, index, 'extension');
    }
    requireChat(owner);
    await save();
    requireChat(owner);
    const saved = await readBack(owner);
    requireChat(owner);
    if (!saved.messages.some(message => isInsertion(message) && message.mes === text)) {
        throw Error('插入尚未通过存档回读，重试会核对同一条消息');
    }
}

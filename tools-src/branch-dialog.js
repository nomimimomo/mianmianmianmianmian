import {callGenericPopup, POPUP_TYPE} from '/scripts/popup.js';
import {assertSwipeTarget, captureSwipeTarget, deleteHistoricalSwipe, deleteSwipeVersion, listSwipeVersions, readSwipeOwnerChat, restoreSwipeVersion} from './swipe-history.js';
import {appendReply, copyReply, currentMessages, getBranchChat, getCharacterGreetings} from './branch-message.js';
import {groupBranchDisplay, hasBranchText} from './branch-display.js';

let active = null;
const log = (operation, result, details) => console[result === 'failed' ? 'warn' : 'debug'](
    '[鱼板面] 分支与开场白', {operation, result, ...details},
);
export const isReplyDialogOpen = () => !!active;
export const isReplyDialogBusy = () => active?.busy === true;

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function button(text, action) {
    const element = node('button', '', text);
    element.type = 'button';
    element.onclick = action;
    return element;
}

export function closeReplyDialog(restoreFocus = false) {
    const dialog = active;
    if (!dialog) return;
    active = null;
    dialog.element.close();
    dialog.element.remove();
    if (restoreFocus && dialog.opener?.isConnected) dialog.opener.focus({preventScroll:true});
}

function titleFor(item) {
    return item.archived ? '已删除或已覆盖' : item.current ? '当前版本' : '现存分支';
}

function branchTitle(item) {
    const position = item.archived ? item.sourceVersion : item.index;
    const number = Number.isSafeInteger(item.number) && item.number > 0
        ? item.number : Number.isSafeInteger(position) && position >= 0 ? position + 1 : null;
    return number === null ? '分支' : '分支 #'+number;
}

function makeCard(dialog, {item, related = []}, title, tab) {
    const branch = tab === 'branch';
    const card = node('section', 'awm-swipe-card');
    const titleRow = node('div', 'awm-swipe-card-head');
    titleRow.append(node('strong', '', title));
    if (branch) titleRow.append(node('span', 'awm-swipe-label', titleFor(item)));
    if (related.length) titleRow.append(node('span', 'awm-swipe-label', '相同正文 '+(related.length+1)+' 条'));
    const details = node('details', 'awm-swipe-preview');
    const summary = node('summary', '', '预览');
    const content = node('pre', '', item.text);
    details.append(summary, content);
    details.addEventListener('toggle', () => {
        if (details.open) log('preview', 'ok', {tab, length:item.text.length});
    });
    const actions = node('div', 'awm-swipe-actions');
    if (branch) {
        actions.append(button('复制', () => run(dialog, 'copy', async () => {
            await copyReply(item.text);
            return '已复制完整原文';
        })));
    }
    const key = JSON.stringify([tab, item.archived ? item.id : item.index, item.text]);
    actions.append(button('插入当前聊天', () => run(dialog, 'insert', async () => {
        if (branch) assertSwipeTarget(dialog.target);
        let nonce = dialog.insertions.get(key);
        if (!nonce) {
            nonce = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
            dialog.insertions.set(key, nonce);
        }
        await appendReply(dialog.owner, item.text, nonce, readSwipeOwnerChat, branch ? dialog.target.message.name : undefined);
        dialog.insertions.delete(key);
        return '已将完整原文插入当前聊天';
    })));
    if (branch) {
        if (item.archived) {
            actions.append(button('恢复为本楼分支', () => run(dialog, 'restore', async () => {
                await restoreSwipeVersion(dialog.target, item.id);
                return '已恢复为本楼的独立分支';
            }, {refresh:true})));
        }
        const remove=button('删除', () => run(dialog, 'delete', async () => {
            const content=node('p','',item.archived
                ? '删除这条插件历史？酒馆原始备份会保留。'
                : '删除这条现存分支及其插件记录？酒馆原始备份会保留。');
            const yes=await callGenericPopup(content, POPUP_TYPE.CONFIRM, null, {okButton:'删除',cancelButton:'取消'});
            if (!yes || dialog !== active) return;
            if (item.archived) await deleteHistoricalSwipe(dialog.target, item.id);
            else await deleteSwipeVersion(dialog.target, item.index, item.text);
            log('delete-source', 'ok', {source:item.archived?'history':'native-and-history'});
            return '已删除指定分支';
        }, {refresh:true}));
        remove.disabled = !item.archived && dialog.versionCount < 2;
        actions.append(remove);
    }
    const excerpt = item.text.replace(/\s+/g,' ').trim();
    card.append(titleRow, node('p','awm-swipe-excerpt',excerpt.length>150?excerpt.slice(0,150)+'…':excerpt), details, actions);
    return card;
}

async function run(dialog, action, task, {refresh = false} = {}) {
    if (dialog !== active || dialog.busy) return;
    dialog.busy = true;
    dialog.status.textContent = '';
    dialog.element.setAttribute('aria-busy', 'true');
    const controls = [...dialog.element.querySelectorAll('button,input')];
    const states = controls.map(control => control.disabled);
    controls.forEach(control => control.disabled = true);
    try {
        const status = await task();
        if (status) {
            log(action, 'ok', {tab:dialog.tab});
            if (dialog === active) dialog.status.textContent = status;
        }
    } catch (error) {
        log(action, 'failed', {tab:dialog.tab, reason:error.message});
        if (dialog === active) dialog.status.textContent = error.message || '操作未完成';
    } finally {
        dialog.busy = false;
        dialog.element.removeAttribute('aria-busy');
        controls.forEach((control,index) => control.disabled = states[index]);
        if (refresh && dialog === active) await refreshReplyDialog();
    }
}

function draw(dialog) {
    const tab = dialog.tab;
    const entries = dialog.entries;
    const query = dialog.queries[tab].trim().toLocaleLowerCase();
    const matches = (text, title) => !query || `${text}\n${title}`.toLocaleLowerCase().includes(query);
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
        const title = tab === 'branch' ? branchTitle(entry.item) : '开场白 #'+(entry.item.index+1);
        if (!matches(entry.item.text,title)) {
            const related = entry.related?.find(item => matches(item.text,branchTitle(item)));
            if (!related) continue;
            fragment.append(makeCard(dialog, {...entry, item:related, related:[entry.item,...entry.related.filter(item=>item!==related)]}, branchTitle(related),tab));
        } else {
            fragment.append(makeCard(dialog,entry,title,tab));
        }
    }
    if (!fragment.childElementCount) fragment.append(node('p','awm-swipe-empty',query ? '没有匹配结果'
        : tab==='branch' ? (dialog.target?'本楼暂无分支':'请选择一条角色回复') : '这张角色卡没有开场白'));
    dialog.list.replaceChildren(fragment);
}

export async function refreshReplyDialog() {
    const dialog = active;
    if (!dialog || dialog.busy) return;
    const {tab} = dialog;
    const ticket = ++dialog.ticket;
    try {
        if (tab === 'greetings') {
            const entries = getCharacterGreetings(dialog.owner);
            dialog.entries = entries.map(item => ({item}));
            log('read', 'ok', {tab, count:entries.length});
        } else if (dialog.target) {
            const data = await listSwipeVersions(dialog.target);
            if (dialog !== active || ticket !== dialog.ticket) return;
            dialog.title.textContent = '第 '+data.messageId+' 楼';
            dialog.versionCount = data.versions.filter(hasBranchText).length;
            dialog.entries = groupBranchDisplay(data.versions, data.history);
            const historyCount = data.history.filter(hasBranchText).length;
            log('read', 'ok', {tab, floor:data.messageId, existing:dialog.versionCount, history:historyCount});
            log('deduplicate', 'ok', {shown:dialog.entries.length, merged:dialog.versionCount+historyCount-dialog.entries.length});
        } else {
            dialog.entries = [];
        }
        if (dialog === active && ticket === dialog.ticket) draw(dialog);
    } catch (error) {
        if (dialog !== active || ticket !== dialog.ticket) return;
        dialog.entries = [];
        dialog.list.replaceChildren(node('p', 'awm-swipe-empty', error.message));
        log('read', 'failed', {tab, reason:error.message});
    }
}

function pickTab(dialog, tab) {
    dialog.tab = tab;
    const isBranch = tab === 'branch';
    dialog.branchButton.setAttribute('aria-selected', String(isBranch));
    dialog.greetingButton.setAttribute('aria-selected', String(!isBranch));
    dialog.branchButton.tabIndex = isBranch ? 0 : -1;
    dialog.greetingButton.tabIndex = isBranch ? -1 : 0;
    dialog.content.setAttribute('aria-labelledby', isBranch ? 'awm-branches-tab' : 'awm-greetings-tab');
    dialog.search.placeholder = isBranch ? '搜索分支' : '搜索开场白';
    dialog.search.setAttribute('aria-label', dialog.search.placeholder);
    dialog.search.value = dialog.queries[tab];
    dialog.list.replaceChildren();
    dialog.status.textContent = '';
    return refreshReplyDialog();
}

export function openReplyDialog(messageId) {
    const owner = getBranchChat();
    const index = messageId ?? currentMessages().findLastIndex(message => !message.is_user && !message.is_system);
    const target = index >= 0 ? captureSwipeTarget(index) : null;
    const opener = document.activeElement;
    closeReplyDialog();
    const element = node('dialog');
    element.id = 'awm-swipe-manager';
    element.setAttribute('aria-label', '分支与开场白');
    const shell = node('div', 'awm-swipe-dialog');
    const title = node('h3', '', target ? '第 '+index+' 楼' : '当前聊天');
    const header = node('header');
    const close = button('×', () => closeReplyDialog(true));
    close.setAttribute('aria-label', '关闭');
    header.append(title,close);
    const tabs = node('div','awm-swipe-tabs');
    tabs.setAttribute('role','tablist');
    const content = node('div','awm-swipe-content');
    content.id = 'awm-swipe-content';
    content.setAttribute('role','tabpanel');
    const tools = node('div','awm-swipe-tools');
    const search = node('input');
    search.type='search';
    const list = node('div','awm-swipe-list');
    const status = node('p','awm-swipe-status');
    status.setAttribute('role','status');
    const dialog={owner,target,element,title,content,search,list,status,opener,
        queries:{branch:'',greetings:''},entries:[],insertions:new Map(),versionCount:0,ticket:0,busy:false};
    dialog.branchButton = button('分支',()=>pickTab(dialog,'branch'));
    dialog.greetingButton = button('开场白',()=>pickTab(dialog,'greetings'));
    for (const [tab,id] of [[dialog.branchButton,'awm-branches-tab'],[dialog.greetingButton,'awm-greetings-tab']]) {
        tab.id=id;
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',content.id);
    }
    tabs.append(dialog.branchButton, dialog.greetingButton);
    tabs.addEventListener('keydown',event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||dialog.busy)return;
        event.preventDefault();
        const goBranch = event.key==='Home' || (event.key!=='End' && dialog.tab==='greetings');
        (goBranch?dialog.branchButton:dialog.greetingButton).focus();
        void pickTab(dialog,goBranch?'branch':'greetings');
    });
    search.oninput = () => {dialog.queries[dialog.tab]=search.value;draw(dialog);};
    tools.append(search);
    content.append(tools,status,list);
    shell.append(header,tabs,content);
    element.append(shell);
    element.addEventListener('cancel',event=>{event.preventDefault();if(!dialog.busy)closeReplyDialog(true);});
    document.body.append(element);
    active=dialog;
    element.showModal();
    log('open','ok',{floor:target?index:null});
    return pickTab(dialog,'branch');
}

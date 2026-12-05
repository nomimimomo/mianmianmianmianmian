const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require(process.env.AWM_PLAYWRIGHT || 'playwright');

const repo = process.env.AWM_REPO || path.resolve(__dirname, '../..');
const model = `
    export const captureSwipeTarget = id => ({message:messages[id], id, owner:{file:chatId}});
    export const listSwipeVersions = async target => {
        if (target.owner.file !== chatId || messages[target.id] !== target.message) throw Error('聊天已切换');
        const m = target.message;
        return {messageId:target.id, versions:m.swipes.map((text,index)=>({text,index,number:m.branchNumbers?.[index],current:index===m.swipe_id})),
            history: structuredClone(archives[target.id]).filter(a=>!m.swipes.includes(a.text))};
    };
    export const assertSwipeTarget = target => ({message:target.message, id:target.id});
    export const deleteSwipeVersion = async (target,index,text) => {
        if(target.message.swipes[index]!==text)throw Error('所选分支已变化');
        target.message.swipes.splice(index,1);
        target.message.branchNumbers?.splice(index,1);
        archives[target.id]=archives[target.id].filter(a=>a.text!==text);
    };
    export const deleteHistoricalSwipe = async (target,id) => {
        archives[target.id]=archives[target.id].filter(a=>a.id!==id);
    };
    export const restoreSwipeVersion = async (target,id) => {
        const record=archives[target.id].find(a=>a.id===id);
        if(!record)throw Error('找不到该分支');
        target.message.swipes.push(record.text);
        target.message.branchNumbers.push(record.number);
    };
    export const importSwipeBackups = async () => {backupReads++;return {added:0,failed:0};};
    export const readSwipeOwnerChat = async () => {
        if(noReadBack)throw Error('模拟回读失败');
        return {messages:disk};
    };
    export const pruneSwipeHistory = async () => { inventoryReads++; };
    export const observeSwipeVersions = () => false, resetSwipeObservation=()=>{},beginSwipeRegeneration=()=>{},endSwipeRegeneration=()=>{};
    export const captureNativeSwipeDeletion = () => false, snapshotNativeSwipeVersions = () => ({});
    export const persistCapturedSwipeHistory = async()=>{};
`;
const script = `
    export const chat=messages, event_types=types, eventSource=events, getCurrentChatId=()=>chatId;
    export const addOneMessage=()=>renders++;
    export const saveChatConditional=async()=>{disk=structuredClone(messages);};
`;

(async () => {
    const browser = await chromium.launch({executablePath:process.env.AWM_CHROME||undefined, headless:true});
    try {
        const page = await browser.newPage({viewport:{width:1170,height:820},hasTouch:true});
        const errors = [];
        page.on('pageerror',error=>errors.push(error.message));
        await page.route('http://swipe.test/**',route=>{
            const file = new URL(route.request().url()).pathname;
            let body, contentType='text/javascript';
            if (file==='/script.js') body=script;
            else if (file==='/tools-src/swipe-history.js') body=model;
            else if (file==='/scripts/popup.js') body='export const POPUP_TYPE={CONFIRM:1};export const callGenericPopup=async()=>confirmed;';
            else if (file.startsWith('/tools-src/')) body=fs.readFileSync(repo+file,'utf8');
            else {
                contentType='text/html; charset=utf-8';
                body='<style>.swipes-counter{display:none}body{font:16px sans-serif}</style><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><button class="swipe_right">原生箭头</button><span class="swipes-counter">1/3</span></div></div><div class="mes" mesid="1"><div class="mes_block"></div></div></div>';
            }
            return route.fulfill({body,contentType});
        });
        await page.goto('http://swipe.test/');
        await page.evaluate(async()=>{
            window.original='她缓缓地说：“明晚见”。\n'+('她随后向南走。'.repeat(60));
            window.messages=[
                {name:'角色',mes:original,swipe_id:1,swipes:['   ',original,original.replace('缓缓地','缓缓'),original.replace('明晚','明早'),original],
                    branchNumbers:[undefined,2,3,4,7]},
                {name:'角色',mes:'第二楼的内容',swipe_id:1,swipes:['','第二楼的内容']},
            ];
            window.archives=[[
                {id:'old',sourceVersion:5,number:9,text:'第一楼已删除的完整版本。\n'+('很久以前的故事。'.repeat(50))},
                {id:'empty',sourceVersion:0,number:1,text:'\n'},
            ],[]];
            window.renders=0;window.inventoryReads=0;window.backupReads=0;window.noReadBack=false;window.confirmed=true;window.chatId='a';window.disk=[];
            window.types={CHAT_CHANGED:'changed',MESSAGE_RECEIVED:'received',CHARACTER_MESSAGE_RENDERED:'rendered'};
            const listeners=new Map();
            window.events={on:(k,fn)=>{if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(fn);},removeListener:(k,fn)=>listeners.get(k)?.delete(fn),emit:async(k,...args)=>{for(const fn of listeners.get(k)||[])await fn(...args);}};
            window.ctx={chat:messages,characterId:0,characters:[{avatar:'char.png',chat:'a',name:'角色',first_mes:'卡内开场白'}],getCurrentChatId:()=>chatId,eventSource:events,eventTypes:types};
            window.SillyTavern={getContext:()=>ctx};window.logs=[];window.toastr={error:message=>logs.push(message)};
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.clipboardText=text}});
            window.arrows=0;document.querySelector('.swipe_right').onclick=()=>arrows++;
            window.api=await import('/tools-src/swipe-manager.js');api.applySwipeManager(true);
        });
        await page.locator('.swipe_right').click();
        assert.equal(await page.evaluate(()=>arrows),1,'native arrow behavior remains');
        await page.waitForFunction(()=>backupReads===1);
        const floor0=page.locator('.mes[mesid="0"] .awm-swipe-history-entry');
        await floor0.click();
        const search=page.getByRole('searchbox',{name:'搜索分支'});
        const cards=page.locator('.awm-swipe-card');
        await cards.first().waitFor();
        assert.equal(await cards.count(),4,'different full texts stay accessible and blank slots are hidden');
        assert.deepEqual(await cards.locator('strong').allTextContents(),['分支 #2','分支 #3','分支 #4','分支 #9']);
        assert.match(await cards.first().textContent(),/相同正文 2 条/);
        assert.equal(await page.getByRole('button',{name:'查找备份'}).count(),0);
        await search.fill('分支 #7');
        assert.deepEqual(await cards.locator('strong').allTextContents(),['分支 #7'],'an exact duplicate is still reachable by its number');
        await search.fill('完整版本');
        assert.equal(await cards.count(),1);
        await cards.first().locator('summary').click();
        const text=await page.evaluate(()=>archives[0][0].text);
        assert.equal(await cards.first().locator('pre').textContent(),text);
        await cards.first().getByRole('button',{name:'复制',exact:true}).click();
        assert.equal(await page.evaluate(()=>clipboardText),text);
        await page.evaluate(()=>noReadBack=true);
        await cards.first().getByRole('button',{name:'插入当前聊天',exact:true}).click();
        await page.getByRole('status').getByText('模拟回读失败').waitFor();
        await page.evaluate(()=>noReadBack=false);
        await cards.first().getByRole('button',{name:'插入当前聊天',exact:true}).click();
        await page.getByRole('status').getByText('已将完整原文插入当前聊天').waitFor();
        assert.equal(await page.evaluate(()=>renders),1,'retry readback must not append another message');
        assert.equal(await page.evaluate(()=>disk[2].mes),text);
        assert.equal(await page.evaluate(()=>disk[0].mes===original),true);
        await cards.first().getByRole('button',{name:'恢复为本楼分支',exact:true}).click();
        await page.getByRole('status').getByText('已恢复为本楼的独立分支').waitFor();
        await cards.first().getByText('现存分支',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>messages[0].mes===original),true);
        assert.deepEqual(await cards.locator('strong').allTextContents(),['分支 #9']);
        assert.match(await cards.first().textContent(),/现存分支/);
        await cards.first().getByRole('button',{name:'删除',exact:true}).click();
        await page.getByRole('status').getByText('已删除指定分支').waitFor();
        await page.getByText('没有匹配结果').waitFor();
        await search.fill('');
        await cards.first().waitFor();
        await page.getByRole('tab',{name:'开场白'}).click();
        assert.equal(await page.getByRole('button',{name:'查找备份'}).count(),0);
        await page.setViewportSize({width:390,height:800});
        assert.equal(await page.locator('#awm-swipe-manager').evaluate(el=>el.getBoundingClientRect().width <= innerWidth),true);
        await page.getByRole('button',{name:'关闭',exact:true}).click();
        await page.locator('.mes[mesid="1"] .awm-swipe-history-entry').click();
        await page.getByText('第二楼的内容',{exact:true}).first().waitFor();
        assert.deepEqual(await cards.locator('strong').allTextContents(),['分支 #2'],'number fallback uses the original slot rather than visual position');
        assert.equal(await cards.first().getByRole('button',{name:'删除',exact:true}).isDisabled(),true,'a blank slot does not count as a real reply');
        await page.getByRole('button',{name:'关闭',exact:true}).click();
        await page.evaluate(()=>{
            messages[1].swipes.shift();
            messages[1].branchNumbers=[2];
            messages[1].swipe_id=0;
        });
        await page.locator('.mes[mesid="1"] .awm-swipe-history-entry').click();
        await cards.first().waitFor();
        assert.deepEqual(await cards.locator('strong').allTextContents(),['分支 #2'],'persisted number survives a shift to native index zero');
        assert.equal(await page.getByText(/明晚见/).count(),0,'the other floor never shares branches');
        assert.equal(await page.evaluate(()=>backupReads),1,'reopening branch lists does not check backups');
        await page.evaluate(()=>events.emit('changed'));
        assert.equal(await page.evaluate(()=>backupReads),1,'duplicate chat events do not check backups');
        await page.evaluate(()=>{chatId='b';return events.emit('changed');});
        await page.waitForFunction(()=>backupReads===2);
        assert.equal(await page.locator('#awm-swipe-manager').count(),0);
        await page.evaluate(()=>api.applySwipeManager(false));
        assert.equal(await page.locator('.awm-swipe-history-entry').count(),0);
        assert.deepEqual(errors,[]);
        console.log('PASS: floor targeting, numbered nonblank versions, exact duplicate display, full preview/copy/append and idempotent retry, restore, deletion, no manual backup search, touch sizing and cleanup');
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exitCode=1;});

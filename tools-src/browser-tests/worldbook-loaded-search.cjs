const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.AWM_PLAYWRIGHT || 'playwright');

const repo = path.resolve(__dirname, '../..');
const jquery = process.env.AWM_JQUERY || require.resolve('jquery/dist/jquery.min.js');
const longTitle = '应完整展示的城市分区说明和当前调查活动记录'.repeat(6);
const names = ['角色书', '角色附加书', '人设书', longTitle, '全局规则', '聊天书'];
const chatLabel = '聊天世界书：';
const errorTexts = ['保存后读回的内容与替换结果不一致'];
const fixture = `<script src="/jquery.js"></script><style>body{font-family:sans-serif}#WorldInfo{width:100%;box-sizing:border-box}</style>
  <div id="WorldInfo"><div id="wi-holder"><div id="wiTopBlock"><select id="world_info" multiple></select></div>
  <div id="world_popup"><div><button id="world_create_button">新书</button><select id="world_editor_select"></select></div>
  <div><input id="world_info_search"><div id="world_info_pagination"></div></div><div id="world_popup_entries_list"></div></div></div></div>
  <label><input type="checkbox" data-awm-extra-setting="worldInfoSearchReplaceEnabled">世界书查找替换</label>`;

const script = `
    export const eventSource = {
        on(key,handler) { (window.events[key] ??= []).push(handler); },
        async emit(key,...args) { for(const handler of window.events[key] || []) await handler(...args); },
    };
    export const event_types = Object.fromEntries(['CHAT_CHANGED','WORLDINFO_UPDATED','WORLDINFO_SETTINGS_UPDATED','PERSONA_UPDATED'].map(key=>[key,key]));
    export const getRequestHeaders = () => ({'Content-Type':'application/json'});
    export const saveSettingsDebounced = () => window.settingsSave = fetch('/test/settings',{
        method:'POST',headers:getRequestHeaders(),body:JSON.stringify(window.ext),
    });
    export const chat=[], characters=[], chat_metadata={}, this_chid=0,
        getCurrentChatId=()=>window.ctx.chatId, showMoreMessages=()=>{}, getFirstDisplayedMessageId=()=>0;
`;
const nativeWorldinfo = `
    import {eventSource,event_types,getRequestHeaders} from '/script.js';
    export const world_names = window.names;
    export const world_info = {charLore:[{name:'cast',extraBooks:['角色附加书','角色附加书']}]};
    export const selected_world_info = window.globals;
    export const METADATA_KEY = 'world_info';
    export const worldInfoCache = new Map();
    export async function loadWorldInfo(name) {
        if (worldInfoCache.has(name)) return structuredClone(worldInfoCache.get(name));
        const result = await fetch('/api/worldinfo/get',{
            method:'POST',headers:getRequestHeaders(),body:JSON.stringify({name}),
        });
        if (!result.ok) return null;
        const data=await result.json();
        worldInfoCache.set(name,data);
        return structuredClone(data);
    }
    export async function saveWorldInfo(name,data) {
        worldInfoCache.set(name,data);
        // Like SillyTavern 1.19.1: the HTTP status is not checked by the native save.
        await fetch('/api/worldinfo/edit',{
            method:'POST',headers:getRequestHeaders(),body:JSON.stringify({name,data}),
        });
        await eventSource.emit(event_types.WORLDINFO_UPDATED,name,data);
    }
    export function setWIOriginalDataValue(data,uid,key,value) {data.originalData.entries[uid][key]=value;}
    export async function showWorldEditor(name) {
        const data=await loadWorldInfo(name);
        const textarea=document.createElement('textarea');
        textarea.name='content';textarea.value=data.entries['1'].content;
        document.getElementById('world_popup_entries_list').replaceChildren(textarea);
        window.editHandlerData=data;
    }
    export function openWorldInfoEditor(name) {
        window.opened.push(name);
        window.jQuery('#world_editor_select').val(String(world_names.indexOf(name))).trigger('change');
        window.reopened=showWorldEditor(name);
    }
`;

(async () => {
    const browser = await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});
    try {
        for (const width of [1250,390]) {
            const mobile = width < 600;
            const page = await browser.newPage({viewport:{width,height:848},hasTouch:mobile});
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            const server = new Map(names.map(name => [name,{
                entries:{
                    1:{uid:1,content:'Key key end',comment:'Key 标题',excludeRecursion:true},
                    2:{uid:2,content:'其他条目',comment:'保留该条目',key:['既有关键词']},
                },
                originalData:{entries:{1:{content:'Key key end',comment:'Key 标题'}}},
            }]));
            let saved = {awmCompatToolkit:{worldInfoSearchReplaceEnabled:false}}, failure = false, writes = 0, freshReads = 0;
            await page.route('http://worldbook.test/**',async route => {
                const request = route.request();
                const name = new URL(request.url()).pathname;
                const js = { '/script.js':script, '/scripts/world-info.js':nativeWorldinfo,
                    '/scripts/power-user.js':'export const power_user=window.power;',
                    '/scripts/utils.js':'export const resetScrollHeight=()=>{}, getCharaFilename=()=>"";',
                    '/scripts/RossAscends-mods.js':'export const isMobile=()=>innerWidth<=600;',
                    '/scripts/extensions.js':'export const extension_settings=window.ext;',
                    '/scripts/slash-commands.js':'export const executeSlashCommandsWithOptions=()=>{};',
                    '/scripts/popup.js':`export const POPUP_TYPE={CONFIRM:1};export const POPUP_RESULT={AFFIRMATIVE:1};
                        export async function callGenericPopup(){return window.holdConfirm?await new Promise(resolve=>window.confirmReplacement=resolve):true;}`,
                };
                if (js[name]) return route.fulfill({body:js[name],contentType:'text/javascript'});
                if (name==='/jquery.js') return route.fulfill({body:fs.readFileSync(jquery),contentType:'text/javascript'});
                if (name.startsWith('/tools-src/')) {
                    const code=fs.readFileSync(path.join(repo,name),'utf8').replace(/(['"])@sillytavern\/([^'"]+)\1/g,(_,quote,file)=>quote+'/'+file+'.js'+quote);
                    return route.fulfill({body:code,contentType:'text/javascript'});
                }
                if(name==='/test/settings') {
                    if(request.method()==='POST') saved=request.postDataJSON();
                    return route.fulfill({json:saved});
                }
                if(name==='/api/worldinfo/edit') {
                    writes++;
                    const body=request.postDataJSON();
                    if(failure)return route.fulfill({status:500,json:{error:true}});
                    server.set(body.name,body.data);
                    return route.fulfill({json:{ok:true}});
                }
                if(name==='/api/worldinfo/get') {
                    if(request.headers()['cache-control']==='no-cache')freshReads++;
                    const value=server.get(request.postDataJSON().name);
                    return route.fulfill(value?{json:value}:{status:404});
                }
                return route.fulfill({body:fixture,contentType:'text/html; charset=utf-8'});
            });
            const boot = async () => {
                await page.evaluate(async names => {
                    window.names=names;window.opened=[];window.events={};window.notices=[];
                    window.ext=await fetch('/test/settings').then(response=>response.json());
                    window.power={persona_description_lorebook:'人设书',personas:{p:'不要显示的使用者'},persona_descriptions:{p:{lorebook:'人设书'}}};
                    window.ctx={characters:[{avatar:'cast.png',name:'不要显示的角色',data:{extensions:{world:'角色书'}}}],characterId:0,
                        chatMetadata:{world_info:'聊天书'},chatId:'one',extensionSettings:ext};
                    window.SillyTavern={getContext:()=>ctx};
                    window.__baiBaiToolkitExtensionInstalled=true;
                    window.globals=['全局规则',names[3]];
                    window.toastr=Object.fromEntries(['error','warning','info','success'].map(kind=>[kind,message=>notices.push([kind,message])]));
                    for(const id of ['world_info','world_editor_select']){
                        const select=document.getElementById(id);
                        names.forEach((book,index)=>select.add(new Option(book,String(index),false,id==='world_info'&&globals.includes(book))));
                    }
                    const state=await import('/tools-src/upstream/features/state.js');
                    const worldState=await import('/tools-src/upstream/worldinfo/state.js');
                    const {startChatTools}=await import('/tools-src/chat-tools.js');
                    const world=await import('/tools-src/worldbook-native.js');
                    window.wiApi=await import('/scripts/world-info.js');
                    state.loadExtensionSettings();
                    worldState.configureWorldInfoPageOptimization(state);
                    world.startNativeWorldbookTools();
                    startChatTools(state.settings,state.saveExtensionSettings,()=>world.refreshNativeWorldbookTools());
                },names);
            };
            const press = locator => mobile ? locator.tap() : locator.click();
            await page.goto('http://worldbook.test/');
            await boot();
            const region=page.getByRole('region',{name:'已加载世界书'});
            await region.waitFor();
            assert.deepEqual(await region.locator('dt').allTextContents(),['角色世界书：','人设世界书：','全局世界书：',chatLabel]);
            assert.deepEqual(await region.getByRole('button').allTextContents(),['角色书','角色附加书','人设书','全局规则',longTitle,'聊天书']);
            assert.doesNotMatch(await region.textContent(),/不要显示的使用者|不要显示的角色/);
            const long=region.getByRole('button',{name:longTitle});
            assert.equal(await long.evaluate(node=>node.scrollWidth<=node.clientWidth&&getComputedStyle(node).textOverflow!=='ellipsis'),true);
            if(mobile)assert.equal(await long.evaluate(node=>node.getBoundingClientRect().height>27),true);
            await press(region.getByRole('button',{name:'聊天书'}));
            await page.waitForFunction(()=>opened.at(-1)==='聊天书');
            assert.equal(await page.evaluate(()=>ctx.chatMetadata.world_info),'聊天书');
            assert.deepEqual(await page.evaluate(()=>[...document.querySelector('#world_info').selectedOptions].map(option=>option.text)),[longTitle,'全局规则']);
            await page.evaluate(async()=>{ctx.chatMetadata={};ctx.chatId='two';const {eventSource,event_types}=await import('/script.js');await eventSource.emit(event_types.CHAT_CHANGED);});
            await region.getByText('无',{exact:true}).waitFor();
            assert.equal(await region.getByRole('button',{name:'聊天书'}).count(),0);
            await press(region.getByRole('button',{name:'角色附加书'}));
            await page.waitForFunction(()=>opened.at(-1)==='角色附加书');
            const panel=page.locator('.awm-compat-wi-search-replace-panel');
            const toggle=page.getByRole('checkbox',{name:'世界书查找替换'});
            assert.equal(await panel.count(),0);
            await toggle.check();
            await panel.waitFor();
            await press(panel.locator('summary'));
            await panel.getByLabel('查找正文内容').fill('key');
            await press(panel.getByRole('button',{name:'统计命中'}));
            await panel.getByRole('status').getByText('命中 1 条 / 2 处').waitFor();
            await panel.getByLabel('包含条目名称').check();
            await panel.getByLabel('替换为').fill('$&');
            await press(panel.getByRole('button',{name:'全部替换'}));
            await page.waitForFunction(()=>notices.some(([kind])=>kind==='success'));
            assert.equal(writes,1);
            assert.ok(freshReads>=1,'read-back used a no-cache network request');
            assert.equal(server.get('角色附加书').entries['1'].content,'$& $& end');
            assert.equal(server.get('角色附加书').entries['1'].comment,'$& 标题');
            assert.equal(server.get('角色附加书').originalData.entries['1'].comment,'$& 标题');
            assert.equal(server.get('角色附加书').entries['1'].excludeRecursion,true);
            assert.deepEqual(server.get('角色附加书').entries['2'].key,['既有关键词']);
            assert.equal(await page.locator('#world_popup_entries_list textarea').inputValue(),'$& $& end');
            assert.equal(await page.evaluate(()=>editHandlerData.entries['1'].content),'$& $& end');
            failure=true;
            await panel.getByLabel('查找正文内容').fill('$&');
            await panel.getByLabel('替换为').fill('失败写入');
            await press(panel.getByRole('button',{name:'全部替换'}));
            await page.waitForFunction(expected=>notices.some(([kind,message])=>kind==='error'&&expected.some(text=>message.includes(text))),errorTexts);
            assert.equal(await page.evaluate(()=>notices.filter(([kind])=>kind==='success').length),1);
            assert.equal(server.get('角色附加书').entries['1'].content,'$& $& end');
            await page.evaluate(()=>{holdConfirm=true;});
            await press(panel.getByRole('button',{name:'全部替换'}));
            await page.waitForFunction(()=>typeof window.confirmReplacement==='function');
            await page.evaluate(()=>{jQuery('#world_editor_select').val('0').trigger('change');confirmReplacement(true);});
            await panel.getByRole('button',{name:'全部替换'}).evaluate(button=>new Promise(resolve=>{
                if(!button.disabled)return resolve();
                const observer=new MutationObserver(()=>{if(!button.disabled){observer.disconnect();resolve();}});
                observer.observe(button,{attributes:true});
            }));
            assert.equal(writes,2,'switching books invalidates the previous confirmation without writing');
            await toggle.uncheck();
            await panel.waitFor({state:'detached'});
            await page.evaluate(()=>settingsSave);
            await page.reload();
            await boot();
            assert.equal(await toggle.isChecked(),false);
            assert.equal(await panel.count(),0);
            await press(page.getByRole('region',{name:'已加载世界书'}).getByRole('button',{name:'角色附加书'}));
            await page.waitForFunction(()=>window.editHandlerData?.entries['1'].content==='$& $& end');
            assert.deepEqual(errors,[]);
            console.log(`PASS: ${mobile?'390px touch':'1250px desktop'} loaded groups and wrap, unchanged binding, live switch and persisted off, find/apply/verified read-back, silent save failure and stale confirmation`);
            await page.close();
        }
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exitCode=1;});

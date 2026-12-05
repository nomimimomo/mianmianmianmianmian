const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=path.resolve(__dirname,'../..');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://greeting.test/**',async route=>{
  const name=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(name==='/script.js')body=`export const event_types={APP_READY:'ready',CHAT_CHANGED:'changed',CHARACTER_MESSAGE_RENDERED:'rendered',MESSAGE_SWIPED:'swiped'};export const chat=[];export const saveSettingsDebounced=()=>window.saves++;export const getCurrentChatId=()=>window.ctx.characters[0].chat;export const substituteParams=x=>x;`;
  else if(name==='/scripts/extensions.js')body='export const extension_settings=window.ext;';
  else if(name==='/scripts/personas.js')body="export const user_avatar='u.png';";
  else if(name==='/scripts/popup.js')body=`export const POPUP_TYPE={TEXT:1,CONFIRM:2};export const POPUP_RESULT={CANCELLED:0,AFFIRMATIVE:1};export class Popup{constructor(content){this.root=document.createElement('div');this.root.className='test-popup';this.root.append(content.jquery?content[0]:content);}show(){document.body.append(this.root);return new Promise(resolve=>this.resolve=resolve)}complete(result){this.root.remove();this.resolve?.(result)}}export const callGenericPopup=async()=>0;`;
  else if(name.startsWith('/tools-src/')||name.startsWith('/vendor/'))body=fs.readFileSync(repo+name,'utf8').replaceAll("'@sillytavern/script'","'/script.js'").replaceAll("'@sillytavern/scripts/extensions'","'/scripts/extensions.js'");
  else {body='<style>body{font:16px sans-serif}button{cursor:pointer}.mes{padding:15px;border:1px solid #ddd}.mes_text{padding:15px}</style><div id="chat"><div class="mes" mesid="0"><div class="mes_block"><div class="mes_text">原路线</div></div></div></div><div id="send_form">输入区</div>';type='text/html; charset=utf-8';}
  await route.fulfill({body,contentType:type});
 });
 await page.goto('http://greeting.test/');await page.addScriptTag({path:process.env.AWM_JQUERY||require.resolve('jquery/dist/jquery.js')});
 await page.evaluate(()=>{window.ext={};window.saves=0;window.notices=[];window.listeners=new Map();window.branchCalls=[];window.insertions=[];
  window.ctx={characterId:0,characters:[{avatar:'c.png',chat:'主线',name:'角色',first_mes:'第一个开场白，{{user}}你好',data:{alternate_greetings:['第二个开场白 <img src=x onerror="window.unsafe=true">']}}],chat:[{mes:'原路线',swipe_id:0}],extensionSettings:ext,eventTypes:{APP_READY:'ready',CHAT_CHANGED:'changed',CHARACTER_MESSAGE_RENDERED:'rendered',MESSAGE_SWIPED:'swiped'},eventSource:{on:(key,fn)=>{if(!listeners.has(key))listeners.set(key,new Set());listeners.get(key).add(fn);},removeListener:(key,fn)=>listeners.get(key)?.delete(fn)},saveSettingsDebounced:()=>saves++};
  window.emit=key=>{for(const fn of listeners.get(key)||[])fn();};window.SillyTavern={getContext:()=>ctx};window.toastr={error:message=>notices.push(['error',message]),success:message=>notices.push(['success',message]),warning:()=>{},info:()=>{}};
 });
 await page.evaluate(async()=>{window.tools=await import('/tools-src/imported-tools.js');await tools.applyGreetingManager(true);});
 assert.equal(await page.locator('#awm-greeting-add').count(),1,'+ present without helper or extensions menu');assert.equal(await page.locator('#chat>.mes:last-child').count(),1,'native last-message selector preserved');
 await page.getByRole('button',{name:'开场白',exact:true}).click();assert.equal(await page.locator('.awm-greeting-choice').count(),2);assert.equal(await page.getByRole('tab',{name:'聊天分支',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'新建分支',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'开场白管理',exact:true}).count(),0);assert.equal(await page.locator('.awm-greeting-preview').count(),2);assert.equal(await page.evaluate(()=>window.unsafe),undefined);
 await page.getByRole('button',{name:'插入当前聊天',exact:true}).first().click();assert.ok((await page.evaluate(()=>notices)).some(([kind,text])=>kind==='error'&&text.includes('启用酒馆助手')));assert.equal(await page.locator('.test-popup').count(),1);
 await page.evaluate(()=>{TavernHelper={createChatMessages:async(messages,options)=>{insertions.push({messages,options});return new Promise(resolve=>window.finishInsert=resolve);}};});
 await page.getByRole('button',{name:'插入当前聊天',exact:true}).first().click();await page.getByRole('button',{name:'插入当前聊天',exact:true}).first().evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));assert.equal(await page.evaluate(()=>insertions.length),1);await page.evaluate(()=>finishInsert());await page.waitForSelector('.test-popup',{state:'detached'});assert.equal(await page.evaluate(()=>insertions[0].options.refresh),'affected');
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{TavernHelper.setChatMessages=async ([patch])=>{
  window.greetingSwitch=patch;
  if('message' in patch){ctx.chat[0].mes=patch.message;return;}
  ctx.chat[0].mes=patch.swipes[patch.swipe_id];ctx.chat[0].swipe_id=patch.swipe_id;ctx.chat[0].swipes=patch.swipes;
 };});
 await page.getByRole('button',{name:'开场白',exact:true}).click();
 await page.getByRole('button',{name:'设为开场',exact:true}).last().click();await page.waitForSelector('.test-popup',{state:'detached'});
 assert.equal(await page.evaluate(()=>greetingSwitch.swipe_id),1);assert.match(await page.evaluate(()=>ctx.chat[0].mes),/第二个开场白/);
 await page.evaluate(()=>{document.getElementById('chat').innerHTML='<div class="mes" mesid="4"><div class="mes_block"><div class="mes_text">新楼层</div></div></div>';});await page.waitForSelector('#chat .mes[mesid="4"] #awm-greeting-add');assert.equal(await page.locator('#awm-greeting-add').count(),1);
 await page.evaluate(()=>{ctx.characterId=undefined;emit('changed');});await page.waitForSelector('#awm-greeting-add',{state:'detached'});
 await page.evaluate(()=>{ctx.characterId=0;emit('changed');});await page.waitForSelector('#awm-greeting-add');await page.evaluate(()=>tools.applyGreetingManager(false));assert.equal(await page.locator('#awm-greeting-add').count(),0);assert.equal(await page.evaluate(()=>[...listeners.values()].reduce((count,set)=>count+set.size,0)),0);
 assert.equal(await page.locator('[id*=quick_reply]').count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: one bottom + without menu/helper dependency, full safe preview, greeting-only picker without chat-file branches, exactly one insertion, missing-helper feedback, native last-message selector preserved, DOM rebuild remount, chat switch and disable cleanup, no QR');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

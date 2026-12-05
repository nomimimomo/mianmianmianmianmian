const fs=require('fs'),assert=require('assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=require('node:path').resolve(__dirname,'../..');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://tools.test/**',async route=>{
  const name=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(name==='/script.js')body=`export const event_types={APP_READY:'ready',CHAT_CHANGED:'changed',CHARACTER_MESSAGE_RENDERED:'rendered',MESSAGE_SWIPED:'swiped',MESSAGE_RECEIVED:'received'};export const chat=[];export const settingsReady=true;export const saveSettingsDebounced=()=>window.saves++;`;
  else if(name==='/scripts/extensions.js')body='export const extension_settings=window.ext;';
  else if(name==='/scripts/personas.js')body="export const user_avatar='user.png';";
  else if(name==='/tools-src/branch-dialog.js')body='export const openReplyDialog=()=>{};';
  else if(name==='/scripts/popup.js')body='export const POPUP_TYPE={TEXT:1,CONFIRM:2};export const POPUP_RESULT={CANCELLED:0,AFFIRMATIVE:1};export class Popup{constructor(){}show(){return Promise.resolve(0)}complete(){}}export const callGenericPopup=async()=>0;';
  else if(name.startsWith('/tools-src/')||name.startsWith('/vendor/')){const file=repo+name;if(name.endsWith('.png')){body=fs.readFileSync(file);type='image/png';}else{body=fs.readFileSync(file,'utf8').replaceAll("'@sillytavern/script'","'/script.js'").replaceAll("'@sillytavern/scripts/extensions'","'/scripts/extensions.js'");}}
  else{body='<div id="extensionsMenu"></div><div id="awm-launcher-v54"><img></div><div id="chat"><div class="mes"><div class="mes_text">花照影说：小花欢迎在在。</div></div></div><div class="avatar-row"></div><div id="mask-host"></div><div class="recentChatList"><div class="recentChat" id="r1"><div class="characterName">甲</div><div class="avatar"><img src="data:,a"></div></div><div class="recentChat" id="r2"><div class="characterName">乙</div><div class="avatar"><img src="data:,b"></div></div><div class="recentChat" id="r3"><div class="characterName">甲</div><div class="avatar"><img src="data:,a"></div></div><button class="showMoreChats">更多</button></div>';type='text/html; charset=utf-8';}
  await route.fulfill({body,contentType:type});
 });
 await page.goto('http://tools.test/');await page.addScriptTag({path:process.env.AWM_JQUERY||require.resolve('jquery/dist/jquery.js')});
 await page.evaluate(()=>{
  window.__mmSnapshot=()=>({card:{data:{name:'花照影',description:'昵称:小花'}}});window.ext={};window.saves=0;window.notices=[];window.listeners=new Map();
  window.ctx={characterId:0,characters:[{avatar:'char.png',name:'花照影',first_mes:'开场',data:{alternate_greetings:[]}}],name1:'江君在',name2:'花照影',chat:[],extensionSettings:ext,eventTypes:{CHARACTER_MESSAGE_RENDERED:'rendered',MESSAGE_SWIPED:'swiped',CHAT_CHANGED:'changed'},eventSource:{on:(k,fn)=>{if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(fn);},removeListener:(k,fn)=>listeners.get(k)?.delete(fn)},saveSettingsDebounced:()=>saves++,getRequestHeaders:()=>({'Content-Type':'application/json'})};
  window.SillyTavern={getContext:()=>ctx};window.TavernHelper={getChatMessages:()=>[],setChatMessages:()=>{}};window.toastr={warning:m=>notices.push(m),success:m=>notices.push(m),info:()=>{},error:m=>notices.push(m)};window._={};
 });
 await page.evaluate(async()=>{window.tools=await import('/tools-src/imported-tools.js');window.home=await import('/tools-src/home-groups.js');__awmMountCuMask(document,{id:'char.png',kind:'existing',name:'花照影'},'char');});
 assert.deepEqual(await page.locator('.mask-word').evaluateAll(fields=>fields.map(field=>field.value)),['花照影','小花']);
 await page.getByRole('textbox',{name:'花照影打码为',exact:true}).fill('C');
 await page.getByRole('textbox',{name:'小花打码为',exact:true}).fill('C泡');
 assert.ok(await page.evaluate(()=>ext.awmMaskBindingsV1.entries['char:char.png'].words.some(item=>item.word==='小花'&&item.custom==='C泡')));
 await page.evaluate(async()=>{await tools.applyMaskHelper(true);__awmMaskMount(document.getElementById('mask-host'));});
 assert.equal(await page.locator('#mh-root,#mh-panel,#mh-bubble,#awm-mask-parking').count(),0,'no standalone mask page, generic settings or duplicate bubble');
 assert.deepEqual(await page.evaluate(()=>notices),[],'normal startup must not show mapping toast');
 await page.evaluate(()=>__awmMaskToggle());await page.waitForSelector('#chat .mh-mask');
 assert.equal(await page.locator('#chat .mh-mask').count(),2);assert.ok((await page.locator('#chat').textContent()).includes('C'));
 assert.ok((await page.locator('#awm-launcher-v54 img').getAttribute('src')).includes('mask-active.png'));
 await page.evaluate(()=>__awmMaskToggle());assert.equal(await page.locator('#chat .mh-mask').count(),0);assert.equal(await page.locator('#chat').textContent(),'花照影说：小花欢迎在在。');
 await page.evaluate(()=>tools.applyMaskHelper(false));assert.equal(await page.locator('#mh-root').count(),0);
 const launchSource=fs.readFileSync(repo+'/index.js','utf8');const launchStart=launchSource.indexOf('    async function mmToggleMaskFromLauncher()'),launchEnd=launchSource.indexOf('    function createMenuButton()',launchStart);
 await page.evaluate(code=>{document.getElementById('awm-launcher-v54').remove();const root=document,hostWindow=window,MM_LAUNCHER_IMAGE='data:,',MM_LAUNCHER_KEY='awm-test-launcher';const mmLauncherSize=()=>{},mmApplyLauncherVisibility=()=>{},mmLauncherVisible=()=>true,mmLauncherClamp=()=>{};window.launcherOpens=0;const open=()=>launcherOpens++,toast=message=>{throw Error(message)};eval(code+';mmCreateLauncher();');const launcher=document.getElementById('awm-launcher-v54');launcher.style.width='50px';launcher.style.height='50px';},launchSource.slice(launchStart,launchEnd));
 await page.addStyleTag({content:fs.readFileSync(repo+'/settings.css','utf8')});
 await page.locator('[data-awm-launcher]').click();assert.equal(await page.evaluate(()=>launcherOpens),1,'short press opens fish without a masking tab');
 const box=await page.locator('[data-awm-launcher]').boundingBox();await page.mouse.move(box.x+25,box.y+25);await page.mouse.down();await page.waitForTimeout(680);await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('[data-awm-launcher]').dataset.maskActive==='true');assert.equal(await page.locator('#chat .mh-mask').count(),2,'real hold loads and immediately masks saved words');assert.equal(await page.locator('[data-awm-launcher]').evaluate(el=>getComputedStyle(el).animationName),'awm-mask-glow');assert.equal(await page.locator('[data-awm-launcher]').getAttribute('aria-pressed'),'true');
 await page.mouse.down();await page.waitForTimeout(680);await page.mouse.up();assert.equal(await page.locator('#chat .mh-mask').count(),0);assert.equal(await page.locator('[data-awm-launcher]').getAttribute('data-mask-active'),'false');assert.equal(await page.evaluate(()=>launcherOpens),1,'long press must not also open fish');
 // Moving the launcher cancels the pending hold even when the drag lasts longer than 550ms.
 const dragBox=await page.locator('[data-awm-launcher]').boundingBox();
 await page.mouse.move(dragBox.x+25,dragBox.y+25);await page.mouse.down();await page.mouse.move(dragBox.x+80,dragBox.y+55);await page.waitForTimeout(680);await page.mouse.up();
 assert.equal(await page.locator('[data-awm-launcher]').getAttribute('data-mask-active'),'false','dragging must not activate masking');assert.equal(await page.locator('#chat .mh-mask').count(),0);assert.equal(await page.evaluate(()=>launcherOpens),1);
 await page.evaluate(()=>tools.applyMaskHelper(false));
 await page.evaluate(()=>home.applyHomeGroups(true));assert.equal(await page.locator('[data-awm-home-group=header]').count(),2);assert.equal(await page.locator('[data-awm-home-group=rows]').first().evaluate(el=>el.hidden),true);
 await page.locator('[data-awm-home-group=header]').first().click();assert.equal(await page.locator('[data-awm-home-group=rows]').first().evaluate(el=>el.hidden),false);
 await page.evaluate(()=>home.applyHomeGroups(false));assert.deepEqual(await page.locator('.recentChatList>.recentChat').evaluateAll(rows=>rows.map(r=>r.id)),['r1','r2','r3']);
 await page.evaluate(()=>tools.applyGreetingManager(true));assert.equal(await page.locator('#awm-greeting-add').count(),1);assert.ok(await page.evaluate(()=>[...listeners.values()].some(s=>s.size)));
 await page.evaluate(()=>tools.applyGreetingManager(false));assert.equal(await page.locator('#awm-greeting-add').count(),0);assert.equal(await page.evaluate(()=>[...listeners.values()].reduce((n,s)=>n+s.size,0)),0);
 assert.deepEqual(errors,[]);console.log('PASS: C/U nickname binding, masking on/off restoration, no startup mapping toast, no extra bubble, hidden duplicate name list, two icons, default-collapsed home grouping with cleanup, greeting event/menu cleanup');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});

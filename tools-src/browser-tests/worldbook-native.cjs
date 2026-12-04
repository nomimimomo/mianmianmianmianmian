const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=path.resolve(__dirname,'../..'),jquery=process.env.AWM_JQUERY||require.resolve('jquery/dist/jquery.min.js');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 for(const mobile of [false,true]){
 const page=await browser.newPage({viewport:{width:mobile?390:1300,height:850},hasTouch:mobile}),errors=[];let reads=0;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://native.test/**',async route=>{
  const name=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(name==='/script.js')body=`export const eventSource={on:(key,handler)=>{(window.events[key]??=[]).push(handler)}};export const event_types=Object.fromEntries(['CHARACTER_EDITED','WORLDINFO_SETTINGS_UPDATED','PERSONA_UPDATED'].map(key=>[key,key]));export const getRequestHeaders=()=>({'Content-Type':'application/json'});export function saveSettingsDebounced(){window.saves++;}`;
  else if(name==='/scripts/world-info.js')body=`export const world_names=['甲世界书','乙世界书','[user]朋友','共用书','普通书'];export const world_info=window.wi;export const openWorldInfoEditor=name=>{window.opened.push(name);document.getElementById('world_editor_select').value=String(world_names.indexOf(name));};export async function loadWorldInfo(){return {entries:{0:{uid:0,content:'test'}}};}export async function saveWorldInfo(){};export function setWIOriginalDataValue(){}`;
  else if(name==='/scripts/power-user.js')body='export const power_user=window.power;';
  else if(name==='/scripts/extensions.js')body='export const extension_settings=window.ext;';
  else if(name==='/scripts/popup.js')body='export async function callGenericPopup(){return true;}export const POPUP_RESULT={AFFIRMATIVE:1};export const POPUP_TYPE={CONFIRM:1};';
  else if(name==='/scripts/utils.js')body='export async function resetScrollHeight(){}';
  else if(name==='/jquery.js')body=fs.readFileSync(jquery);
  else if(name.startsWith('/tools-src/')){body=fs.readFileSync(repo+name,'utf8').replace(/(['"])@sillytavern\/([^'"]+)\1/g,(_,q,p)=>q+'/'+p+'.js'+q);}
  else if(name==='/api/characters/get'){reads++;body=JSON.stringify({avatar:'b.png',name:'乙角色',data:{extensions:{world:reads>1?'共用书':'乙世界书'}}});type='application/json';}
  else{body=`<script src="/jquery.js"></script><div id="WIMultiSelector"><select id="world_info" multiple><option value="0">甲世界书</option><option value="1">乙世界书</option><option value="2" selected>[user]朋友</option><option value="3">共用书</option><option value="4">普通书</option></select><span class="select2-container"><span class="select2-selection__choice" title="[user]朋友"><button class="select2-selection__choice__remove">×</button><span class="select2-selection__choice__display">[user]朋友</span></span></span></div><div id="WorldInfo"><select id="world_editor_select"><option value="0">甲世界书</option><option value="1">乙世界书</option><option value="2">[user]朋友</option><option value="3">共用书</option><option value="4">普通书</option></select><div id="world_popup_entries_list"></div></div><div id="extensionsMenu"></div><div id="chat">不要观察聊天正文</div>`;type='text/html; charset=utf-8';}
  await route.fulfill({body,contentType:type});
 });
 await page.goto('http://native.test/');
 await page.evaluate(async()=>{
  window.ext={awmCompatToolkit:{worldbookOrganizerEnabled:true,worldInfoListOptimizationEnabled:true,worldInfoSearchReplaceEnabled:true}};window.events={};window.opened=[];window.saves=0;window.changes=0;window.drops=0;
  window.power={personas:{u:'江君在',v:'第二User'},persona_descriptions:{u:{lorebook:'[user]朋友'},v:{lorebook:'共用书'}}};window.wi={charLore:[{name:'a',extraBooks:['共用书']},{name:'b.png',extraBooks:['共用书']}]};
  window.ctx={characters:[{avatar:'a.png',name:'甲角色',data:{extensions:{world:'甲世界书'}}},{avatar:'b.png',name:'乙角色',shallow:true}],extensionSettings:ext};window.SillyTavern={getContext:()=>ctx};
  document.getElementById('world_info').addEventListener('change',()=>changes++);
  document.querySelector('.select2-selection__choice__remove').addEventListener('click',()=>{document.querySelector('#world_info option[value="2"]').selected=false;document.getElementById('world_info').dispatchEvent(new Event('change'));});
  document.querySelector('.select2-container').addEventListener('pointerdown',()=>drops++);
  document.addEventListener('pointerdown',event=>{if(event.target.closest('.bai-bai-wi-global-selector-display')&&!event.target.closest('.bai-bai-wi-global-selector-chip-remove'))drops++;},true);
  const state=await import('/tools-src/upstream/features/state.js');state.loadExtensionSettings();const worldState=await import('/tools-src/upstream/worldinfo/state.js');worldState.configureWorldInfoPageOptimization({settings:state.settings,extensionState:state.extensionState});
  window.api=await import('/tools-src/worldbook-native.js');api.startNativeWorldbookTools();api.startNativeWorldbookTools();
 });
 await page.waitForFunction(()=>document.querySelector('#world_editor_select option[value="1"]').label.includes('乙角色'));
 assert.equal(reads,1);assert.equal(await page.evaluate(()=>ctx.characters[1].shallow),true);
 assert.match(await page.locator('#world_editor_select option[value="3"]').getAttribute('label'),/角色：甲角色、乙角色 · User：第二User/);
 assert.equal(await page.locator('#world_editor_select option[value="2"]').textContent(),'[user]朋友','option text and value remain original');
 assert.match(await page.locator('.select2-selection__choice').textContent(),/\[user\]朋友 · User：江君在/);
 assert.equal(await page.locator('#world_editor_select option[value="4"]').getAttribute('label'),null);
 const label=page.locator('.select2-selection__choice__display');if(mobile)await label.tap();else await label.click();
 assert.deepEqual(await page.evaluate(()=>opened),['[user]朋友']);assert.equal(await page.evaluate(()=>changes),0);assert.equal(await page.evaluate(()=>drops),0);
 assert.equal(await page.locator('#world_info option[value="2"]').evaluate(option=>option.selected),true);
 const remove=page.locator('.select2-selection__choice__remove');if(mobile)await remove.tap();else await remove.click();
 assert.equal(await page.evaluate(()=>changes),1);assert.deepEqual(await page.evaluate(()=>opened),['[user]朋友']);
 assert.equal(await page.locator('.awm-compat-wi-search-replace-panel').count(),1,'search/replace mounts directly beside native entries');
 await page.evaluate(()=>{for(let i=0;i<5;i++)api.refreshNativeWorldbookTools();});await page.waitForTimeout(50);assert.equal(reads,1,'rendering/reopening does not reread cards');
 await page.evaluate(()=>events.CHARACTER_EDITED.forEach(fn=>fn({detail:{id:1,character:ctx.characters[1]}})));
 await page.waitForFunction(()=>!document.querySelector('#world_editor_select option[value="1"]').label.includes('乙角色'));assert.equal(reads,2,'only edited shallow card reread');
 await page.evaluate(()=>{power.personas.u='新User';events.PERSONA_UPDATED.forEach(fn=>fn());});await page.waitForFunction(()=>document.querySelector('.awm-worldbook-owner-note')?.textContent.includes('新User'));assert.equal(reads,2);
 // Simulate an installed BaiBai selector. Fish only appends notes and handles the text click.
 await page.evaluate(()=>{window.__baiBaiToolkitExtensionInstalled=true;const node=document.createElement('div');node.className='bai-bai-wi-global-selector-display';node.innerHTML='<span class="bai-bai-wi-global-selector-chip" data-value="0"><span class="bai-bai-wi-global-selector-chip-label">甲世界书</span><button class="bai-bai-wi-global-selector-chip-remove">×</button></span>';node.addEventListener('pointerdown',()=>drops++);document.getElementById('WIMultiSelector').append(node);node.querySelector('button').addEventListener('pointerdown',event=>{event.preventDefault();event.stopPropagation();changes++;});api.refreshNativeWorldbookTools();});
 await page.waitForFunction(()=>document.querySelector('.bai-bai-wi-global-selector-chip-label').textContent.includes('甲角色'));
 const beforeDrops=await page.evaluate(()=>drops);
 if(mobile)await page.locator('.bai-bai-wi-global-selector-chip-label').tap();else await page.locator('.bai-bai-wi-global-selector-chip-label').click();assert.equal(await page.evaluate(()=>opened.at(-1)),'甲世界书');assert.equal(await page.evaluate(()=>drops),beforeDrops,'window capture avoids earlier-registered external document handler');
 if(mobile)await page.locator('.bai-bai-wi-global-selector-chip-remove').tap();else await page.locator('.bai-bai-wi-global-selector-chip-remove').click();assert.equal(await page.evaluate(()=>changes),2);
 assert.equal(await page.locator('.awm-compat-wi-search-replace-panel').count(),0,'external search/replace is left to BaiBai');
 assert.equal(await page.locator('#wbo-manager-overlay,#wbo-wand-entry,.awm-compat-wi-global-selector-dropdown').count(),0);
 assert.deepEqual(await page.evaluate(()=>[ext.awmCompatToolkit.worldbookOrganizerEnabled,ext.awmCompatToolkit.worldInfoListOptimizationEnabled]),[undefined,undefined]);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS: '+(mobile?'mobile touch':'desktop')+' native worldbook notes, original identity, all owners, direct edit/×, edited-card cache invalidation, independent search/replace and external selector coexistence');
 }
 }finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

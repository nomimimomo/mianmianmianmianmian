const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=path.resolve(__dirname,'../..'),jquery=process.env.AWM_JQUERY||require.resolve('jquery/dist/jquery.min.js');
const vuePath=process.env.AWM_TEST_VUE||null;
const mobileEntry=`<div class="world_entry" uid="1"><form class="world_entry_form wi-card-entry"><div class="inline-drawer">
 <div class="inline-drawer-header"><span class="drag-handle">☰</span><div class="world_entry_thin_controls">
 <button type="button" class="inline-drawer-toggle"><span class="inline-drawer-icon down"></span>展开条目</button><button type="button" class="killSwitch">启用</button>
 <div class="flex-container alignitemscenter wide100p"><div class="WIEntryTitleAndStatus"><div class="flex-container"><textarea name="comment">条目一</textarea></div><select name="entryStateSelector"><option>常驻</option></select></div>
 <div class="WIEnteryHeaderControls"><div name="PositionBlock"><label>位置</label><select name="position"><option>角色之前</option></select></div>
 <div class="world_entry_form_control"><label>深度</label><input name="depth" type="number" value="4"></div>
 <div class="world_entry_form_control"><label>顺序</label><input name="order" type="number" value="100"></div>
 <div class="probabilityContainer"><label>概率</label><input name="probability" type="number" value="80"></div></div></div></div>
 <button type="button" class="move_entry_button menu_button">移动</button><button type="button" class="duplicate_entry_button menu_button">复制</button><button type="button" class="delete_entry_button menu_button">删除</button></div>
 <div class="inline-drawer-content inline-drawer-outlet" style="display:none"></div></div></form></div>`;
const mobileEdit=`<div class="world_entry_edit"><div class="flex-container wide100p alignitemscenter">
 <div name="keywordsAndLogicBlock"><div class="keyprimary world_entry_form_control"><textarea name="key">主关键词</textarea></div>
 <div class="world_entry_form_control"><select name="entryLogicType"><option>AND ANY</option></select></div><div class="keysecondary world_entry_form_control"><textarea name="keysecondary">次关键词</textarea></div></div>
 <div name="perEntryOverridesBlock"><input name="scanDepth" value="2"></div>
 <div name="contentAndCharFilterBlock"><div class="world_entry_form_control"><label for="content "><small><span class="alignitemscenter">
 <span class="alignitemscenter flex-container">正文 <button type="button" class="editor_maximize">放大</button></span>
 <span>Token&nbsp; <span class="world_entry_form_token_counter">42</span></span><span><input type="checkbox" name="excludeRecursion"></span></span></small></label>
 <textarea name="content" rows="8">一段世界书正文</textarea></div></div><div class="commentContainer">备注</div></div>
 <div class="native-advanced"><input name="group" value="原生逻辑组"></div></div>`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 for(const mobile of [false,true]){
 const page=await browser.newPage({viewport:{width:mobile?390:1300,height:850},hasTouch:mobile}),errors=[];let reads=0;
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://native.test/**',async route=>{
  const name=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(name==='/script.js')body=`export const characters=[],chat_metadata={},this_chid=0;export const eventSource={on:(key,handler)=>{(window.events[key]??=[]).push(handler)}};export const event_types=Object.fromEntries(['CHARACTER_EDITED','WORLDINFO_SETTINGS_UPDATED','PERSONA_UPDATED'].map(key=>[key,key]));export const getRequestHeaders=()=>({'Content-Type':'application/json'});export function saveSettingsDebounced(){window.saves++;}`;
  else if(name==='/scripts/world-info.js')body=`export const world_names=['甲世界书','乙世界书','[user]朋友','共用书','普通书'];export const world_info=window.wi;export const selected_world_info=['[user]朋友'];export const METADATA_KEY='world_info';export const worldInfoCache=new Map();export const showWorldEditor=async()=>{};export const openWorldInfoEditor=name=>{window.opened.push(name);document.getElementById('world_editor_select').value=String(world_names.indexOf(name));};export async function loadWorldInfo(){return {entries:{0:{uid:0,content:'test'}}};}export async function saveWorldInfo(){};export function setWIOriginalDataValue(){}`;
  else if(name==='/scripts/power-user.js')body='export const power_user=window.power;';
  else if(name==='/scripts/extensions.js')body='export const extension_settings=window.ext;';
  else if(name==='/scripts/popup.js')body='export async function callGenericPopup(){return true;}export const POPUP_RESULT={AFFIRMATIVE:1};export const POPUP_TYPE={CONFIRM:1};';
  else if(name==='/scripts/utils.js')body='export async function resetScrollHeight(){} export const getCharaFilename=()=>"";';
  else if(name==='/scripts/RossAscends-mods.js')body='export const isMobile=()=>innerWidth<=600;';
  else if(name==='/jquery.js')body=fs.readFileSync(jquery);
  else if(name==='/vue-browser.js'&&vuePath)body=fs.readFileSync(vuePath);
  else if(name.startsWith('/tools-src/')){body=fs.readFileSync(repo+name,'utf8').replace(/(['"])@sillytavern\/([^'"]+)\1/g,(_,q,p)=>q+'/'+p+'.js'+q);}
  else if(name==='/api/characters/get'){reads++;body=JSON.stringify({avatar:'b.png',name:'乙角色',data:{extensions:{world:reads>1?'共用书':'乙世界书'}}});type='application/json';}
  else{body=`<script type="importmap">{"imports":{"vue":"/vue-browser.js"}}</script><script src="/jquery.js"></script><div id="WIMultiSelector"><select id="world_info" multiple><option value="0">甲世界书</option><option value="1">乙世界书</option><option value="2" selected>[user]朋友</option><option value="3">共用书</option><option value="4">普通书</option></select><span class="select2-container"><span class="select2-selection__choice" title="[user]朋友"><button class="select2-selection__choice__remove">×</button><span class="select2-selection__choice__display">[user]朋友</span></span></span></div><div id="WorldInfo"><select id="world_editor_select"><option value="0">甲世界书</option><option value="1">乙世界书</option><option value="2">[user]朋友</option><option value="3">共用书</option><option value="4">普通书</option></select><div id="world_popup_entries_list"></div></div><div id="extensionsMenu"></div><div id="chat">不要观察聊天正文</div>`;type='text/html; charset=utf-8';}
  await route.fulfill({body,contentType:type});
 });
 await page.goto('http://native.test/');
 await page.evaluate(({mobileEntry,mobileEdit})=>{
  const list=document.getElementById('world_popup_entries_list'),popup=document.createElement('div');
  popup.id='world_popup';popup.append(document.getElementById('world_editor_select'));popup.insertAdjacentHTML('beforeend','<div><button type="button" id="world_create_button">新世界书</button><small>或</small><input id="world_info_search"><div id="world_info_pagination">第 1 页</div></div>');
  list.before(popup);popup.append(list);list.innerHTML=mobileEntry;
  const entry=list.firstElementChild,header=entry.querySelector('.inline-drawer-header'),drawer=entry.querySelector('.inline-drawer-content');
  window.worldFixture={headerHTML:header.innerHTML,entry,depth:entry.querySelector('[name=depth]'),mobileEntry,mobileEdit,updates:0};
  worldFixture.depth.addEventListener('input',()=>worldFixture.updates++);
  entry.querySelector('.inline-drawer').addEventListener('inline-drawer-toggle',()=>{if(!drawer.firstChild&&drawer.style.display!=='none'){drawer.innerHTML=mobileEdit;worldFixture.editHTML=drawer.firstElementChild.innerHTML;}});
  header.querySelector('.inline-drawer-toggle').addEventListener('click',()=>{
   drawer.style.display=drawer.style.display==='none'?'block':'none';
   entry.querySelector('.inline-drawer').dispatchEvent(new Event('inline-drawer-toggle'));
  });
 },{mobileEntry,mobileEdit});
 await page.evaluate(async()=>{
  window.ext={awmCompatToolkit:{worldbookOrganizerEnabled:true,worldInfoListOptimizationEnabled:true,worldInfoSearchReplaceEnabled:true}};window.events={};window.opened=[];window.saves=0;window.changes=0;window.drops=0;
  window.power={personas:{u:'江君在',v:'第二User'},persona_descriptions:{u:{lorebook:'[user]朋友'},v:{lorebook:'共用书'}}};window.wi={charLore:[{name:'a',extraBooks:['共用书']},{name:'b.png',extraBooks:['共用书']}]};
  window.ctx={characters:[{avatar:'a.png',name:'甲角色',data:{extensions:{world:'甲世界书'}}},{avatar:'b.png',name:'乙角色',shallow:true}],extensionSettings:ext};window.SillyTavern={getContext:()=>ctx};
  document.getElementById('world_info').addEventListener('change',()=>changes++);
  document.querySelector('.select2-selection__choice__remove').addEventListener('click',()=>{document.querySelector('#world_info option[value="2"]').selected=false;document.getElementById('world_info').dispatchEvent(new Event('change'));});
  document.querySelector('.select2-container').addEventListener('pointerdown',()=>drops++);
  document.addEventListener('pointerdown',event=>{if(event.target.closest('.bai-bai-wi-global-selector-display')&&!event.target.closest('.bai-bai-wi-global-selector-chip-remove'))drops++;},true);
  if(!jQuery.fn.pagination)jQuery.fn.pagination=function(options){return options.callback.call(this,options.dataSource);};
  const state=await import('/tools-src/upstream/features/state.js');state.loadExtensionSettings();const worldState=await import('/tools-src/upstream/worldinfo/state.js');worldState.configureWorldInfoPageOptimization({settings:state.settings,extensionState:state.extensionState});
  window.cfg=state.settings;
  window.api=await import('/tools-src/worldbook-native.js');api.startNativeWorldbookTools();api.startNativeWorldbookTools();
 });
 await page.waitForFunction(()=>document.querySelector('#world_editor_select option[value="1"]').label.includes('乙角色'));
 assert.equal(reads,1);assert.equal(await page.evaluate(()=>ctx.characters[1].shallow),true);
 assert.match(await page.locator('#world_editor_select option[value="3"]').getAttribute('label'),/角色：甲角色、乙角色 · User：第二User/);
 assert.equal(await page.locator('#world_editor_select option[value="2"]').textContent(),'[user]朋友','option text and value remain original');
 assert.match(await page.locator('.select2-selection__choice').textContent(),/\[user\]朋友 · User：江君在/);
 assert.equal(await page.locator('#world_editor_select option[value="4"]').getAttribute('label'),null);
 const label=page.locator(mobile?'.awm-compat-wi-global-selector-chip-label':'.select2-selection__choice__display');if(mobile)await label.tap();else await label.click();
 assert.deepEqual(await page.evaluate(()=>opened),['[user]朋友']);assert.equal(await page.evaluate(()=>changes),0);assert.equal(await page.evaluate(()=>drops),0);
 assert.equal(await page.locator('#world_info option[value="2"]').evaluate(option=>option.selected),true);
 const remove=page.locator(mobile?'.awm-compat-wi-global-selector-chip-remove':'.select2-selection__choice__remove');if(mobile)await remove.tap();else await remove.click();
 assert.equal(await page.evaluate(()=>changes),1);assert.deepEqual(await page.evaluate(()=>opened),['[user]朋友']);
 assert.equal(await page.locator('.awm-compat-wi-search-replace-panel').count(),1,'search/replace mounts directly beside native entries');
 const entry=page.locator('#world_popup_entries_list > [uid="1"]');
 const grid=entry.locator('.awm-compat-wi-mobile-header-grid');
 assert.equal(await grid.count(),mobile?1:0);
 const openEntry=entry.locator('.inline-drawer-toggle');if(mobile)await openEntry.tap();else await openEntry.click();
 if(!mobile)await page.setViewportSize({width:390,height:850});
 await grid.waitFor();
 assert.equal(await grid.evaluate(node=>getComputedStyle(node).display),'grid');
 assert.equal(await page.locator('#world_popup > .awm-compat-wi-popup-header > #world_editor_select').count(),1);
 assert.equal(await entry.locator('.awm-compat-wi-mobile-number-group input').count(),2);
 assert.equal(await entry.locator('textarea[name=content]').getAttribute('rows'),'14');
 assert.equal(await entry.locator('.awm-compat-wi-mobile-expanded-main [name=key]').isVisible(),true);
 assert.equal(await entry.locator('.awm-compat-wi-mobile-expanded-extra-content [name=keysecondary]').isVisible(),false);
 const extra=entry.getByText('更多设置',{exact:true});if(mobile)await extra.tap();else await extra.click();
 assert.equal(await entry.locator('.awm-compat-wi-mobile-expanded-extra-content [name=keysecondary]').isVisible(),true);
 assert.equal(await entry.locator('.awm-compat-wi-mobile-expanded-extra-content [name=group]').isVisible(),true);
 assert.equal(await entry.locator('.awm-compat-wi-mobile-expanded-extra-content [name=excludeRecursion]').isVisible(),true);
 await entry.locator('[name=depth]').fill('6');
 assert.equal(await page.evaluate(()=>worldFixture.updates),1,'original depth listener still works');
 await openEntry.click();await extra.waitFor({state:'hidden'});
 await openEntry.click();
 await page.setViewportSize({width:1300,height:850});
 await grid.waitFor({state:'detached'});
 assert.equal(await page.locator('.awm-compat-wi-popup-header').count(),0);
 assert.equal(await entry.locator('textarea[name=content]').getAttribute('rows'),'8');
 const originalMarkup=await page.evaluate(()=>({
  header:worldFixture.headerHTML,edit:worldFixture.editHTML,
  restoredHeader:worldFixture.entry.querySelector('.inline-drawer-header').innerHTML,
  restoredEdit:worldFixture.entry.querySelector('.world_entry_edit').innerHTML,
 }));
 const structure=html=>html.replace(/inline-drawer-icon[^"]*/g,'inline-drawer-icon').replace(/ class=""/g,'').replace(/>\s+</g,'><').trim();
 assert.equal(structure(originalMarkup.restoredHeader),structure(originalMarkup.header),'desktop header restores in its original order');
 assert.equal(structure(originalMarkup.restoredEdit),structure(originalMarkup.edit),'desktop editor restores in its original order');
 assert.equal(await page.evaluate(()=>worldFixture.depth===worldFixture.entry.querySelector('[name=depth]')&&worldFixture.depth.value==='6'),true,'current native node and edit survive rotation');
 if(mobile){
  await page.setViewportSize({width:390,height:850});await grid.waitFor();
  await openEntry.tap();
  await page.evaluate(()=>worldFixture.entry.querySelector('.inline-drawer-outlet').replaceChildren());
  await openEntry.tap();await extra.waitFor();
  assert.equal(await extra.count(),1,'layout reapplies when SillyTavern discards and recreates the entry editor');
  await page.evaluate(()=>worldFixture.entry.insertAdjacentHTML('afterend',worldFixture.mobileEntry.replace('uid="1"','uid="2"')));
  await page.locator('#world_popup_entries_list > [uid="2"] .awm-compat-wi-mobile-header-grid').waitFor();
  assert.equal(await entry.locator('.awm-compat-wi-mobile-header-grid').count(),1,'entry change does not duplicate layout');
  await page.evaluate(()=>{cfg.worldInfoMobileLayoutEnabled=false;api.refreshNativeWorldbookTools();});
  await grid.waitFor({state:'detached'});
  assert.equal(await page.locator('.awm-compat-wi-global-selector-display').count(),0);
  assert.equal(await page.locator('.awm-compat-wi-search-replace-panel').count(),1);
  await page.evaluate(()=>{cfg.worldInfoMobileLayoutEnabled=true;api.refreshNativeWorldbookTools();});
  await grid.waitFor();
  if(vuePath){
   await page.evaluate(()=>jQuery('#world_info_pagination').pagination({dataSource:[3],callback(page){
    const list=jQuery('#world_popup_entries_list');
    list.empty().append(jQuery(worldFixture.mobileEntry.replace('uid="1"','uid="'+page[0]+'"')));
   }}));
   await page.locator('#world_popup_entries_list [uid="3"] .awm-compat-wi-mobile-header-grid').waitFor();
   assert.equal(await page.locator('#world_popup_entries_list [uid="1"]').count(),0);
  }
 }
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
 assert.equal(await page.locator('.awm-compat-wi-search-replace-panel').count(),1,'Fish search/replace remains independently available with BaiBai installed');
 assert.equal(await page.locator('.awm-compat-wi-mobile-header-grid,.awm-compat-wi-popup-header').count(),0,'mobile layout yields and restores original nodes when the external extension owns it');
 assert.equal(await page.locator('#wbo-manager-overlay,#wbo-wand-entry,.awm-compat-wi-global-selector-dropdown').count(),0);
 assert.deepEqual(await page.evaluate(()=>[ext.awmCompatToolkit.worldbookOrganizerEnabled,ext.awmCompatToolkit.worldInfoListOptimizationEnabled]),[undefined,undefined]);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS: '+(mobile?'mobile touch':'desktop')+' native worldbook layout, entry editor, viewport restoration, owner notes, direct edit/×, cache invalidation, search/replace and external coexistence');
 }
 }finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

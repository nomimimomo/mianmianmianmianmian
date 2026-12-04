const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=path.resolve(__dirname,'../..');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 const page=await browser.newPage({viewport:{width:1300,height:850}}),errors=[];let characterReads=0;page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://wbo.test/**',async route=>{
  const name=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(name==='/scripts/world-info.js')body="export const world_names=['甲世界书','乙世界书','User书','普通书'];export const world_info={charLore:[]};export const selected_world_info=[];";
  else if(name==='/scripts/power-user.js')body='export const power_user=window.ctx.powerUserSettings;';
  else if(name.startsWith('/tools-src/')||name.startsWith('/vendor/')){body=fs.readFileSync(repo+name);type=name.endsWith('.css')?'text/css':name.endsWith('.js')?'text/javascript':'image/png';}
  else if(name==='/api/settings/get')body='{}',type='application/json';
  else if(name==='/api/characters/get'){characterReads++;body=JSON.stringify({avatar:'b.png',name:'乙角色',data:{extensions:{world:'乙世界书'}}});type='application/json';}
  else{body='<style>body{margin:0;color:#222}#fish{position:fixed;z-index:99999;inset:25px;background:#f4f3f1;display:flex;flex-direction:column}#host{height:100%;min-height:0;display:flex;flex:1}</style><div id="extensionsMenu"></div><div id="fish"><div id="host"></div></div>';type='text/html; charset=utf-8';}
  await route.fulfill({body,contentType:type});
 });
 await page.goto('http://wbo.test/');
 await page.evaluate(()=>{window.saves=0;window.events=new Map();window.ctx={extensionSettings:{worldbook_organizer:{hasDoneInitialAutoScan:true,showCharBooks:true,globalHiddenGroupIds:[],editorHiddenGroupIds:[]}},characters:[{avatar:'a.png',name:'甲角色',data:{extensions:{world:'甲世界书'}}},{avatar:'b.png',name:'乙角色',shallow:true}],characterId:0,powerUserSettings:{personas:{u:'User名字'},persona_descriptions:{u:{lorebook:'User书'}}},getWorldInfoNames:()=>['甲世界书','乙世界书','User书','普通书'],saveSettingsDebounced:()=>saves++,eventTypes:{APP_READY:'ready'},eventSource:{on:(key,handler)=>{if(!events.has(key))events.set(key,new Set());events.get(key).add(handler);},once:(key,handler)=>{if(!events.has(key))events.set(key,new Set());events.get(key).add(handler);},removeListener:(key,handler)=>events.get(key)?.delete(handler)}};window.SillyTavern={getContext:()=>ctx};});
 await page.evaluate(async()=>{window.adapter=await import('/tools-src/worldbook-organizer.js');window.reopen=0;window.__awmOpenWorldbookPage=()=>reopen++;adapter.mountWorldbookOrganizer(document.getElementById('host'));await adapter.applyWorldbookOrganizer(true);});
 await page.waitForSelector('#host #wbo-manager-overlay');
 assert.equal(await page.locator('#wbo-wand-entry').count(),0);assert.equal(await page.locator('#wbo-manager-overlay').count(),1);
 assert.equal(await page.locator('#wbo-manager-overlay').evaluate(el=>getComputedStyle(el).position),'relative');
 assert.equal(await page.locator('#wbo-manager-overlay .wbo-modal-close').isVisible(),false);assert.equal(await page.locator('#wbo-manager-overlay .wbo-resize-edge').count(),0);
 assert.ok(await page.locator('#host').textContent().then(text=>text.includes('世界书管理')));
 // Missing shallow data for a non-current character is filled automatically once.
 await page.waitForFunction(()=>ctx.extensionSettings.worldbook_organizer.cachedCharBindings['b.png']?.scanned===true,{timeout:7000});assert.equal(characterReads,1);assert.equal(await page.evaluate(()=>ctx.characters[1].shallow),true,'cache lookup must not unshallow full cards into host memory');
 // Every owner is indexed, including the non-current character and all personas.
 await page.locator('#wbo-mgr-search-input').fill('乙角色');await page.waitForTimeout(130);assert.ok((await page.locator('#wbo-mgr-groups-list').textContent()).includes('乙世界书'),JSON.stringify(await page.evaluate(()=>({text:document.getElementById('wbo-mgr-groups-list').textContent,settings:ctx.extensionSettings.worldbook_organizer}))));
 await page.locator('#wbo-mgr-search-input').fill('User名字');await page.waitForTimeout(130);assert.ok((await page.locator('#wbo-mgr-groups-list').textContent()).includes('User书'));
 await page.locator('#wbo-mgr-search-input').fill('');await page.waitForTimeout(130);
 await page.locator('#wbo-manager-overlay [data-action=open-settings-modal]').click();await page.waitForSelector('#wbo-submodal-overlay');
 assert.ok(await page.locator('#wbo-submodal-overlay').evaluate(el=>parseInt(getComputedStyle(el).zIndex)>99999),'child dialogs must be above fish');
 await page.evaluate(()=>adapter.parkWorldbookOrganizer());assert.equal(await page.locator('#awm-worldbook-parking #wbo-manager-overlay').count(),1);assert.equal(await page.locator('#wbo-manager-overlay').isVisible(),false);assert.equal(await page.locator('#wbo-submodal-overlay').count(),0);
 await page.evaluate(()=>{document.getElementById('host').remove();const next=document.createElement('div');next.id='host';next.style.cssText='height:100%;min-height:0;display:flex;flex:1';document.getElementById('fish').append(next);adapter.mountWorldbookOrganizer(next);});assert.equal(await page.locator('#host #wbo-manager-overlay').count(),1);assert.equal(characterReads,1,'reopening uses binding cache instead of rescanning all cards');
 await page.evaluate(()=>adapter.applyWorldbookOrganizer(false));assert.equal(await page.locator('#wbo-manager-overlay').count(),0);assert.equal(await page.locator('#awm-worldbook-parking').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS: full embedded worldbook manager, no duplicate wand/window controls, all role/persona search, child dialog stacking, park/remount, deterministic disable');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

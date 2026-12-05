const fs=require('fs'),assert=require('assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=require('path').resolve(__dirname,'../..');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://settings.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);let body;
 if(name==='script.js')body='export const chat=[];export const eventSource={on(){}};export const event_types={};export const getCurrentChatId=()=>"a";export const showMoreMessages=async()=>{};export const getFirstDisplayedMessageId=()=>0;';
 else if(name==='scripts/slash-commands.js')body='export const executeSlashCommandsWithOptions=async()=>{};';
 else if(name==='chat-tools.js')body=fs.readFileSync(repo+'/tools-src/chat-tools.js','utf8');
 else if(name==='selection-actions.js')body=fs.readFileSync(repo+'/tools-src/selection-actions.js','utf8');
 else body='<div id="extensions_settings"></div><div id="awm-panel-v03"><main id="awmMain"></main></div>';
 await route.fulfill({body,contentType:name.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'});});
 await page.goto('http://settings.test/');await page.addStyleTag({content:fs.readFileSync(repo+'/settings.css','utf8')});
 await page.evaluate(html=>document.querySelector('#extensions_settings').innerHTML='<div id="awm-extension-settings">'+html+'</div>',fs.readFileSync(repo+'/settings.html','utf8'));
 await page.evaluate(async()=>{const tools=await import('/chat-tools.js');window.settings={showModelInChat:true};window.saves=0;tools.startChatTools(settings,()=>saves++);});
 const source=fs.readFileSync(repo+'/index.js','utf8');const render=source.slice(source.indexOf('    function renderPanelSettings(main)'),source.indexOf('    // BEGIN V9.7 isolated backup cleaner.'));
 await page.evaluate(code=>{const root=document,hostWindow=window;const awmLayoutBindSettings=()=>{},bindDataSettings=()=>{},mmBackupBind=()=>{};eval(code+';window.renderSettings=()=>renderPanelSettings(document.getElementById("awmMain"));');renderSettings();},render);
 await page.waitForFunction(()=>document.querySelector('#awmMain [data-awm-extra-setting=showModelInChat]').checked);
 assert.equal(await page.locator('#extensions_settings [data-awm-extra-setting]').count(),1);
 assert.equal(await page.locator('#awmInlineEditEnabled').evaluate(el=>el.closest('.awm-feature-position-row').nextElementSibling.querySelector('input').id),'awmMaskEnabled');
 assert.equal(await page.locator('#awmMaskEnabled').evaluate(el=>el.closest('section').nextElementSibling.getAttribute('aria-label')),'悬浮按钮');
 assert.equal(await page.locator('#awmMain [data-awm-extra-setting="worldbookOrganizerEnabled"],#awmMain [data-awm-extra-setting="worldInfoListOptimizationEnabled"]').count(),0);
 assert.equal(await page.locator('#awmMain [data-awm-extra-setting="maskHelperEnabled"]').count(),0);
 assert.equal(await page.locator('#awmMain [data-awm-extra-setting]').count(),12);
 const mask=page.locator('#awmMaskEnabled');await mask.check();assert.equal(await page.evaluate(()=>settings.maskHelperEnabled),true);await page.evaluate(()=>renderSettings());assert.equal(await mask.isChecked(),true);
 assert.ok(!source.includes('data-page="worldbook"'),'worldbook page removed');
 assert.ok(!source.includes('data-page="mask"'),'mask page removed');
 const home=page.locator('#awmMain [data-awm-extra-setting="homeChatGroupingEnabled"]');
 assert.equal(await home.locator('xpath=ancestor::section').locator('h3').textContent(),'聊天与首页');
 assert.equal(await home.locator('xpath=ancestor::section').locator('input').first().getAttribute('data-awm-extra-setting'),'homeChatGroupingEnabled');
 for(const key of ['homeChatGroupingEnabled','greetingManagerEnabled']){const field=page.locator('#awmMain [data-awm-extra-setting="'+key+'"]');await field.check();assert.equal(await page.evaluate(key=>settings[key],key),true);await page.evaluate(()=>renderSettings());assert.equal(await page.locator('#awmMain [data-awm-extra-setting="'+key+'"]').isChecked(),true);}
 for(const [width,height,two]of [[1000,600,true],[360,800,false],[600,400,false],[1000,1200,false]]){
  await page.setViewportSize({width,height});
  const primary=await page.locator('#awmMain>.awm-settings-primary').boundingBox(),tools=await page.locator('#awmMain>.awm-extra-tools-settings').boundingBox();
  if(two){assert.ok(tools.x>=primary.x+primary.width);assert.ok(Math.abs(tools.y-primary.y)<2);}else assert.ok(tools.y>=primary.y+primary.height);
  assert.ok(await page.locator('#awmMain').evaluate(el=>el.scrollWidth<=el.clientWidth));
 }
 await page.locator('[data-awm-extra-setting="showModelInChat"]').uncheck();assert.equal(await page.evaluate(()=>settings.showModelInChat),false);
 await page.evaluate(()=>renderSettings());await page.waitForFunction(()=>document.querySelector('#awmMain [data-awm-extra-setting="showModelInChat"]').checked===false);
 assert.equal(await page.locator('#awmMain [data-awm-extra-setting]').count(),12);assert.deepEqual(errors,[]);
 console.log('PASS: mask switch follows body editor before launcher; no worldbook page/management/layout controls; home and greeting switches persist; responsive settings retain no overflow');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});

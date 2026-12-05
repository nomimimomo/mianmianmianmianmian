const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=process.env.AWM_REPO||path.resolve(__dirname,'../..');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:800},hasTouch:true}),errors=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('http://selection.test/**',async route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname.startsWith('/tools-src/'))return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(repo+pathname,'utf8')});
   await route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    *{box-sizing:border-box}body{margin:0;font:16px sans-serif;background:#eee;color:#333}#chat{padding:130px 14px 0;width:100%}.mes_text{line-height:1.8}button{font:inherit}.source{position:fixed;display:none;padding:12px;background:#fff;box-shadow:0 3px 12px #888}.source.show{display:flex}.source[hidden]{display:none}#awmInlineSelection{display:block}#pk-layer{position:fixed;inset:0;pointer-events:none}#pk-layer>*{pointer-events:auto}#outside{position:fixed;bottom:0;left:0}
   </style><div id="chat"><div class="mes" mesid="0"><div class="mes_text"><p>江君在看着选中的正文，原段落保持不变。</p><p>第二段正文 <em>保留原美化</em>。</p></div></div></div>
   <i id="fish-before"></i><div id="awmInlineSelection" class="source" data-selection-toolbar="dock" data-selection-enabled="true" hidden><button type="button" data-fish data-selection-action="edit">编辑选中文字</button></div><i id="fish-after"></i>
   <i id="be-before"></i><div id="be-float-bar" class="source"><button type="button" data-be="copy" data-act="excerpt">书摘</button><button type="button" data-be="quote" data-act="thought">想法</button></div><i id="be-after"></i>
   <div id="pk-layer"><i id="repo-before"></i><div id="pk-repo-selection" class="source"><button type="button" data-repo="copy" data-repo-action="collect">收藏</button><button type="button" data-repo="translate" data-repo-action="beautify">美化</button><button type="button" data-repo="disabled" disabled>禁用操作</button><button type="button" data-repo="hidden" hidden>隐藏操作</button></div><i id="repo-after"></i><i id="snip-before"></i><div id="pk-snip-action-menu" class="source"><button type="button" data-snip="save" data-snip-action="collect">收录片段</button><button type="button" data-snip="cancel">取消收录</button></div><i id="snip-after"></i></div><button id="outside">外部控件</button><div data-awm-extra-tools-slot></div>`});
  });
  await page.goto('http://selection.test/');
  await page.evaluate(async()=>{
   const handlers=new Map();window.ctx={characterId:0,chatId:'test-a',chat:[{mes:document.querySelector('.mes_text').textContent,swipe_id:0}],eventTypes:{CHAT_CHANGED:'changed',EXTENSION_SETTINGS_LOADED:'extensions'},extensionSettings:{disabledExtensions:[]},eventSource:{on:(type,fn)=>{if(!handlers.has(type))handlers.set(type,new Set());handlers.get(type).add(fn);},removeListener:(type,fn)=>handlers.get(type)?.delete(fn)}};
   window.SillyTavern={getContext:()=>ctx};window.emit=type=>{for(const fn of handlers.get(type)||[])fn();};
   window.originalNodes=Object.fromEntries(['awmInlineSelection','pk-repo-selection','be-float-bar','pk-snip-action-menu'].map(id=>[id,document.getElementById(id)]));
   window.bodyBefore=document.querySelector('#chat').innerHTML;window.calls=[];window.fishEnabled=true;window.repoOutside=0;
   let repoSelected='',beSelected='',snipSelected='',lastTouch=0;const lastRepo=new Map();
   function selection(){const s=getSelection();return s&&s.rangeCount&&!s.isCollapsed?s.toString():'';}
   function log(source,action,event,privateText){calls.push({source,action,type:event.type,trusted:event.isTrusted,text:selection(),privateText});if(source==='repo'&&action==='custom'){const field=document.createElement('input');field.id='original-custom-popup';field.setAttribute('aria-label','原插件自定义输入');document.body.append(field);field.focus({preventScroll:true});}}
   window.bindRepo=node=>{
    node.addEventListener('pointerdown',event=>{
     const button=event.target.closest('button[data-repo]');if(!button||button.disabled||button.hidden)return;event.preventDefault();
     const key=button.dataset.repo+'|'+repoSelected,now=Date.now();if(now-(lastRepo.get(key)||0)<800)return;lastRepo.set(key,now);
     if(repoSelected)log('repo',button.dataset.repo,event,repoSelected);
    });
    // This original plugin also has a click fallback; its own 800ms guard must
    // continue preventing duplicate execution after the shared toolbar move.
    node.addEventListener('click',event=>{
     const button=event.target.closest('button[data-repo]');if(!button||button.disabled||button.hidden)return;
     const key=button.dataset.repo+'|'+repoSelected,now=Date.now();if(now-(lastRepo.get(key)||0)<800)return;lastRepo.set(key,now);if(repoSelected)log('repo',button.dataset.repo,event,repoSelected);
    });
   };bindRepo(originalNodes['pk-repo-selection']);
   document.addEventListener('pointerdown',event=>{if(!event.target.closest('#pk-repo-selection')){repoSelected='';originalNodes['pk-repo-selection'].classList.remove('show');repoOutside++;}});
   const be=originalNodes['be-float-bar'];
   for(const type of ['touchend','click'])be.addEventListener(type,event=>{
    const button=event.target.closest('[data-be]');if(!button||button.disabled)return;
    if(event.type==='touchend'){lastTouch=Date.now();event.preventDefault();}else if(Date.now()-lastTouch<450)return;
    if(beSelected)log('be',button.dataset.be,event,beSelected);
   },{passive:false});
   originalNodes.awmInlineSelection.querySelector('button').addEventListener('pointerdown',event=>event.preventDefault());
   originalNodes.awmInlineSelection.querySelector('button').onclick=event=>log('fish','edit',event,selection());
   originalNodes['pk-snip-action-menu'].onclick=event=>{const button=event.target.closest('[data-snip]');if(button)log('snip',button.dataset.snip,event,snipSelected);};
   document.addEventListener('selectionchange',()=>{
    const text=selection();if(!text)return;beSelected=text;document.getElementById('be-float-bar')?.classList.add('show');
    const inChat=getSelection().anchorNode?.parentElement?.closest('#chat .mes_text');
    if(!inChat){repoSelected='';snipSelected='';document.getElementById('pk-repo-selection')?.classList.remove('show');document.getElementById('pk-snip-action-menu')?.classList.remove('show');originalNodes.awmInlineSelection.hidden=true;return;}
    repoSelected=text;snipSelected=text;document.getElementById('pk-repo-selection')?.classList.add('show');document.getElementById('pk-snip-action-menu')?.classList.add('show');originalNodes.awmInlineSelection.hidden=!fishEnabled;
   });
   window.selectText=()=>{document.querySelector('.mes_text').dispatchEvent(new Event('selectstart',{bubbles:true}));const node=document.querySelector('.mes_text p').firstChild,range=document.createRange(),offset=node.textContent.indexOf('选中的正文');range.setStart(node,offset);range.setEnd(node,offset+'选中的正文'.length);const s=getSelection();s.removeAllRanges();s.addRange(range);document.dispatchEvent(new Event('selectionchange'));};
   window.module=await import('/tools-src/selection-toolbar.js');const {createSelectionPaint}=await import('/tools-src/selection-paint.js');
   const {bindSelectionSettings}=await import('/tools-src/selection-actions.js');window.settings={selectionToolbarActions:{thought:false}};window.bindSelectionSettings=bindSelectionSettings;window.saveSelection=()=>window.savedActions=structuredClone(settings.selectionToolbarActions);
   bindSelectionSettings(settings,saveSelection);window.paint=createSelectionPaint();window.dispose=module.startSelectionToolbar({document,window,paint,settings});
  });
  const select=async()=>{await page.evaluate(()=>selectText());await page.waitForFunction(()=>!document.getElementById('awmSelectionToolbar').hidden);};
  await select();
  assert.equal(await page.locator('#awmSelectionToolbar').count(),1);
  assert.deepEqual(await page.locator('#awmSelectionToolbar button:visible').allTextContents(),['编辑选中文字','书摘','收藏','美化','禁用操作','收录片段','取消收录']);
  const control=name=>page.getByRole('checkbox',{name,exact:true});
  assert.equal(await control('其他插件自定义操作').count(),0);
  assert.equal(await control('隐藏操作').count(),0,'action hidden by its provider is not offered');
  assert.equal(await control('想法').isChecked(),false,'persisted legacy command value is migrated from its actual button');
  for(const option of ['编辑选中文字','书摘','收藏','美化','禁用操作','收录片段','取消收录'])await control(option).uncheck();
  await page.evaluate(()=>selectText());
  await page.waitForFunction(()=>document.getElementById('awmSelectionToolbar').hidden);
  await control('收藏').check();
  await select();
  assert.deepEqual(await page.locator('#awmSelectionToolbar button:visible').allTextContents(),['收藏'],'same command from different origins is individually configurable');
  await page.evaluate(()=>{
   const slot=document.querySelector('[data-awm-extra-tools-slot]');slot.replaceChildren();
   bindSelectionSettings({selectionToolbarActions:savedActions},saveSelection);
  });
  assert.equal(await control('收藏').isChecked(),true);
  assert.equal(await control('编辑选中文字').isChecked(),false);
  await page.evaluate(()=>{document.querySelector('[data-awm-extra-tools-slot]').replaceChildren();bindSelectionSettings(settings,saveSelection);});
  for(const option of ['编辑选中文字','书摘','美化','想法','禁用操作','收录片段','取消收录'])await control(option).check();
  await select();
  assert.ok(await page.evaluate(()=>Object.entries(originalNodes).every(([id,node])=>document.getElementById(id)===node&&node.parentElement.classList.contains('awm-selection-slot')&&node.closest('#awmSelectionToolbar'))),'move the actual plugin roots without copying or wrapping their buttons');
  await page.locator('[data-repo="copy"]').click();await page.locator('[data-repo="copy"]').click();
  assert.deepEqual(await page.evaluate(()=>calls.filter(c=>c.source==='repo'&&c.action==='copy').map(c=>[c.type,c.trusted,c.text,c.privateText])),[['pointerdown',true,'选中的正文','选中的正文']],'original document outside guard and delegated root handler preserve private text; pointerdown+click executes once');
  await page.locator('[data-repo="translate"]').click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='translate').length),1,'different original actions still work within the 800ms guard');
  assert.ok(await page.locator('[data-repo="disabled"]').isDisabled());assert.ok(await page.locator('[data-repo="hidden"]').isHidden());
  await page.evaluate(()=>{const root=document.getElementById('pk-repo-selection');root.querySelector('[data-repo="translate"]').textContent='自定义翻译';root.querySelector('[data-repo="translate"]').title='用户自定义提示';const button=document.createElement('button');button.dataset.repo='custom';button.textContent='自定义操作';root.append(button);});
  await page.getByRole('button',{name:'自定义操作',exact:true}).click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='custom').length),1);assert.equal(await page.evaluate(()=>document.activeElement.id),'original-custom-popup','original action keeps its own explicit popup focus');assert.equal(await page.getByRole('button',{name:'自定义翻译',exact:true}).getAttribute('title'),'用户自定义提示');
  assert.equal(await control('自定义操作').isChecked(),true);
  assert.equal(await control('美化').count(),0);
  assert.equal(await control('自定义翻译').isChecked(),true);
  // A newly installed provider has no identifier the fish source knows. It
  // appears after the native selection and delegates from its outer parent.
  await select();
  await page.evaluate(()=>{
   document.getElementById('original-custom-popup').remove();
   const host=document.createElement('section');host.dataset.extensionId='third-party/new-fixture';
   host.innerHTML='<section role="toolbar" aria-label="新插件" id="new-provider" style="position:fixed;top:238px;left:28px;background:white;z-index:12"><span role="button" tabindex="0" data-command="bookmark" aria-label="制作锚点">⚓</span><button type="button" data-command="sound">读出文字</button></section>';
   host.addEventListener('click',e=>{if(e.target.closest('[data-command]'))calls.push({source:'other',action:e.target.closest('[data-command]').dataset.command,trusted:e.isTrusted});});
   document.body.append(host);window.otherHost=host;
  });
  await control('制作锚点').waitFor();
  assert.equal(await control('读出文字').isChecked(),true);
  await page.getByRole('button',{name:'制作锚点',exact:true}).click();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='other'&&c.action==='bookmark'&&c.trusted).length),1);
  assert.equal(await page.evaluate(()=>document.getElementById('new-provider').parentElement===otherHost),true,'unknown providers are never moved away from their ancestor delegates');
  await control('制作锚点').uncheck();
  await page.getByRole('button',{name:'制作锚点',exact:true}).waitFor({state:'hidden'});
  assert.equal(await page.getByRole('button',{name:'读出文字',exact:true}).isVisible(),true);
  await page.evaluate(()=>{ctx.extensionSettings.disabledExtensions=['third-party/new-fixture'];emit('extensions');});
  await control('读出文字').waitFor({state:'detached'});
  await page.evaluate(()=>{ctx.extensionSettings.disabledExtensions=[];emit('extensions');});
  await control('制作锚点').waitFor();
  assert.equal(await control('制作锚点').isChecked(),false,'returning providers retain saved preferences');
  await page.evaluate(()=>otherHost.remove());
  await control('制作锚点').waitFor({state:'detached'});
  await select();await page.locator('[data-be="copy"]').click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='be'&&c.action==='copy').length),1);assert.equal(await page.evaluate(()=>calls.find(c=>c.source==='be').text),'选中的正文');
  await select();await page.locator('[data-be="quote"]').tap();assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='be'&&c.action==='quote').length),1,'original touchend with its compatibility click guard executes once');
  await select();await page.locator('[data-snip="save"]').click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='snip'&&c.action==='save').length),1);
  await select();await page.locator('[data-fish]').click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='fish').length),1);
  await select();await page.evaluate(()=>{fishEnabled=false;originalNodes.awmInlineSelection.dataset.selectionEnabled='false';originalNodes.awmInlineSelection.hidden=true;});await control('编辑选中文字').waitFor({state:'detached'});assert.ok(await page.locator('[data-fish]').isHidden());assert.ok(await page.locator('[data-be="copy"]').isVisible(),'disabling the fish editing action does not hide external functionality');assert.equal(await page.locator('#awmSelectionToolbar').getAttribute('hidden'),null);
  await page.setViewportSize({width:320,height:640});await page.waitForTimeout(60);
  assert.ok(await page.evaluate(()=>{const r=document.getElementById('awmSelectionToolbar').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&document.documentElement.scrollWidth<=innerWidth;}),'one toolbar remains inside a narrow viewport');
  // The original book-excerpt reader is an independent non-chat surface. Its
  // original root/closure must be released, remain clickable, and dock back later.
  await page.evaluate(()=>{
   const reader=document.createElement('section');reader.id='original-book-reader';reader.style.cssText='position:fixed;top:8px;left:8px;right:8px;background:white;padding:8px';reader.innerHTML='<p>书摘阅读器中的独立选区</p>';document.body.append(reader);window.readerBefore=reader.innerHTML;
   const node=reader.querySelector('p').firstChild,range=document.createRange();range.selectNodeContents(node);getSelection().removeAllRanges();getSelection().addRange(range);document.dispatchEvent(new Event('selectionchange'));
   originalNodes['be-float-bar'].style.left='8px';originalNodes['be-float-bar'].style.top='88px';window.readerCallsBefore=calls.filter(c=>c.source==='be'&&c.action==='copy').length;
  });
  await page.waitForFunction(()=>document.getElementById('be-float-bar')===originalNodes['be-float-bar']&&!originalNodes['be-float-bar'].closest('#awmSelectionToolbar')&&document.getElementById('be-before').nextElementSibling===originalNodes['be-float-bar']);
  assert.ok(await page.locator('[data-be="copy"]').isVisible(),'non-chat reader keeps the original standalone book-excerpt actions');
  await page.waitForTimeout(470); // Respect the original plugin touch/click cooldown.
  await page.locator('[data-be="copy"]').click();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='be'&&c.action==='copy').length-readerCallsBefore),1,'reader invokes the same original book-excerpt handler exactly once');
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.source==='be'&&c.action==='copy').at(-1).privateText),'书摘阅读器中的独立选区');
  await select();await page.waitForFunction(()=>originalNodes['be-float-bar'].closest('#awmSelectionToolbar'));
  assert.ok(await page.evaluate(()=>document.getElementById('be-float-bar')===originalNodes['be-float-bar']),'returning to chat docks the same book-excerpt root');
  assert.equal(await page.locator('#original-book-reader').innerHTML(),await page.evaluate(()=>readerBefore),'reader content remains unchanged after returning to chat');
  // Rebuild a plugin-owned root. Never reinsert its removed old node during mount
  // or dispose, and preserve the replacement root's independently bound handler.
  await page.evaluate(()=>{window.removedRepo=originalNodes['pk-repo-selection'];removedRepo.remove();const replacement=document.createElement('div');replacement.id='pk-repo-selection';replacement.className='source show';replacement.innerHTML='<button data-repo="rebuilt">重建按钮</button>';document.querySelector('#repo-after').before(replacement);window.rebuiltRepo=replacement;bindRepo(replacement);});
  await page.waitForFunction(()=>document.getElementById('pk-repo-selection')===window.rebuiltRepo&&rebuiltRepo.parentElement.classList.contains('awm-selection-slot')&&rebuiltRepo.closest('#awmSelectionToolbar'));await select();await page.getByRole('button',{name:'重建按钮',exact:true}).click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='rebuilt').length),1);assert.equal(await page.evaluate(()=>removedRepo.isConnected),false);
  // Existing DOM ranges are not evidence of a new chat or swipe. Once invalidated,
  // pressing a remaining action must not restore/reuse the previous chat's range.
  await select();await page.evaluate(()=>{ctx.chatId='test-b';ctx.chat=[{mes:'different chat',swipe_id:0}];emit('changed');});await page.waitForTimeout(60);assert.ok(await page.locator('#awmSelectionToolbar').isHidden(),'chat switch invalidates old live DOM selection too');
  await page.evaluate(()=>{getSelection().removeAllRanges();document.dispatchEvent(new Event('selectionchange'));});await select();
  await page.evaluate(()=>{ctx.chat[0].swipe_id=1;window.dispatchEvent(new Event('resize'));});await page.waitForTimeout(60);assert.ok(await page.locator('#awmSelectionToolbar').isHidden(),'swipe change invalidates an otherwise connected old range');
  await page.evaluate(()=>{getSelection().removeAllRanges();document.dispatchEvent(new Event('selectionchange'));});await select();
  await page.locator('#outside').click();await page.waitForTimeout(40);assert.ok(await page.locator('#awmSelectionToolbar').isHidden(),'outside action dismisses selection state');
  await page.evaluate(()=>dispose());
  assert.equal(await page.locator('#awmSelectionToolbar').count(),0);assert.equal(await page.locator('#awm-selection-toolbar-style').count(),0);
  assert.ok(await page.evaluate(()=>document.getElementById('awmInlineSelection')===originalNodes.awmInlineSelection&&document.getElementById('be-float-bar')===originalNodes['be-float-bar']&&document.getElementById('pk-snip-action-menu')===originalNodes['pk-snip-action-menu']&&document.getElementById('pk-repo-selection')===rebuiltRepo&&!removedRepo.isConnected));
  assert.ok(await page.evaluate(()=>document.getElementById('fish-before').nextElementSibling===originalNodes.awmInlineSelection&&originalNodes.awmInlineSelection.nextElementSibling.id==='fish-after'&&document.getElementById('be-before').nextElementSibling===originalNodes['be-float-bar']&&document.getElementById('repo-before').nextElementSibling===rebuiltRepo&&rebuiltRepo.nextElementSibling.id==='repo-after'&&document.getElementById('snip-before').nextElementSibling===originalNodes['pk-snip-action-menu']),'dispose restores original anchor positions');
  assert.equal(await page.evaluate(()=>document.querySelector('#chat').innerHTML),await page.evaluate(()=>bodyBefore),'shared action UI never edits chat body HTML');assert.equal(await page.locator('style[data-awm-selection-paint]').count(),0);assert.equal(await page.locator('#original-book-reader').innerHTML(),await page.evaluate(()=>readerBefore));assert.deepEqual(errors,[]);
  console.log('PASS: shared original roots/handlers; document outside closure; native text selection; original pointer/click and touchend guards; custom/disabled/hidden buttons; independent fish toggle; actual paint module default startup/cleanup; narrow viewport; standalone reader release/click/redock; root rebuild; chat/swipe stale-range invalidation; anchor restore; unchanged chat HTML. Browser fixture only.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

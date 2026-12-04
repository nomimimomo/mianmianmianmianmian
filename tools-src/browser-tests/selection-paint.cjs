const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AWM_PLAYWRIGHT||'playwright');
const repo=process.env.AWM_REPO||path.resolve(__dirname,'../..');
(async()=>{const browser=await chromium.launch({executablePath:process.env.AWM_CHROME||undefined,headless:true});try{
 const context=await browser.newContext({viewport:{width:412,height:820},isMobile:true,hasTouch:true,deviceScaleFactor:2,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'});
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://paint.test/**',route=>{const name=new URL(route.request().url()).pathname;
  return route.fulfill({contentType:name.endsWith('.js')?'text/javascript':'text/html; charset=utf-8',body:name==='/selection-paint.js'?fs.readFileSync(repo+'/tools-src/selection-paint.js','utf8'):`<meta name="viewport" content="width=device-width,initial-scale=1"><style>
  body{color:#554b5b;background:#f4f3f1}#chat .mes_text{font:18px/1.8 sans-serif}
  ::selection{color:#fefefe;background:#ffeedd}
  .mh-mask[data-style=black]{color:transparent;-webkit-text-fill-color:transparent;background:#000}
  .mh-mask[data-style=mosaic]{color:transparent;-webkit-text-fill-color:transparent;background:#888}
  </style><div id="chat"><div class="mes" mesid="0"><div class="mes_text  theme-body" style="color:#554b5b;--theme-token:keep"><p>选择这段正常文字</p><span class="mh-mask" data-style="black">保密甲</span><span class="mh-mask" data-style="mosaic"><em>保密乙</em></span><span class="mh-mask" data-style="emoji">🌸</span></div></div><div class="mes" mesid="1"><div class="mes_text" style="color:#336699"><p>另一楼保持主题</p></div></div></div><p id="outside">聊天之外保持主题</p>`});
 });
 await page.goto('http://paint.test/');
 const original=await page.locator('#chat').innerHTML();
 await page.evaluate(async()=>{
  const {createSelectionPaint}=await import('/selection-paint.js');window.paint=createSelectionPaint({document,window});
  window.body=document.querySelector('.mes_text');window.originalInline=body.getAttribute('style');window.originalClass=body.getAttribute('class');
  window.range=document.createRange();range.selectNodeContents(body.querySelector('p'));window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  window.initialText=getSelection().toString();window.originalNode=body.querySelector('p').firstChild;window.originalStart=range.startContainer;window.originalEnd=range.endContainer;
  paint.set(body);
 });
 assert.deepEqual(await page.evaluate(()=>({touch:navigator.maxTouchPoints>0,selected:getSelection().toString(),sameNode:body.querySelector('p').firstChild===originalNode,rangeStart:range.startContainer===originalStart,rangeEnd:range.endContainer===originalEnd,inline:body.getAttribute('style')===originalInline})),{touch:true,selected:'选择这段正常文字',sameNode:true,rangeStart:true,rangeEnd:true,inline:true});
 const selected=await page.locator('.mes_text p').first().evaluate(el=>{const s=getComputedStyle(el,'::selection');return {color:s.color,background:s.backgroundColor};});
 assert.deepEqual(selected,{color:'rgb(23, 33, 43)',background:'rgb(207, 226, 255)'});
 for(const selector of ['.mes[mesid="1"] p','#outside'])assert.deepEqual(await page.locator(selector).evaluate(el=>({color:getComputedStyle(el,'::selection').color,background:getComputedStyle(el,'::selection').backgroundColor})),{color:'rgb(254, 254, 254)',background:'rgb(255, 238, 221)'});
 for(const selector of ['.mh-mask[data-style=black]','.mh-mask[data-style=mosaic] em']){
  const value=await page.locator(selector).evaluate(el=>({color:getComputedStyle(el,'::selection').color,fill:getComputedStyle(el).webkitTextFillColor,text:el.textContent}));
  assert.equal(value.color,'rgba(0, 0, 0, 0)','selected screenshot masks must stay hidden');assert.equal(value.fill,'rgba(0, 0, 0, 0)','original mask text-fill must remain untouched');
 }
 assert.equal(await page.evaluate(()=>{paint.clear();return body.getAttribute('style')===originalInline&&body.getAttribute('class')===originalClass;}),true);
 assert.equal(await page.locator('#chat').innerHTML(),original,'clear restores identical message markup');
 await page.evaluate(()=>{paint.set(body);body.classList.add('external-new');paint.clear();});assert.equal(await page.locator('.mes_text').first().evaluate(el=>el.classList.contains('external-new')),true,'cleanup preserves another plugin class change');
 await page.evaluate(()=>{paint.set(body);paint.set(document.querySelector('.mes[mesid="1"] .mes_text'));});
 assert.equal(await page.locator('.mes_text').first().evaluate(el=>[...el.classList].some(name=>name.startsWith('awm-selection-paint-'))),false,'changing selected message clears the old scope');
 await page.evaluate(()=>{paint.clear();paint.set(body);body.closest('.mes').remove();paint.clear();});
 assert.equal(await page.evaluate(()=>[...body.classList].some(name=>name.startsWith('awm-selection-paint-'))),false,'detached old chat can be safely restored');
 assert.equal(await page.evaluate(()=>paint.set(document.getElementById('outside'))),false,'no painting outside a chat message');
 await page.evaluate(()=>paint.dispose());assert.equal(await page.locator('style[data-awm-selection-paint]').count(),0);assert.equal(await page.evaluate(()=>paint.set(document.querySelector('.mes_text'))),false);
 assert.deepEqual(errors,[]);
 console.log('PASS: Android Chrome touch fixture, scoped readable selection colors, original text/Range/inline styles intact, black/mosaic masks protected, exact restoration, switching/detached chat cleanup (compatibility fallback, not live Android root-cause verification)');
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});

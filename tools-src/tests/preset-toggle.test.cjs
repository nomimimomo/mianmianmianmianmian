const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert/strict');
const repo=process.argv[2]||path.resolve(__dirname,'../..');
async function load(file,context,mocks){const code=fs.readFileSync(file,'utf8'),mod=new vm.SourceTextModule(code,{context});await mod.link(source=>{const names=new Set(Object.keys(mocks[source]||{}));for(const m of code.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gm))if(m[2]===source)for(const part of m[1].split(','))names.add(part.trim().split(/\s+as\s+/)[0]);return new vm.SyntheticModule([...names],function(){for(const name of names)this.setExport(name,mocks[source]?.[name]??(()=>{}));},{context});});await mod.evaluate();return mod.namespace;}
(async()=>{
 class Element{};class HTMLElement extends Element{};
 const listeners=[],changed=[],rows=[],order={a:{enabled:true},b:{enabled:false}},settings={presetToggleOptimizationEnabled:false};let grouping=true,saves=0,tokens=0;
 const doc={addEventListener:(type,fn,capture)=>listeners.push({type,fn,capture}),querySelector:()=>({querySelectorAll:()=>rows})};
 const context=vm.createContext({console,Element,HTMLElement,document:doc,setTimeout,clearTimeout});
 const row=id=>{const toggle=new Element();toggle.classList={toggle:(name,value)=>changed.push([id,name,value])};const item={dataset:{pmIdentifier:id},classList:toggle.classList,querySelector:()=>toggle};toggle.closest=selector=>selector==='li.completion_prompt_manager_prompt'?item:toggle;rows.push(item);return toggle;};const a=row('a'),mirror=row('a'),b=row('b');
 const state={settings,extensionState:{}};
 const api=await load(path.join(repo,'tools-src/upstream/preset/saveToggle.js'),context,{
  '@sillytavern/scripts/openai':{promptManager:{activeCharacter:{id:1},getPromptOrderEntry:(_,id)=>order[id]}},
  './state.js':state,'./util.js':{isPresetGroupingEnabled:()=>grouping},
  './constants.js':{PRESET_PROMPT_MANAGER_LIST_SELECTOR:'#list',PRESET_TOGGLE_HANDLER_KEY:'toggle',refreshPromptManagerTokensDebounced:()=>tokens++},
  './pendingChanges.js':{updatePresetVuePromptItemEnabled:(id,value)=>changed.push(['model',id,value]),markPresetPromptServiceSettingsSavePending:()=>saves++,markOpenAiPresetSavePending:()=>saves++},
  './vueList.js':{isPresetVuePromptListManagerActive:()=>true},
 });
 api.applyPresetToggleOptimization();api.applyPresetToggleOptimization();assert.equal(listeners.length,1,'one capture handler despite repeated installs');
 const click=target=>{let stopped=0;listeners[0].fn({target,preventDefault(){stopped++},stopPropagation(){stopped++},stopImmediatePropagation(){stopped++}});return stopped;};
 assert.equal(click(a),3);assert.equal(order.a.enabled,false);assert.equal(order.b.enabled,false);assert.equal(saves,2);assert.equal(tokens,1);assert.equal(changed.filter(x=>x[0]==='a'&&x[1]==='fa-toggle-off'&&x[2]===true).length,2,'favorite mirror updates too');
 click(b);assert.equal(order.b.enabled,true);assert.equal(order.a.enabled,false);grouping=false;assert.equal(click(a),0);assert.equal(order.a.enabled,false,'off leaves native toggle untouched');
 const groupingCode=fs.readFileSync(path.join(repo,'tools-src/upstream/preset/vueList.js'),'utf8');
 assert.match(groupingCode,/function applyPresetGrouping\(\)\s*\{[\s\S]*?applyPresetToggleOptimization\(\);[\s\S]*?if \(!isPresetGroupingEnabled\(\)\)/,'grouped entry installs required delegate before mounting Vue');
 console.log('PASS: grouped independent toggle with optimization off, unchanged sibling, favorite mirror, one handler, pending save/token refresh, native fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});

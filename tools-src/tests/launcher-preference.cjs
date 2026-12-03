const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const file=process.argv[2]||path.resolve(__dirname,'../../index.js');
const source=fs.readFileSync(file,'utf8');
const code=source.slice(source.indexOf('    function mmLauncherVisible()'),source.indexOf('    function mmLauncherViewport()'));
function setup(settings={},legacy){
 const storage=new Map();if(legacy!==undefined)storage.set('launcher.visible',legacy);
 const button={hidden:false,style:{}},input={checked:false};let saved;
 const ctx={extensionSettings:settings,saveSettingsDebounced:()=>saved=JSON.parse(JSON.stringify(settings))};
 const context=vm.createContext({MM_LAUNCHER_KEY:'launcher',root:{getElementById:()=>button,querySelectorAll:()=>[input]},hostWindow:{SillyTavern:{getContext:()=>ctx},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},requestAnimationFrame:fn=>fn()},mmLauncherClamp:()=>{}});
 vm.runInContext(code+'\nglobalThis.api={get:mmLauncherVisible,set:mmSetLauncherVisible,sync:mmSyncLauncherVisibility};',context);
 return {api:context.api,button,input,storage,getSaved:()=>saved};
}
const fresh=setup();assert.equal(fresh.api.get(),false);fresh.api.sync();assert.equal(fresh.button.hidden,true);assert.equal(fresh.input.checked,false);assert.equal(fresh.getSaved().awmLauncher.visible,false);
fresh.api.set(true);assert.equal(fresh.button.hidden,false);assert.equal(fresh.input.checked,true);assert.equal(fresh.getSaved().awmLauncher.visible,true);
fresh.api.set(false);assert.equal(fresh.button.hidden,true);assert.equal(fresh.getSaved().awmLauncher.visible,false);
const reload=setup(fresh.getSaved(),'true');assert.equal(reload.api.get(),false,'Tavern preference overrides stale browser cache');reload.api.sync();assert.equal(reload.button.hidden,true);assert.equal(reload.storage.get('launcher.visible'),'false');
const legacy=setup({},'false');legacy.api.sync();assert.equal(legacy.getSaved().awmLauncher.visible,false,'migrate explicit disabled preference');
const enabled=setup({},'true');enabled.api.sync();assert.equal(enabled.getSaved().awmLauncher.visible,true,'preserve explicit enabled preference');
console.log('PASS: launcher default off, real preference save calls, checkbox/visibility sync, reload, server preference over stale browser cache, legacy migration');

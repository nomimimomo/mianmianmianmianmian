const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const sourceRoot=process.argv[2]||path.resolve(__dirname,'..');
async function load(code,context,mocks){
 const module=new vm.SourceTextModule(code,{context});
 await module.link(source=>{
  const values=mocks[source]||{},names=new Set(Object.keys(values));
  for(const match of code.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gm))if(match[2]===source)for(const part of match[1].split(','))names.add(part.trim().split(/\s+as\s+/)[0]);
  return new vm.SyntheticModule([...names],function(){for(const name of names)this.setExport(name,values[name]);},{context});
 });await module.evaluate();return module.namespace;
}
(async()=>{
 const extensions={};let saved;
 const context=vm.createContext({console,document:{body:{}},MutationObserver:class{observe(){}disconnect(){}}});
 const script={saveSettingsDebounced:()=>{saved=JSON.parse(JSON.stringify(extensions));}};
 const code=fs.readFileSync(path.join(sourceRoot,'upstream/features/state.js'),'utf8');
 const state=await load(code,context,{'@sillytavern/scripts/extensions':{extension_settings:extensions},'@sillytavern/script':script});
 const flags=['greetingManagerEnabled','homeChatGroupingEnabled','maskHelperEnabled','worldbookOrganizerEnabled','showModelInChat','historyManagerEnabled','presetGroupingEnabled','presetTokenCountEnabled','regexQuickOperationOptimizationEnabled','messageCompletionScrollToMiddleEnabled','chatListScrollOptimizationEnabled','chatListAutoClearEnabled','chatLossMitigationEnabled','worldInfoListOptimizationEnabled','worldInfoSearchReplaceEnabled'];
 for(const key of flags)assert.equal(state.settings[key],false,'unset feature defaults off: '+key);
 state.settings.showModelInChat=true;state.settings.presetGroupingEnabled=true;state.saveExtensionSettings();
 assert.equal(saved.awmCompatToolkit.showModelInChat,true);
 state.loadExtensionSettings();assert.equal(state.settings.showModelInChat,true,'load must not reset the same settings object');
 extensions.awmCompatToolkit=JSON.parse(JSON.stringify(saved.awmCompatToolkit));state.loadExtensionSettings();assert.equal(state.settings.presetGroupingEnabled,true);
 const fresh=await load(code,vm.createContext({}),{'@sillytavern/scripts/extensions':{extension_settings:JSON.parse(JSON.stringify(saved))},'@sillytavern/script':script});assert.equal(fresh.settings.showModelInChat,true,'persisted after full module reload');
 const events={},calls=[],ui={};let failGreeting=false;const record=key=>()=>calls.push([key,state.settings[key]]);
 const selected=fs.readFileSync(path.join(sourceRoot,'selected.js'),'utf8');
 const ns=await load(selected,context,{
  './upstream/features/state.js':Object.fromEntries(Object.keys(state).map(key=>[key,state[key]])),
  '/script.js':{eventSource:{on:(key,fn)=>events[key]=fn},event_types:{APP_READY:'ready'}},
  './imported-tools.js':{applyGreetingManager:v=>{calls.push(['greetingManagerEnabled',v]);if(failGreeting)throw Error('greeting fixture failure');},applyMaskHelper:v=>calls.push(['maskHelperEnabled',v])},
  './swipe-manager.js':{applySwipeManager:v=>calls.push(['swipeManagerEnabled',v])},
  './home-groups.js':{applyHomeGroups:v=>calls.push(['homeChatGroupingEnabled',v])},
  './worldbook-organizer.js':{applyWorldbookOrganizer:enabled=>calls.push(['worldbookOrganizerEnabled',enabled])},
  './chat-tools.js':{startChatTools:(_,save,apply)=>{ui.started=true;ui.apply=apply;ui.save=save;ui.bind=()=>ui.binds=(ui.binds||0)+1;return ui.bind;}},
  './upstream/preset/state.js':{configurePresetOptimizations:()=>{}},
  './upstream/chat/state.js':{configureChatOptimizations:()=>{}},
  './upstream/worldinfo/state.js':{configureWorldInfoPageOptimization:()=>{}},
  './upstream/preset/vueList.js':{applyPresetGrouping:record('presetGroupingEnabled')},
  './upstream/preset/switchFast.js':{applyPresetSwitchOptimization:record('presetSwitchOptimizationEnabled')},
  './upstream/preset/tokenizer.js':{schedulePromptManagerTokenRefresh:record('presetTokenCountEnabled')},
  './upstream/features/regexQuickOps.js':{applyRegexQuickOperationOptimization:record('regexQuickOperationOptimizationEnabled')},
  './upstream/worldinfo/vueList.js':{applyWorldInfoListOptimization:()=>calls.push(['worldInfoListOptimizationEnabled',state.settings.worldInfoListOptimizationEnabled],['worldInfoSearchReplaceEnabled',state.settings.worldInfoSearchReplaceEnabled])},
  './upstream/chat/chatList.js':{applyFastChatListScrollOptimization:record('chatListScrollOptimizationEnabled'),observeChatManagementPopupCleanup:()=>{calls.push(['chatListAutoClearEnabled',true]);return true;}},
  './upstream/chat/completionScroll.js':{applyMessageCompletionScrollToMiddle:record('messageCompletionScrollToMiddleEnabled')},
  './upstream/features/reloadGuard.js':{installReloadGreetingGuard:record('chatLossMitigationEnabled')},
 });
 assert.ok(ui.started,'UI must bind before APP_READY');assert.equal(context.__awmBindExtraToolsSettings,ui.bind);
 await events.ready();assert.ok(ui.binds);assert.equal(ns.settings.showModelInChat,true);
 for(const key of ['greetingManagerEnabled','homeChatGroupingEnabled','maskHelperEnabled','worldbookOrganizerEnabled','presetGroupingEnabled','regexQuickOperationOptimizationEnabled','worldInfoListOptimizationEnabled','worldInfoSearchReplaceEnabled','messageCompletionScrollToMiddleEnabled','chatListScrollOptimizationEnabled']){
  for(const value of [true,false]){state.settings[key]=value;await ui.apply(key);assert.ok(calls.some(([k,v])=>k===key&&v===value),'live apply '+key+'='+value);}
 }
 let disconnected=0;state.extensionState.chatManagementPopupObserver={disconnect:()=>disconnected++};state.settings.chatListAutoClearEnabled=false;await ui.apply('chatListAutoClearEnabled');assert.equal(disconnected,1);
 state.settings.chatLossMitigationEnabled=true;await ui.apply('chatLossMitigationEnabled');assert.ok(calls.some(([k,v])=>k==='chatLossMitigationEnabled'&&v));
 const callStart=calls.length;failGreeting=true;state.settings.greetingManagerEnabled=true;state.settings.homeChatGroupingEnabled=true;
 await ns.startSelectedTools();assert.match(context.__awmToolErrors.greetingManagerEnabled,/fixture failure/);assert.ok(calls.slice(callStart).some(([key,value])=>key==='homeChatGroupingEnabled'&&value),'a failed greeting must not stop homepage grouping');
 failGreeting=false;await ui.apply('greetingManagerEnabled');assert.equal(context.__awmToolErrors.greetingManagerEnabled,undefined,'successful retry clears error');
 console.log('PASS: isolated startup failure and successful retry; defaults off, real settings persistence, same-object reload, full reload, UI before APP_READY, live enable/disable dispatch, cleanup observer teardown');
})().catch(error=>{console.error(error);process.exitCode=1;});

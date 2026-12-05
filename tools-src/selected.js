import {startSelectionToolbar} from './selection-toolbar.js';
import {createSelectionPaint} from './selection-paint.js';
import './backup-restore.js';
import {applySwipeManager} from './swipe-manager.js';
import {applyGreetingManager,applyMaskHelper} from './imported-tools.js';
import {applyHomeGroups} from './home-groups.js';
import {startNativeWorldbookTools,refreshNativeWorldbookTools} from './worldbook-native.js';
import {settings,extensionState,saveExtensionSettings,loadExtensionSettings} from './upstream/features/state.js';
import {configurePresetOptimizations} from './upstream/preset/state.js';
import {applyPresetSwitchOptimization} from './upstream/preset/switchFast.js';
import {schedulePromptManagerTokenRefresh} from './upstream/preset/tokenizer.js';
import {applyPresetGrouping} from './upstream/preset/vueList.js';
import {getPresetPromptGroupState} from './upstream/preset/groupState.js';
import {applyRegexQuickOperationOptimization} from './upstream/features/regexQuickOps.js';
import {configureWorldInfoPageOptimization} from './upstream/worldinfo/state.js';
import {configureChatOptimizations} from './upstream/chat/state.js';
import {applyFastChatListScrollOptimization,observeChatManagementPopupCleanup} from './upstream/chat/chatList.js';
import {applyMessageCompletionScrollToMiddle} from './upstream/chat/completionScroll.js';
import {installReloadGreetingGuard} from './upstream/features/reloadGuard.js';
settings.presetSwitchOptimizationEnabled=settings.presetGroupingEnabled===true;
settings.tokenizerBulkCountEnabled=false;
const context={settings,extensionState,saveSettings:saveExtensionSettings,logPrefix:'[鱼板面工具]'};
configurePresetOptimizations(context);configureChatOptimizations(context);configureWorldInfoPageOptimization(context);
import {startChatTools} from './chat-tools.js';
import './history-manager.js';
import {eventSource,event_types,settingsReady} from '/script.js';
const isWhiteOwned=()=>Boolean(globalThis.__baiBaiToolkitExtensionInstalled);
let ready=false,queue=Promise.resolve(),popupWatcher=null,appliedGreetingAndSwipes=false;
function ensurePopupCleanup(){
 if(!settings.chatListAutoClearEnabled)return;
 if(observeChatManagementPopupCleanup()||popupWatcher)return;
 popupWatcher=new MutationObserver(()=>{if(observeChatManagementPopupCleanup()){popupWatcher.disconnect();popupWatcher=null;}});
 popupWatcher.observe(document.body,{childList:true,subtree:true});
}
async function applySetting(key){
 if(!ready)return;
 if(key==='greetingManagerEnabled'){
  const enabled=settings.greetingManagerEnabled===true;
  try {
   await applyGreetingManager(enabled);
   await applySwipeManager(enabled);
   appliedGreetingAndSwipes=enabled;
   console.debug('[鱼板面工具] 开场白与重 R 已更新', {enabled});
  } catch (error) {
   const restored=await Promise.allSettled([
    Promise.resolve().then(()=>applyGreetingManager(appliedGreetingAndSwipes)),
    Promise.resolve().then(()=>applySwipeManager(appliedGreetingAndSwipes)),
   ]);
   for(const result of restored)if(result.status==='rejected'){
    console.error('[鱼板面工具] 恢复开场白或重 R 状态失败',result.reason);
   }
   throw error;
  }
  return;
 }
 if(key==='homeChatGroupingEnabled'){applyHomeGroups(settings.homeChatGroupingEnabled===true);return;}
 if(key==='maskHelperEnabled'){await applyMaskHelper(settings.maskHelperEnabled===true);return;}
 if(key==='worldInfoSearchReplaceEnabled'||key==='worldInfoMobileLayoutEnabled'){refreshNativeWorldbookTools();return;}
 if(isWhiteOwned())return;
 const preset=key==='presetGroupingEnabled'||key==='presetTokenCountEnabled';
 if(preset){
  settings.presetSwitchOptimizationEnabled=settings.presetGroupingEnabled===true;
  applyPresetGrouping();applyPresetSwitchOptimization();
  if(settings.presetGroupingEnabled&&settings.presetTokenCountEnabled)schedulePromptManagerTokenRefresh('preset tools toggled');
 }
 if(key==='regexQuickOperationOptimizationEnabled')applyRegexQuickOperationOptimization();
 if(key==='messageCompletionScrollToMiddleEnabled')applyMessageCompletionScrollToMiddle();
 if(key==='chatListScrollOptimizationEnabled')applyFastChatListScrollOptimization();
 if(key==='chatListAutoClearEnabled'){
  if(settings.chatListAutoClearEnabled)ensurePopupCleanup();
  else{popupWatcher?.disconnect();popupWatcher=null;extensionState.chatManagementPopupObserver?.disconnect();extensionState.chatManagementPopupObserver=null;}
 }
 if(key==='chatLossMitigationEnabled'&&settings.chatLossMitigationEnabled)installReloadGreetingGuard();
}
globalThis.__awmToolErrors={};
function applyToolSetting(key){queue=queue.catch(()=>{}).then(async()=>{try{await applySetting(key);delete globalThis.__awmToolErrors[key];}catch(error){globalThis.__awmToolErrors[key]=error.message||String(error);throw error;}finally{bindExtraToolsSettings();}});return queue;}
export const bindExtraToolsSettings=startChatTools(settings,saveExtensionSettings,applyToolSetting);
globalThis.__awmBindExtraToolsSettings=bindExtraToolsSettings;
export async function startSelectedTools(){
 for(const key of ['greetingManagerEnabled','homeChatGroupingEnabled','maskHelperEnabled','presetGroupingEnabled','regexQuickOperationOptimizationEnabled','worldInfoSearchReplaceEnabled','messageCompletionScrollToMiddleEnabled','chatListScrollOptimizationEnabled','chatListAutoClearEnabled','chatLossMitigationEnabled']){try{await applyToolSetting(key);}catch(error){console.error('[鱼板面工具] 功能启动失败',key,error);}}
}
let started=false;
async function startWhenReady(){
 if(started)return;started=true;loadExtensionSettings();ready=true;bindExtraToolsSettings();try{startSelectionToolbar({paint:createSelectionPaint(),settings});}catch(error){console.error('[鱼板面工具] 划线工具条初始化失败',error);}try{startNativeWorldbookTools();}catch(error){console.error('[鱼板面工具] 世界书备注初始化失败',error);}await startSelectedTools();
}
eventSource.on(event_types.APP_READY,startWhenReady);
// Also handle a dynamic import after settings load; the guard prevents replay duplicates.
if(settingsReady)void startWhenReady().catch(error=>console.error('[鱼板面工具] 初始化失败',error));
export {settings,saveExtensionSettings,getPresetPromptGroupState};

import {applyGreetingManager,applyMaskHelper} from './imported-tools.js';
import {applyHomeGroups} from './home-groups.js';
import {applyWorldbookOrganizer} from './worldbook-organizer.js';
import {settings,extensionState,saveExtensionSettings,loadExtensionSettings} from './upstream/features/state.js';
import {configurePresetOptimizations} from './upstream/preset/state.js';
import {applyPresetSwitchOptimization} from './upstream/preset/switchFast.js';
import {schedulePromptManagerTokenRefresh} from './upstream/preset/tokenizer.js';
import {applyPresetGrouping} from './upstream/preset/vueList.js';
import {applyRegexQuickOperationOptimization} from './upstream/features/regexQuickOps.js';
import {configureWorldInfoPageOptimization} from './upstream/worldinfo/state.js';
import {applyWorldInfoListOptimization} from './upstream/worldinfo/vueList.js';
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
import {eventSource,event_types} from '/script.js';
const isWhiteOwned=()=>Boolean(globalThis.__baiBaiToolkitExtensionInstalled);
let ready=false,queue=Promise.resolve(),popupWatcher=null;
function ensurePopupCleanup(){
 if(!settings.chatListAutoClearEnabled)return;
 if(observeChatManagementPopupCleanup()||popupWatcher)return;
 popupWatcher=new MutationObserver(()=>{if(observeChatManagementPopupCleanup()){popupWatcher.disconnect();popupWatcher=null;}});
 popupWatcher.observe(document.body,{childList:true,subtree:true});
}
async function applySetting(key){
 if(!ready)return;
 if(key==='greetingManagerEnabled'){await applyGreetingManager(settings.greetingManagerEnabled===true);return;}
 if(key==='homeChatGroupingEnabled'){applyHomeGroups(settings.homeChatGroupingEnabled===true);return;}
 if(key==='maskHelperEnabled'){await applyMaskHelper(settings.maskHelperEnabled===true);return;}
 if(key==='worldbookOrganizerEnabled'){await applyWorldbookOrganizer(settings.worldbookOrganizerEnabled===true);return;}
 if(isWhiteOwned())return;
 const preset=key==='presetGroupingEnabled'||key==='presetTokenCountEnabled';
 if(preset){
  settings.presetSwitchOptimizationEnabled=settings.presetGroupingEnabled===true;
  applyPresetGrouping();applyPresetSwitchOptimization();
  if(settings.presetGroupingEnabled&&settings.presetTokenCountEnabled)schedulePromptManagerTokenRefresh('preset tools toggled');
 }
 if(key==='regexQuickOperationOptimizationEnabled')applyRegexQuickOperationOptimization();
 if(key==='worldInfoListOptimizationEnabled'||key==='worldInfoSearchReplaceEnabled')applyWorldInfoListOptimization();
 if(key==='messageCompletionScrollToMiddleEnabled')applyMessageCompletionScrollToMiddle();
 if(key==='chatListScrollOptimizationEnabled')applyFastChatListScrollOptimization();
 if(key==='chatListAutoClearEnabled'){
  if(settings.chatListAutoClearEnabled)ensurePopupCleanup();
  else{popupWatcher?.disconnect();popupWatcher=null;extensionState.chatManagementPopupObserver?.disconnect();extensionState.chatManagementPopupObserver=null;}
 }
 if(key==='chatLossMitigationEnabled'&&settings.chatLossMitigationEnabled)installReloadGreetingGuard();
}
function applyToolSetting(key){queue=queue.catch(()=>{}).then(()=>applySetting(key));return queue;}
export const bindExtraToolsSettings=startChatTools(settings,saveExtensionSettings,applyToolSetting);
globalThis.__awmBindExtraToolsSettings=bindExtraToolsSettings;
export async function startSelectedTools(){
 for(const key of ['greetingManagerEnabled','homeChatGroupingEnabled','maskHelperEnabled','worldbookOrganizerEnabled','presetGroupingEnabled','regexQuickOperationOptimizationEnabled','worldInfoListOptimizationEnabled','messageCompletionScrollToMiddleEnabled','chatListScrollOptimizationEnabled','chatListAutoClearEnabled','chatLossMitigationEnabled'])await applyToolSetting(key);
}
let started=false;
eventSource.on(event_types.APP_READY,async()=>{
 if(started)return;started=true;loadExtensionSettings();ready=true;bindExtraToolsSettings();await startSelectedTools();
});
export {settings,saveExtensionSettings};

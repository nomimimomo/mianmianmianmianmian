import {settings,extensionState,saveExtensionSettings} from './upstream/features/state.js';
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
settings.presetSwitchOptimizationEnabled=true;
settings.tokenizerBulkCountEnabled=false;
const context={settings,extensionState,saveSettings:saveExtensionSettings,logPrefix:'[鱼板面工具]'};
configurePresetOptimizations(context);configureChatOptimizations(context);configureWorldInfoPageOptimization(context);
export async function startSelectedTools(){
 for(const fn of [applyPresetGrouping,applyPresetSwitchOptimization,applyRegexQuickOperationOptimization,applyWorldInfoListOptimization,applyFastChatListScrollOptimization,observeChatManagementPopupCleanup,applyMessageCompletionScrollToMiddle,installReloadGreetingGuard]){try{await fn();}catch(e){console.error('[鱼板面工具]',fn.name,e);}}
 schedulePromptManagerTokenRefresh('initial preset token count');
}
export {settings,saveExtensionSettings};

import {startChatTools} from './chat-tools.js';
import './history-manager.js';
import {eventSource,event_types} from '/script.js';
let started=false;
const start=async()=>{if(started)return;started=true;startChatTools(settings,saveExtensionSettings);if(globalThis.__baiBaiToolkitExtensionInstalled){console.info('[鱼板面工具] 白白已加载，分组与世界书等由白白提供，避免重复接管');return;}await startSelectedTools();
 if(!observeChatManagementPopupCleanup()){const watcher=new MutationObserver(()=>{if(observeChatManagementPopupCleanup())watcher.disconnect();});watcher.observe(document.body,{childList:true,subtree:true});}
};
eventSource.on(event_types.APP_READY,start);

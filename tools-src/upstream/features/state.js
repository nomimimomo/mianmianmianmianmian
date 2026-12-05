import { extension_settings } from '@sillytavern/scripts/extensions';
import { saveSettingsDebounced } from '@sillytavern/script';
const defaults={greetingManagerEnabled:false,homeChatGroupingEnabled:false,maskHelperEnabled:false,showModelInChat:false,historyManagerEnabled:false,presetGroupingEnabled:false,presetTokenCountEnabled:false,regexQuickOperationOptimizationEnabled:false,messageCompletionScrollToMiddleEnabled:false,chatListScrollOptimizationEnabled:false,chatListAutoClearEnabled:false,chatLossMitigationEnabled:false,worldInfoSearchReplaceEnabled:false,worldInfoMobileLayoutEnabled:true,presetSwitchOptimizationEnabled:false,tokenizerBulkCountEnabled:false,regexListGroups:{}};
function removeRetiredWorldbookFlags(value){delete value.worldbookOrganizerEnabled;delete value.worldInfoListOptimizationEnabled;return value;}
export const settings=removeRetiredWorldbookFlags({...defaults,...(extension_settings.awmCompatToolkit||{})});
export const extensionState={};
export const MODULE_NAME='third-party/鲜虾鱼板面';
export const EXTENSION_ID='awmCompatTools';
export function loadExtensionSettings(){const saved={...(extension_settings.awmCompatToolkit||{})};removeRetiredWorldbookFlags(settings);Object.assign(settings,defaults,removeRetiredWorldbookFlags(saved));extension_settings.awmCompatToolkit=settings;}
export function saveExtensionSettings(){extension_settings.awmCompatToolkit=settings;saveSettingsDebounced();}

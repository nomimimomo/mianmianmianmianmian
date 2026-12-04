import { extension_settings } from '@sillytavern/scripts/extensions';
import { saveSettingsDebounced } from '@sillytavern/script';
const defaults={greetingManagerEnabled:false,homeChatGroupingEnabled:false,maskHelperEnabled:false,worldbookOrganizerEnabled:false,showModelInChat:false,historyManagerEnabled:false,presetGroupingEnabled:false,presetTokenCountEnabled:false,regexQuickOperationOptimizationEnabled:false,messageCompletionScrollToMiddleEnabled:false,chatListScrollOptimizationEnabled:false,chatListAutoClearEnabled:false,chatLossMitigationEnabled:false,worldInfoListOptimizationEnabled:false,worldInfoSearchReplaceEnabled:false,presetSwitchOptimizationEnabled:false,tokenizerBulkCountEnabled:false,regexListGroups:{}};
export const settings={...defaults,...(extension_settings.awmCompatToolkit||{})};
export const extensionState={};
export const MODULE_NAME='third-party/鲜虾鱼板面';
export const EXTENSION_ID='awmCompatTools';
export function loadExtensionSettings(){const saved={...(extension_settings.awmCompatToolkit||{})};Object.assign(settings,defaults,saved);extension_settings.awmCompatToolkit=settings;}
export function saveExtensionSettings(){extension_settings.awmCompatToolkit=settings;saveSettingsDebounced();}

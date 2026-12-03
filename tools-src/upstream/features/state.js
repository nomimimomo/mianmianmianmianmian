import { extension_settings } from '@sillytavern/scripts/extensions';
import { saveSettingsDebounced } from '@sillytavern/script';
export const settings=extension_settings.awmCompatToolkit??={presetGroupingEnabled:true,regexQuickOperationOptimizationEnabled:true,worldInfoListOptimizationEnabled:true,worldInfoSearchReplaceEnabled:true,chatLossMitigationEnabled:true,messageCompletionScrollToMiddleEnabled:true,chatListScrollOptimizationEnabled:true,chatListAutoClearEnabled:true,regexListGroups:{}};
export const extensionState={};
export const MODULE_NAME='third-party/鲜虾鱼板面';
export const EXTENSION_ID='awmCompatTools';
export function saveExtensionSettings(){saveSettingsDebounced();}

import { chat, eventSource, event_types, getCurrentChatId, showMoreMessages, getFirstDisplayedMessageId } from '/script.js';
import { executeSlashCommandsWithOptions } from '/scripts/slash-commands.js';
import { bindSelectionSettings } from './selection-actions.js';

export function modelName(message) {
 const index=Number.isInteger(message?.swipe_id)?message.swipe_id:0;
 return String(message?.swipe_info?.[index]?.extra?.model||message?.extra?.model||'');
}
export async function jumpToFloor(id) {
 if(!Number.isInteger(id)||id<0||id>=chat.length)throw Error('楼层不存在');
 const identity=getCurrentChatId();
 const first=getFirstDisplayedMessageId();
 if(Number.isFinite(first)&&id<first)await showMoreMessages(first-id);
 if(identity!==getCurrentChatId())throw Error('聊天已切换，请重新选择楼层');
 const row=document.querySelector(`#chat .mes[mesid="${id}"]`);
 if(!row)throw Error('楼层尚未渲染，请重试');
 row.scrollIntoView({block:'center',behavior:'smooth'});
 row.animate([{outline:'2px solid var(--SmartThemeQuoteColor)'},{outline:'2px solid transparent'}],{duration:2000});
}
export function startChatTools(settings,save,applySetting=async()=>{}) {
 const update=()=>{
  document.querySelectorAll('#chat .mes[mesid]').forEach(row=>{
   const msg=chat[Number(row.getAttribute('mesid'))];
   let badge=row.querySelector('.awm-chat-model');
   const name=settings.showModelInChat===true&&!msg?.is_user?modelName(msg):'';
   if(!name){badge?.remove();return;}
   if(row.querySelector('.ih-chat-model-badge')){badge?.remove();return;}
   if(!badge){badge=document.createElement('small');badge.className='awm-chat-model';badge.style.cssText='margin-inline-start:6px;opacity:.7;overflow-wrap:anywhere';(row.querySelector('.ch_name')||row).append(badge);}
   badge.textContent=name;badge.title=name;
  });
 };
 let pending=false;
 const schedule=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;update();});};
 for(const name of ['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_SWIPED','CHARACTER_MESSAGE_RENDERED','GENERATION_ENDED'])if(event_types[name])eventSource.on(event_types[name],schedule);
 if(document.querySelector('#chat'))new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&!n.matches?.('.awm-chat-model')&&(n.matches?.('.mes')||n.querySelector?.('.mes')))))schedule();}).observe(document.querySelector('#chat'),{childList:true,subtree:true});
 schedule();
 const style=document.createElement('style');style.id='awm-extra-tools-visibility';
 style.textContent='html[data-awm-history-manager="off"] #option_awm_chat_history_manager{display:none!important}html[data-awm-preset-tokens="off"] .awm-compat-preset-effective-token-header{visibility:hidden!important}';
 document.getElementById(style.id)?.remove();document.head.append(style);
 const syncVisibility=()=>{
  document.documentElement.dataset.awmHistoryManager=settings.historyManagerEnabled===true?'on':'off';
  document.documentElement.dataset.awmPresetTokens=settings.presetTokenCountEnabled===true?'on':'off';
  if(settings.historyManagerEnabled!==true)document.querySelectorAll('[id^="awm_chat_history_"]').forEach(el=>el.remove());
 };
 syncVisibility();
 const isWhiteOwned=()=>Boolean(globalThis.__baiBaiToolkitExtensionInstalled);
 const localKeys=new Set(['showModelInChat','historyManagerEnabled','greetingManagerEnabled','homeChatGroupingEnabled','maskHelperEnabled','worldInfoSearchReplaceEnabled','worldInfoMobileLayoutEnabled']);
 const bound=new WeakSet();
 const bind=()=>{
  syncVisibility();update();
  bindSelectionSettings(settings,save);
  document.querySelectorAll('[data-awm-extra-setting]').forEach(input=>{
   const alreadyBound=bound.has(input);bound.add(input);
   const key=input.dataset.awmExtraSetting;
   const owned=isWhiteOwned()&&!localKeys.has(key);
   const whiteSettings=globalThis.SillyTavern?.getContext?.()?.extensionSettings?.baiBaiToolkit||{};
   input.checked=owned?(key==='presetTokenCountEnabled'?whiteSettings.presetGroupingEnabled!==false:whiteSettings[key]!==false):settings[key]===true;
   input.disabled=isWhiteOwned()&&!localKeys.has(key);
   if(isWhiteOwned()&&!localKeys.has(key)){
    input.disabled=true;input.closest('label').title='白白工具已运行，此功能请在柏宝箱中设置，避免重复接管';
   }
   let status=input.closest('label')?.querySelector('.awm-tool-error');
   const error=globalThis.__awmToolErrors?.[key];
   if(error&&!status){status=document.createElement('small');status.className='awm-tool-error';status.style.cssText='font-size:12px;opacity:.8;overflow-wrap:anywhere';input.closest('label')?.append(status);}
   if(status){status.textContent=error||'';status.hidden=!error;}
   if(alreadyBound)return;
   input.onchange=async()=>{
    const previous=settings[key];
    settings[key]=input.checked;save();syncVisibility();
    document.querySelectorAll('[data-awm-extra-setting="'+key+'"]').forEach(other=>other.checked=input.checked);
    if(key==='showModelInChat')update();
    input.disabled=true;
    try{await applySetting(key);}catch(error){settings[key]=previous;save();console.error('[鱼板面工具] 开关应用失败',key,error);globalThis.toastr?.error?.(error.message||'开关应用失败，请重试');}
    finally{bind();syncVisibility();update();}
   };
  });
  document.querySelectorAll('[data-awm-extra-ownership]').forEach(note=>{note.hidden=!isWhiteOwned();});
 };
 document.getElementById('awm-extra-tools-settings')?.remove();
 bind();
 // The extension drawer and the main settings page can be created or rebuilt later.
 new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches?.('[data-awm-extra-setting],[data-awm-extra-tools-slot]')||n.querySelector?.('[data-awm-extra-setting]')))))bind();}).observe(document.body,{childList:true,subtree:true});

 return bind;
}
export const triggerSlash=command=>executeSlashCommandsWithOptions(command);

import * as native from '/script.js';
import {captureNativeSwipeDeletion,captureSwipeTarget,importSwipeBackups,observeSwipeVersions,resetSwipeObservation,snapshotNativeSwipeVersions,beginSwipeRegeneration,endSwipeRegeneration,persistCapturedSwipeHistory} from './swipe-history.js';
import {closeReplyDialog,isReplyDialogBusy,isReplyDialogOpen,openReplyDialog,refreshReplyDialog} from './branch-dialog.js';
import {getBranchChat} from './branch-message.js';

let cleanup = null;
const context = () => globalThis.SillyTavern?.getContext?.() || {};
const rows = () => context().chat ?? native.chat ?? [];
const notify = error => {
 console.warn('[鱼板面] 分支与开场白操作失败', error);
 globalThis.toastr?.error?.(error?.message || String(error));
};
export async function openSwipeManager(messageId) {
 return openReplyDialog(messageId);
}

const style=`
#chat .swipes-counter{pointer-events:auto;cursor:pointer}
#chat .swipes-counter:focus-visible{outline:1px solid currentColor;outline-offset:3px}
#chat .awm-swipe-history-entry{display:block;margin:4px 0 4px auto;min-height:32px;padding:3px 8px;font:inherit;font-size:.85em;color:inherit;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:6px;background:transparent;cursor:pointer}
#chat .awm-swipe-history-entry[hidden]{display:none}
#awm-swipe-manager{width:min(760px,calc(100% - 24px));max-height:90dvh;padding:0;background:var(--SmartThemeBlurTintColor,#f4f3f1);color:var(--SmartThemeBodyColor,#444);border:1px solid var(--SmartThemeBorderColor,#bbb);border-radius:12px;overflow:hidden}
#awm-swipe-manager::backdrop{background:#0005}
#awm-swipe-manager *{box-sizing:border-box}
#awm-swipe-manager .awm-swipe-dialog{max-height:89dvh;min-height:180px;display:flex;flex-direction:column;gap:10px;padding:16px;backdrop-filter:blur(12px)}
#awm-swipe-manager header{display:flex;align-items:center;justify-content:space-between;gap:12px}
#awm-swipe-manager h3{margin:0;font-size:1.15em;color:inherit}
#awm-swipe-manager button{font:inherit;color:inherit;border:1px solid var(--SmartThemeBorderColor,#bbb);background:transparent;border-radius:8px;min-height:34px;padding:6px 12px;cursor:pointer;margin:0;box-shadow:none}
#awm-swipe-manager button:disabled{opacity:.45;cursor:default}
#awm-swipe-manager [hidden]{display:none!important}
#awm-swipe-manager .awm-swipe-tabs{display:flex;gap:8px}
#awm-swipe-manager .awm-swipe-tabs>button{flex:1}
#awm-swipe-manager .awm-swipe-tabs>button[aria-selected=true]{background:var(--black30a,#a899b22b);border-color:currentColor;font-weight:600}
#awm-swipe-manager .awm-swipe-content{display:flex;flex-direction:column;min-height:0;gap:8px}
#awm-swipe-manager .awm-swipe-tools{display:flex;flex-wrap:wrap;gap:8px}
#awm-swipe-manager .awm-swipe-tools input{font:inherit;flex:1;min-width:9em;color:inherit}
#awm-swipe-manager .awm-swipe-status{margin:0;overflow-wrap:anywhere}
#awm-swipe-manager .awm-swipe-status:empty{display:none}
#awm-swipe-manager .awm-swipe-list{display:flex;flex-direction:column;gap:8px;overflow:auto;min-height:0;overscroll-behavior:contain;padding:1px}
#awm-swipe-manager .awm-swipe-card{display:flex;flex-direction:column;gap:8px;border:1px solid var(--SmartThemeBorderColor,#bbb);border-radius:10px;padding:14px;min-width:0}
#awm-swipe-manager .awm-swipe-card-head{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:.95em}
#awm-swipe-manager .awm-swipe-label{font-size:.88em;opacity:.8}
#awm-swipe-manager .awm-swipe-excerpt{margin:0;overflow-wrap:anywhere}
#awm-swipe-manager details{min-width:0}
#awm-swipe-manager summary{overflow-wrap:anywhere;cursor:pointer;white-space:pre-wrap;font-size:.95em;line-height:1.5}
#awm-swipe-manager pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.95em;line-height:1.6;margin:12px 0 0;max-height:45vh;overflow:auto}
#awm-swipe-manager .awm-swipe-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
#awm-swipe-manager .awm-swipe-empty{margin:18px 0;text-align:center;opacity:.7}
@media(max-width:600px){#awm-swipe-manager{width:calc(100% - 16px)}#awm-swipe-manager .awm-swipe-dialog{padding:10px}#awm-swipe-manager .awm-swipe-card{padding:10px}}
`;
export function applySwipeManager(enabled){
 cleanup?.();cleanup=null;if(!enabled)return;
 const css=document.createElement('style');css.id='awm-swipe-manager-style';css.textContent=style;document.head.append(css);
 let stopped=false,pending=false,observedChat=null,saveTimer=null,capturePending=false,saveRunning=false,deleteCandidate=null;
 const originalAttributes=new Map(),fallbacks=new Map();
 function capture(rawMessage=null,completeMessage=null,messageId=null){
  if(stopped)return;
  try{if(observeSwipeVersions({rawMessage,completeMessage,messageId}))queueSave();}catch(error){console.warn('[鱼板面] 回复历史捕获未完成',error);}
 }
 function queueSave(){capturePending=true;if(saveTimer||saveRunning||stopped)return;saveTimer=setTimeout(flushCapture,80);}
 async function flushCapture(){
  saveTimer=null;if(stopped||saveRunning||!capturePending)return;
  capturePending=false;saveRunning=true;
  // Deletion emission precedes native body replacement. Save after its event stack,
  // and use metadata verification rather than a transient partially swapped mes.
  let selected;try{const id=rows().findIndex(m=>m&&!m.is_user&&!m.is_system);if(id<0)return;selected=captureSwipeTarget(id);await persistCapturedSwipeHistory(selected);}
  catch(error){if(selected&&rows().includes(selected.message)){capturePending=true;globalThis.toastr?.warning?.('重 R 历史保存未完成：'+error.message);}}
  finally{saveRunning=false;if(!stopped&&capturePending)saveTimer=setTimeout(flushCapture,1000);}
 }
 function decorate(){
  pending=false;if(stopped)return;
  for(const element of originalAttributes.keys())if(!element.isConnected)originalAttributes.delete(element);
  const currentChat=document.getElementById('chat');if(currentChat!==observedChat){observer.disconnect();observedChat=currentChat;if(currentChat)observer.observe(currentChat,{childList:true,subtree:true});}
  for(const counter of document.querySelectorAll('#chat .mes .swipes-counter')){
   const message=rows()[Number(counter.closest('.mes')?.getAttribute('mesid'))];
   if(!message||message.is_user||message.is_system)continue;
   if(!originalAttributes.has(counter))originalAttributes.set(counter,{role:counter.getAttribute('role'),tabindex:counter.getAttribute('tabindex'),label:counter.getAttribute('aria-label')});
   counter.setAttribute('role','button');counter.setAttribute('tabindex','0');counter.setAttribute('aria-label','查看本楼分支');
  }
  for(const [row,fallback] of fallbacks){if(!row.isConnected||!row.contains(fallback)){fallback.remove();fallbacks.delete(row);}}
  const chat=rows();
  for(const row of currentChat?.querySelectorAll('.mes[mesid]')??[]){
   const id=Number(row.getAttribute('mesid')),message=chat[id],counter=row.querySelector('.swipes-counter');
   const eligible=message&&!message.is_user&&!message.is_system;
   const counterStyle=counter&&getComputedStyle(counter);
   const visible=counterStyle?.pointerEvents!=='none'&&(
    counter?.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})??
    Boolean(counter?.getClientRects().length&&counterStyle.visibility==='visible'&&Number(counterStyle.opacity)>0)
   );
   let fallback=fallbacks.get(row);
   if(eligible&&!visible){
    if(!fallback){
     fallback=document.createElement('button');fallback.type='button';fallback.textContent='分支';fallback.className='awm-swipe-history-entry';
     fallback.setAttribute('aria-label','查看本楼分支');
     (row.querySelector('.mes_block')??row).append(fallback);fallbacks.set(row,fallback);
    }
    fallback.hidden=false;
   }else if(fallback)fallback.hidden=true;
  }
 }
 const schedule=()=>{if(pending||stopped)return;pending=true;requestAnimationFrame(decorate);};
 const openCounter=event=>{const counter=event.target.closest?.('#chat .mes :is(.swipes-counter,.mes_swipe_picker,.awm-swipe-history-entry)');const row=counter?.closest('.mes[mesid]');if(!row)return;const id=Number(row.getAttribute('mesid')),message=rows()[id];if(!Number.isInteger(id)||!message||message.is_user||message.is_system)return;event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();openSwipeManager(id).catch(notify);};
 const key=event=>{if(event.key==='Enter'||event.key===' '){if(event.target.matches?.('#chat .mes .swipes-counter'))openCounter(event);}};
 // As in st-regen-splice's native bin, copy the raw array at the real
 // deletion control, before the host's confirmation and splice.
 const beforeNativeDelete=event=>{
  const button=event.target.closest?.('.mes_edit_delete,.swipe_picker_delete');
  if(!button||button.getAttribute('aria-disabled')==='true')return;
  let floor=button.closest('.mes[mesid]')?.getAttribute('mesid');
  let index=null;
  if(button.classList.contains('swipe_picker_delete')){
   const dialog=button.closest('dialog')??button.closest('[role=dialog],.popup');
   floor=dialog?.querySelector('[id^="swipe_picker_id_"]')?.id.slice('swipe_picker_id_'.length);
   const value=button.closest('[data-swipe-id]')?.getAttribute('data-swipe-id');
   if(value!=null)index=Number(value);
  }
  if(floor==null)return;
  try{
   const target=captureSwipeTarget(Number(floor));
   deleteCandidate={target,snapshot:snapshotNativeSwipeVersions(target.message),index};
  }catch(error){console.debug('[鱼板面] 酒馆删除前未取到楼层',error.message);}
 };
 document.addEventListener('click',beforeNativeDelete,true);
 document.addEventListener('click',openCounter,true);document.addEventListener('keydown',key,true);
 window.addEventListener('resize',schedule);
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches?.('.mes,.swipes-counter')||node.querySelector?.('.swipes-counter')))))schedule();});
 const source=context().eventSource??native.eventSource,types=context().eventTypes??native.event_types??{},handlers=[];
 const on=(name,handler)=>{const type=types[name];if(type){source?.on?.(type,handler);handlers.push([type,handler]);}};
 const refresh = () => { if (isReplyDialogOpen()&&!isReplyDialogBusy()) void refreshReplyDialog(); };
 let lastCheck=null,backupQueue=Promise.resolve();
 const checkBackupsOnOpen=()=>{
  let identity;
  try{identity=getBranchChat().key;}catch{lastCheck=null;return;}
  if(identity===lastCheck)return;
  lastCheck=identity;
  backupQueue=backupQueue.then(async()=>{
   if(stopped||getBranchChat().key!==identity)return;
   await importSwipeBackups();
   refresh();
  }).catch(error=>console.warn('[鱼板面] 打开聊天时补查分支未完成',error.message));
 };
 on('CHAT_CHANGED',()=>{closeReplyDialog();deleteCandidate=null;resetSwipeObservation();capturePending=false;if(saveTimer)clearTimeout(saveTimer);saveTimer=null;capture();schedule();checkBackupsOnOpen();});
 // Keep observing while the management window is closed. Capture complete replies,
 // previous snapshots before regeneration/editing, and native removal before mes swaps.
 for(const event of ['USER_MESSAGE_RENDERED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','GENERATION_AFTER_COMMANDS','GENERATION_ENDED','GENERATION_STOPPED','MORE_MESSAGES_LOADED','MESSAGE_DELETED','CHAT_CREATED','GROUP_CHAT_CREATED'])on(event,id=>{const specific=['MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','USER_MESSAGE_RENDERED'].includes(event)&&Number.isInteger(Number(id))?Number(id):null;capture(null,null,specific);schedule();refresh();});
 for(const event of ['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED'])on(event,id=>{capture(null,rows()[id]);schedule();refresh();});
 on('GENERATION_STARTED',(type,options,dryRun)=>{deleteCandidate=null;capture();try{beginSwipeRegeneration(type,options,dryRun);}catch(error){console.warn(error);}});
 on('GENERATION_ENDED',()=>{capture();endSwipeRegeneration();});
 on('MESSAGE_SWIPE_DELETED',({messageId,swipeId}={})=>{
  const candidate=deleteCandidate;deleteCandidate=null;
  try{
   const target=captureSwipeTarget(Number(messageId));
   const snapshot=candidate?.target.message===target.message&&candidate.target.owner.key===target.owner.key
    &&(candidate.index===null||candidate.index===Number(swipeId))?candidate.snapshot:null;
   const record=captureNativeSwipeDeletion(target,snapshot,Number(swipeId));
   if(record)queueSave();
   else capture(target.message);
  }catch(error){notify(error);}
  schedule();if(isReplyDialogOpen())setTimeout(refresh,0);
 });
 resetSwipeObservation();capture();decorate();checkBackupsOnOpen();
 cleanup=()=>{stopped=true;if(saveTimer)clearTimeout(saveTimer);observer.disconnect();window.removeEventListener('resize',schedule);document.removeEventListener('click',beforeNativeDelete,true);document.removeEventListener('click',openCounter,true);document.removeEventListener('keydown',key,true);for(const [type,handler]of handlers)source?.removeListener?.(type,handler);for(const [element,values]of originalAttributes)for(const [key,value]of Object.entries({role:values.role,tabindex:values.tabindex,'aria-label':values.label})){if(value===null)element.removeAttribute(key);else element.setAttribute(key,value);}for(const fallback of fallbacks.values())fallback.remove();css.remove();closeReplyDialog();};
}

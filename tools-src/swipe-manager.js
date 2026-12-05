import * as native from '/script.js';
import {callGenericPopup,POPUP_TYPE} from '/scripts/popup.js';
import {captureSwipeTarget,listSwipeVersions,floorsWithArchivedSwipes,selectSwipeVersion,deleteSwipeVersion,deleteHistoricalSwipe,keepOnlySwipeVersion,restoreSwipeVersion,pruneSwipeHistory,observeSwipeVersions,resetSwipeObservation,beginSwipeRegeneration,endSwipeRegeneration,persistCapturedSwipeHistory} from './swipe-history.js';

let cleanup=null,panel=null,target=null,view='all',renderGeneration=0,acting=false;
const context=()=>globalThis.SillyTavern?.getContext?.()||{};
const rows=()=>context().chat??native.chat??[];
const notify=error=>globalThis.toastr?.error?.(error?.message||String(error));
function closePanel(){renderGeneration++;panel?.remove();panel=null;target=null;}
function button(text,action){const node=document.createElement('button');node.type='button';node.textContent=text;node.onclick=action;return node;}
async function perform(action){if(acting||!panel)return;acting=true;panel.querySelectorAll('button').forEach(el=>el.disabled=true);try{await action();}catch(error){notify(error);}finally{acting=false;if(panel){panel.querySelectorAll('button').forEach(el=>el.disabled=false);await renderPanel();}}}
async function renderPanel(){
 const current=panel,selected=target,render=++renderGeneration;if(!current||!selected)return;
 try{
  const data=await listSwipeVersions(selected);if(current!==panel||render!==renderGeneration)return;
  current.querySelector('h3').textContent='重 R · 第 '+data.messageId+' 楼';
  const tabs=current.querySelector('.awm-swipe-tabs');tabs.replaceChildren();
  const all=button('全部版本（'+(data.versions.length+data.history.length)+'）',()=>{view='all';renderPanel();});all.setAttribute('aria-pressed',String(view==='all'));
  const versions=button('回复版本（'+data.versions.length+'）',()=>{view='versions';renderPanel();});versions.setAttribute('aria-pressed',String(view==='versions'));
  const history=button('历史 · 3 天（'+data.history.length+'）',()=>{view='history';renderPanel();});history.setAttribute('aria-pressed',String(view==='history'));tabs.append(all,versions,history);
  const list=current.querySelector('.awm-swipe-list');list.replaceChildren();
  const items=[
   ...(view!=='history'?data.versions.map(item=>({item,archived:false})):[]),
   ...(view!=='versions'?data.history.map(item=>({item,archived:true})):[]),
  ];
  if(!items.length){const empty=document.createElement('p');empty.className='awm-swipe-empty';empty.textContent=view==='history'?'这层没有三天内的历史版本':'暂无回复版本';list.append(empty);}
  for(const {item,archived} of items){
   const card=document.createElement('section');card.className='awm-swipe-card';
   const head=document.createElement('div');head.className='awm-swipe-card-head';const title=document.createElement('strong');title.textContent=archived?'版本 '+(item.sourceVersion+1)+' · 历史 · '+new Date(item.deletedAt).toLocaleString():'版本 '+(item.index+1)+(item.current?' · 当前':'');head.append(title);
   const details=document.createElement('details'),summary=document.createElement('summary'),preview=document.createElement('pre');summary.textContent=item.text.replace(/\s+/g,' ').slice(0,150)||'空回复';preview.textContent=item.text;details.append(summary,preview);
   const actions=document.createElement('div');actions.className='awm-swipe-actions';
   const confirm=async(text,action)=>{const content=document.createElement('div');content.textContent=text;const yes=await callGenericPopup(content,POPUP_TYPE.CONFIRM,null,{okButton:'确认',cancelButton:'取消'});if(yes)await action();};
   if(!archived){
    const choose=button(item.current?'当前版本':'切换到此版本',()=>perform(()=>selectSwipeVersion(selected,item.index,item.text)));choose.disabled=item.current;
    const remove=button('删除',()=>perform(()=>confirm('彻底删除这个版本及鱼板面保存的对应历史？确认后不能从三天历史恢复。',()=>deleteSwipeVersion(selected,item.index,item.text))));remove.disabled=data.versions.length<2;
    const keep=button('只保留此版本',()=>perform(()=>confirm('只保留这一版本？本楼其余当前版本及鱼板面历史将一起彻底删除。',()=>keepOnlySwipeVersion(selected,{index:item.index,text:item.text}))));
    actions.append(choose,remove,keep);
   }else{
    actions.append(button('使用此版本',()=>perform(()=>restoreSwipeVersion(selected,item.id,{select:true}))),button('重新插入',()=>perform(async()=>{const result=await restoreSwipeVersion(selected,item.id);globalThis.toastr?.success?.(result.alreadyPresent?'内容已在回复版本中':'已重新插入原楼层');})),button('删除历史',()=>perform(()=>confirm('彻底删除这一历史版本？确认后无法恢复。',()=>deleteHistoricalSwipe(selected,item.id)))),button('只保留此版本',()=>perform(()=>confirm('恢复并只保留这一版本？本楼其余当前版本及鱼板面历史将一起彻底删除。',()=>keepOnlySwipeVersion(selected,{recordId:item.id})))));
   }
   card.append(head,details,actions);list.append(card);
  }
 }catch(error){if(current===panel){closePanel();notify(error);}}
}
export async function openSwipeManager(messageId){
 const selected=captureSwipeTarget(messageId);closePanel();target=selected;view='all';
 console.info('[鱼板面] 打开重 R 版本列表', {floor:messageId});
 const overlay=document.createElement('div');overlay.id='awm-swipe-manager';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','重 R 版本管理');
 const dialog=document.createElement('div');dialog.className='awm-swipe-dialog';const header=document.createElement('header'),title=document.createElement('h3');title.textContent='重 R';header.append(title,button('×',closePanel));
 const tabs=document.createElement('div');tabs.className='awm-swipe-tabs';const list=document.createElement('div');list.className='awm-swipe-list';dialog.append(header,tabs,list);overlay.append(dialog);document.documentElement.append(overlay);panel=overlay;
 await pruneSwipeHistory().catch(error=>{globalThis.toastr?.warning?.(error.message);});if(panel===overlay)await renderPanel();
}
const style=`
#chat .swipes-counter{pointer-events:auto;cursor:pointer}
#chat .swipes-counter:focus-visible{outline:1px solid currentColor;outline-offset:3px}
#chat .awm-swipe-history-entry{display:block;margin:4px 0 4px auto;min-height:32px;padding:3px 8px;font:inherit;font-size:.85em;color:inherit;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:6px;background:transparent;cursor:pointer}
#chat .awm-swipe-history-entry[hidden]{display:none}
#awm-swipe-manager{position:fixed;z-index:100110;inset:0;display:grid;place-items:center;padding:18px;background:#0004;color:var(--SmartThemeBodyColor,#444)}
#awm-swipe-manager *{box-sizing:border-box}
#awm-swipe-manager .awm-swipe-dialog{width:min(820px,100%);max-height:88dvh;min-height:180px;display:flex;flex-direction:column;gap:14px;padding:20px;background:var(--SmartThemeBlurTintColor,#f4f3f1);border:1px solid var(--SmartThemeBorderColor,#bbb);border-radius:14px;box-shadow:0 8px 35px #0003;backdrop-filter:blur(12px)}
#awm-swipe-manager header{display:flex;align-items:center;justify-content:space-between;gap:12px}
#awm-swipe-manager h3{margin:0;font-size:1.15em;color:inherit}
#awm-swipe-manager button{font:inherit;color:inherit;border:1px solid var(--SmartThemeBorderColor,#bbb);background:transparent;border-radius:8px;min-height:34px;padding:6px 12px;cursor:pointer;margin:0;box-shadow:none}
#awm-swipe-manager button:disabled{opacity:.45;cursor:default}
#awm-swipe-manager .awm-swipe-tabs{display:flex;gap:10px;flex-wrap:wrap}
#awm-swipe-manager .awm-swipe-tabs>button{flex:1}
#awm-swipe-manager .awm-swipe-tabs>button[aria-pressed=true]{background:var(--SmartThemeQuoteColor,#937da4);color:var(--SmartThemeBodyColor,inherit)}
#awm-swipe-manager .awm-swipe-list{display:flex;flex-direction:column;gap:12px;overflow:auto;min-height:0;overscroll-behavior:contain;padding:1px}
#awm-swipe-manager .awm-swipe-card{display:flex;flex-direction:column;gap:8px;border:1px solid var(--SmartThemeBorderColor,#bbb);border-radius:10px;padding:14px;min-width:0}
#awm-swipe-manager .awm-swipe-card-head{font-size:.95em}
#awm-swipe-manager details{min-width:0}
#awm-swipe-manager summary{overflow-wrap:anywhere;cursor:pointer;white-space:pre-wrap;font-size:.95em;line-height:1.5}
#awm-swipe-manager pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.95em;line-height:1.6;margin:12px 0 0;max-height:45vh;overflow:auto}
#awm-swipe-manager .awm-swipe-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
#awm-swipe-manager .awm-swipe-empty{margin:18px 0;text-align:center;opacity:.7}
@media(max-width:600px){#awm-swipe-manager{padding:8px}#awm-swipe-manager .awm-swipe-dialog{max-height:94dvh;padding:14px;gap:10px}#awm-swipe-manager .awm-swipe-card{padding:11px}}
`;
export function applySwipeManager(enabled){
 cleanup?.();cleanup=null;if(!enabled)return;
 const css=document.createElement('style');css.id='awm-swipe-manager-style';css.textContent=style;document.head.append(css);
 let stopped=false,pending=false,observedChat=null,saveTimer=null,capturePending=false,saveRunning=false;const originalAttributes=new Map(),fallbacks=new Map();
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
  let selected;try{const id=rows().findIndex(m=>!m.is_user);if(id<0)return;selected=captureSwipeTarget(id);await persistCapturedSwipeHistory(selected);}
  catch(error){if(selected&&rows().includes(selected.message)){capturePending=true;globalThis.toastr?.warning?.('重 R 历史保存未完成：'+error.message);}}
  finally{saveRunning=false;if(!stopped&&capturePending)saveTimer=setTimeout(flushCapture,1000);}
 }
 function decorate(){
  pending=false;if(stopped)return;
  for(const element of originalAttributes.keys())if(!element.isConnected)originalAttributes.delete(element);
  const currentChat=document.getElementById('chat');if(currentChat!==observedChat){observer.disconnect();observedChat=currentChat;if(currentChat)observer.observe(currentChat,{childList:true,subtree:true});}
  for(const counter of document.querySelectorAll('#chat .mes .swipes-counter')){if(!originalAttributes.has(counter))originalAttributes.set(counter,{role:counter.getAttribute('role'),tabindex:counter.getAttribute('tabindex'),label:counter.getAttribute('aria-label')});counter.setAttribute('role','button');counter.setAttribute('tabindex','0');counter.setAttribute('aria-label','查看这一楼的重 R 版本');}
  for(const [row,fallback] of fallbacks){if(!row.isConnected||!row.contains(fallback)){fallback.remove();fallbacks.delete(row);}}
  const chat=rows(),archived=floorsWithArchivedSwipes();
  for(const row of currentChat?.querySelectorAll('.mes[mesid]')??[]){
   const id=Number(row.getAttribute('mesid')),message=chat[id],counter=row.querySelector('.swipes-counter');
   const eligible=message&&!message.is_user&&!message.is_system&&(message.swipes?.length>1||archived.has(message));
   const counterStyle=counter&&getComputedStyle(counter);
   const visible=counterStyle?.pointerEvents!=='none'&&(
    counter?.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})??
    Boolean(counter?.getClientRects().length&&counterStyle.visibility==='visible'&&Number(counterStyle.opacity)>0)
   );
   let fallback=fallbacks.get(row);
   if(eligible&&!visible){
    if(!fallback){
     fallback=button('重 R',null);fallback.className='awm-swipe-history-entry';
     fallback.setAttribute('aria-label','查看这一楼的重 R 版本');
     (row.querySelector('.mes_block')??row).append(fallback);fallbacks.set(row,fallback);
    }
    fallback.hidden=false;
   }else if(fallback)fallback.hidden=true;
  }
 }
 const schedule=()=>{if(pending||stopped)return;pending=true;requestAnimationFrame(decorate);};
 const openCounter=event=>{const counter=event.target.closest?.('#chat .mes :is(.swipes-counter,.mes_swipe_picker,.awm-swipe-history-entry)');const row=counter?.closest('.mes[mesid]');if(!row)return;const id=Number(row.getAttribute('mesid')),message=rows()[id];if(!Number.isInteger(id)||!message||message.is_user||message.is_system)return;event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();openSwipeManager(id).catch(notify);};
 const key=event=>{if(event.key==='Enter'||event.key===' '){if(event.target.matches?.('#chat .mes .swipes-counter'))openCounter(event);}};
 document.addEventListener('click',openCounter,true);document.addEventListener('keydown',key,true);
 window.addEventListener('resize',schedule);
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches?.('.mes,.swipes-counter')||node.querySelector?.('.swipes-counter')))))schedule();});
 const source=context().eventSource??native.eventSource,types=context().eventTypes??native.event_types??{},handlers=[];
 const on=(name,handler)=>{const type=types[name];if(type){source?.on?.(type,handler);handlers.push([type,handler]);}};
 on('CHAT_CHANGED',()=>{closePanel();resetSwipeObservation();capturePending=false;if(saveTimer)clearTimeout(saveTimer);saveTimer=null;capture();schedule();});
 // Keep observing while the management window is closed. Capture complete replies,
 // previous snapshots before regeneration/editing, and native removal before mes swaps.
 for(const event of ['USER_MESSAGE_RENDERED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','GENERATION_AFTER_COMMANDS','GENERATION_ENDED','GENERATION_STOPPED','MORE_MESSAGES_LOADED','MESSAGE_DELETED','CHAT_CREATED','GROUP_CHAT_CREATED'])on(event,id=>{const specific=['MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','USER_MESSAGE_RENDERED'].includes(event)&&Number.isInteger(Number(id))?Number(id):null;capture(null,null,specific);schedule();if(panel&&!acting)renderPanel();});
 for(const event of ['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED'])on(event,id=>{capture(null,rows()[id]);schedule();if(panel&&!acting)renderPanel();});
 on('GENERATION_STARTED',(type,options,dryRun)=>{capture();try{beginSwipeRegeneration(type,options,dryRun);}catch(error){console.warn(error);}});
 on('GENERATION_ENDED',()=>{capture();endSwipeRegeneration();});
 on('MESSAGE_SWIPE_DELETED',({messageId}={})=>{capture(rows()[messageId]);schedule();if(panel&&!acting)setTimeout(()=>renderPanel(),0);});
 const escape=event=>{if(event.key==='Escape'&&panel){event.preventDefault();closePanel();}};document.addEventListener('keydown',escape);
 resetSwipeObservation();capture();decorate();
 cleanup=()=>{stopped=true;if(saveTimer)clearTimeout(saveTimer);observer.disconnect();window.removeEventListener('resize',schedule);document.removeEventListener('click',openCounter,true);document.removeEventListener('keydown',key,true);document.removeEventListener('keydown',escape);for(const [type,handler]of handlers)source?.removeListener?.(type,handler);for(const [element,values]of originalAttributes)for(const [key,value]of Object.entries({role:values.role,tabindex:values.tabindex,'aria-label':values.label})){if(value===null)element.removeAttribute(key);else element.setAttribute(key,value);}for(const fallback of fallbacks.values())fallback.remove();css.remove();closePanel();};
}

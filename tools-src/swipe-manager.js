import * as native from '/script.js';
import {callGenericPopup,POPUP_TYPE} from '/scripts/popup.js';
import {captureSwipeTarget,listSwipeVersions,selectSwipeVersion,deleteSwipeVersion,restoreSwipeVersion,pruneSwipeHistory,snapshotSwipeVersions,captureNativeSwipeDeletion,persistCapturedSwipeHistory} from './swipe-history.js';

let cleanup=null,panel=null,target=null,view='versions',renderGeneration=0,acting=false;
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
  const versions=button('回复版本（'+data.versions.length+'）',()=>{view='versions';renderPanel();});versions.setAttribute('aria-pressed',String(view==='versions'));
  const history=button('已删除 · 3 天（'+data.history.length+'）',()=>{view='history';renderPanel();});history.setAttribute('aria-pressed',String(view==='history'));tabs.append(versions,history);
  const list=current.querySelector('.awm-swipe-list');list.replaceChildren();
  const items=view==='versions'?data.versions:data.history;
  if(!items.length){const empty=document.createElement('p');empty.className='awm-swipe-empty';empty.textContent=view==='history'?'这层没有三天内的删除记录':'暂无回复版本';list.append(empty);}
  for(const item of items){
   const card=document.createElement('section');card.className='awm-swipe-card';
   const head=document.createElement('div');head.className='awm-swipe-card-head';const title=document.createElement('strong');title.textContent=view==='versions'?'版本 '+(item.index+1)+(item.current?' · 当前':''):'版本 '+(item.sourceVersion+1)+' · '+new Date(item.deletedAt).toLocaleString();head.append(title);
   const details=document.createElement('details'),summary=document.createElement('summary'),preview=document.createElement('pre');summary.textContent=item.text.replace(/\s+/g,' ').slice(0,150)||'空回复';preview.textContent=item.text;details.append(summary,preview);
   const actions=document.createElement('div');actions.className='awm-swipe-actions';
   if(view==='versions'){
    const choose=button(item.current?'当前版本':'切换到此版本',()=>perform(()=>selectSwipeVersion(selected,item.index,item.text)));choose.disabled=item.current;
    const remove=button('删除',()=>perform(async()=>{const content=document.createElement('div');content.textContent='删除版本 '+(item.index+1)+'？删除后可在三天内找回。';const yes=await callGenericPopup(content,POPUP_TYPE.CONFIRM,null,{okButton:'删除',cancelButton:'取消'});if(!yes)return;await deleteSwipeVersion(selected,item.index,item.text);}));remove.disabled=data.versions.length<2;
    actions.append(choose,remove);
   }else actions.append(button('重新插入',()=>perform(async()=>{const result=await restoreSwipeVersion(selected,item.id);globalThis.toastr?.success?.(result.alreadyPresent?'内容已在回复版本中':'已重新插入为回复版本');})));
   card.append(head,details,actions);list.append(card);
  }
 }catch(error){if(current===panel){closePanel();notify(error);}}
}
export async function openSwipeManager(messageId){
 const selected=captureSwipeTarget(messageId);closePanel();target=selected;view='versions';
 const overlay=document.createElement('div');overlay.id='awm-swipe-manager';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','重 R 版本管理');
 const dialog=document.createElement('div');dialog.className='awm-swipe-dialog';const header=document.createElement('header'),title=document.createElement('h3');title.textContent='重 R';header.append(title,button('×',closePanel));
 const tabs=document.createElement('div');tabs.className='awm-swipe-tabs';const list=document.createElement('div');list.className='awm-swipe-list';dialog.append(header,tabs,list);overlay.append(dialog);document.documentElement.append(overlay);panel=overlay;
 await pruneSwipeHistory().catch(error=>{globalThis.toastr?.warning?.(error.message);});if(panel===overlay)await renderPanel();
}
const style=`
#chat .swipes-counter{pointer-events:auto;cursor:pointer}
#chat .swipes-counter:focus-visible{outline:1px solid currentColor;outline-offset:3px}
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
 let stopped=false,pending=false,snapshots=new WeakMap(),observedChat=null,nativeArchives=Promise.resolve();const originalAttributes=new Map();
 const remember=id=>{const m=rows()[id];if(m&&!m.is_user)snapshots.set(m,snapshotSwipeVersions(m));};
 const rememberAll=()=>rows().forEach((m,id)=>remember(id));
 function decorate(){
  pending=false;if(stopped)return;
  for(const element of originalAttributes.keys())if(!element.isConnected)originalAttributes.delete(element);
  const currentChat=document.getElementById('chat');if(currentChat!==observedChat){observer.disconnect();observedChat=currentChat;if(currentChat)observer.observe(currentChat,{childList:true,subtree:true});}
  for(const counter of document.querySelectorAll('#chat .mes .swipes-counter')){if(!originalAttributes.has(counter))originalAttributes.set(counter,{role:counter.getAttribute('role'),tabindex:counter.getAttribute('tabindex'),label:counter.getAttribute('aria-label')});counter.setAttribute('role','button');counter.setAttribute('tabindex','0');counter.setAttribute('aria-label','查看这一楼的重 R 版本');}
 }
 const schedule=()=>{if(pending||stopped)return;pending=true;requestAnimationFrame(decorate);};
 const openCounter=event=>{const counter=event.target.closest?.('#chat .mes .swipes-counter,#chat .mes .mes_swipe_picker');if(!counter)return;const row=counter.closest('.mes[mesid]'),id=Number(row?.getAttribute('mesid'));if(!Number.isInteger(id)||rows()[id]?.is_user)return;event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();openSwipeManager(id).catch(notify);};
 const key=event=>{if(event.key==='Enter'||event.key===' '){if(event.target.matches?.('#chat .mes .swipes-counter'))openCounter(event);}};
 document.addEventListener('click',openCounter,true);document.addEventListener('keydown',key,true);
 const observer=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches?.('.mes,.swipes-counter')||node.querySelector?.('.swipes-counter')))))schedule();});
 const source=context().eventSource??native.eventSource,types=context().eventTypes??native.event_types??{},handlers=[];
 const on=(name,handler)=>{const type=types[name];if(type){source?.on?.(type,handler);handlers.push([type,handler]);}};
 on('CHAT_CHANGED',()=>{closePanel();snapshots=new WeakMap();rememberAll();schedule();pruneSwipeHistory().catch(error=>console.warn('[鱼板面] 回复历史清理未完成',error));});
 for(const event of ['MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','GENERATION_ENDED','MORE_MESSAGES_LOADED'])on(event,id=>{if(Number.isInteger(Number(id)))remember(Number(id));else rememberAll();schedule();if(panel&&!acting)renderPanel();});
 // Native emits deletion before replacement rendering. Return immediately so its
 // handler can finish, then save history after the replacement body is consistent.
 on('MESSAGE_SWIPE_DELETED',({messageId,swipeId}={})=>{
  const m=rows()[messageId],before=m&&snapshots.get(m);if(!before)return;
  let captured;try{
   captured=captureSwipeTarget(messageId);const record=captureNativeSwipeDeletion(captured,before,swipeId);
   if(!record){globalThis.toastr?.warning?.('原生删除版本已变化，未能确认历史副本');return;}
   // Advance immediately using raw remaining variants: native has not updated mes yet.
   snapshots.set(m,{texts:before.texts.filter((_,i)=>i!==swipeId),info:before.info.filter((_,i)=>i!==swipeId)});
  }catch(error){globalThis.toastr?.warning?.('已删除版本的历史捕获失败：'+error.message);return;}
  nativeArchives=nativeArchives.catch(()=>{}).then(async()=>{try{
   for(let tries=0;tries<60;tries++){await new Promise(resolve=>setTimeout(resolve,50));if(stopped)return;if(rows().includes(m)&&m.mes===m.swipes?.[m.swipe_id??0])break;if(tries===59)throw Error('原生版本切换尚未完成');}
   let saved=false;for(let tries=0;tries<3&&!saved;tries++){try{await persistCapturedSwipeHistory(captured);saved=true;}catch(error){if(tries===2)throw error;await new Promise(resolve=>setTimeout(resolve,50));}}
  }catch(error){globalThis.toastr?.warning?.('已删除版本的历史保存未完成：'+error.message);}finally{remember(messageId);if(panel&&!acting)renderPanel();}});
 });
 const escape=event=>{if(event.key==='Escape'&&panel){event.preventDefault();closePanel();}};document.addEventListener('keydown',escape);
 rememberAll();decorate();pruneSwipeHistory().catch(error=>console.warn('[鱼板面] 回复历史清理未完成',error));
 cleanup=()=>{stopped=true;observer.disconnect();document.removeEventListener('click',openCounter,true);document.removeEventListener('keydown',key,true);document.removeEventListener('keydown',escape);for(const [type,handler]of handlers)source?.removeListener?.(type,handler);for(const [element,values]of originalAttributes)for(const [key,value]of Object.entries({role:values.role,tabindex:values.tabindex,'aria-label':values.label})){if(value===null)element.removeAttribute(key);else element.setAttribute(key,value);}css.remove();closePanel();};
}

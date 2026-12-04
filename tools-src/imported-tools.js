import * as branchService from './branch-manager.js';
import {settings,saveExtensionSettings} from './upstream/features/state.js';
import {createScriptScope} from './script-scope.js';
import {boundMaskTargets,mountCuMaskBinding} from './mask-bindings.js';
let greeting=null,mask=null,maskHost=null,maskStarting=null,maskGeneration=0;
const icons=[new URL('../vendor/mask-idle.png',import.meta.url).href,new URL('../vendor/mask-active.png',import.meta.url).href];globalThis.__awmMaskIcons=icons;
const sourceUrl=name=>new URL('../vendor/'+name,import.meta.url).href;
let greetingStarting=null,greetingGeneration=0;
globalThis.__awmOpenGreetingPicker=()=>{if(!greeting)throw Error('开场白跳转尚未启用');return greeting.api.openPicker();};
function mountGreetingEntry(api){
 const entry=document.createElement('div');entry.id='awm-greeting-entry';
 const button=document.createElement('button');button.type='button';button.id='awm-greeting-add';button.textContent='＋';button.title='分支';button.setAttribute('aria-label','分支');
 entry.append(button);
 const style=document.createElement('style');style.id='awm-greeting-entry-style';style.textContent=`
 #awm-greeting-entry{display:flex;flex:0 0 auto;justify-content:center;align-items:center;width:100%;padding:10px 0 14px;clear:both}
 #awm-greeting-add{display:flex;justify-content:center;align-items:center;width:30px;height:30px;min-width:30px;padding:0;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:50%;background:var(--SmartThemeBlurTintColor,transparent);color:var(--SmartThemeBodyColor,inherit);font:24px/1 sans-serif;cursor:pointer;opacity:.65}
 #awm-greeting-add:hover,#awm-greeting-add:focus-visible{opacity:1;outline:1px solid currentColor;outline-offset:2px}
 #awm-greeting-add:disabled{cursor:wait;opacity:.4}`;
 document.head.append(style);
 let stopped=false,scheduled=false,opening=false,watchedChat=null,watchedParent=null,watchedSlot=null;
 const context=()=>globalThis.SillyTavern?.getContext?.()||{};
 const selectedCharacter=()=>{const ctx=context(),id=ctx.characterId??ctx.character_id;return !ctx.groupId&&id!==null&&id!==undefined&&id!==''?ctx.characters?.[id]:null;};
 const observer=new MutationObserver(()=>schedule());
 function refresh(){
  if(stopped)return;
  const chat=document.getElementById('chat'),parent=chat?.parentElement,messages=chat?.querySelectorAll('.mes');
  const last=messages?.[messages.length-1],slot=last?.querySelector('.mes_block')||last||chat;
  if(chat!==watchedChat||parent!==watchedParent||slot!==watchedSlot){
   observer.disconnect();observer.observe(document.body,{childList:true});
   if(parent&&parent!==document.body)observer.observe(parent,{childList:true});
   if(chat)observer.observe(chat,{childList:true});
   if(slot&&slot!==chat)observer.observe(slot,{childList:true});
   watchedChat=chat;watchedParent=parent;watchedSlot=slot;
  }
  if(!chat||!selectedCharacter()){entry.remove();return;}
  if(slot.lastElementChild!==entry)slot.append(entry);
 }
 function schedule(){if(stopped||scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;refresh();});}
 button.onclick=async()=>{if(stopped||opening)return;opening=true;button.disabled=true;try{await api.openPicker();}catch(error){globalThis.toastr?.error?.(error.message||'开场白列表打开失败');}finally{opening=false;button.disabled=false;}};
 const source=context().eventSource,types=context().eventTypes||{};
 const events=[types.CHAT_CHANGED,types.CHARACTER_DELETED,types.CHARACTER_EDITED,types.APP_READY].filter(Boolean);
 for(const event of events)source?.on?.(event,schedule);
 observer.observe(document.body,{childList:true});refresh();
 return ()=>{stopped=true;observer.disconnect();for(const event of events)source?.removeListener?.(event,schedule);entry.remove();style.remove();button.onclick=null;};
}
export async function applyGreetingManager(enabled){
 if(!enabled){
  greetingGeneration++;const owned=greeting;greeting=null;
  if(owned){owned.detach();try{await owned.api.dispose();}finally{owned.scope.dispose();}}
  return;
 }
 if(greeting)return;
 if(greetingStarting)return greetingStarting;
 const generation=greetingGeneration;
 greetingStarting=(async()=>{
  if(document.getElementById('greeting-jumper-css-V9-0'))throw Error('独立开场白脚本已运行，请先关闭原脚本再启用内置版');
  const module=await import(sourceUrl('greeting-manager.js'));if(generation!==greetingGeneration)return;
  const scope=createScriptScope();let api,detach;
  try{api=module.createGreetingManager({...scope.env,branchService});detach=mountGreetingEntry(api);greeting={api,scope,detach};}
  catch(error){detach?.();try{await api?.dispose();}finally{scope.dispose();}throw error;}
 })();
 try{await greetingStarting;}finally{greetingStarting=null;}
}
function updateIcon(){const active=mask?.api.active()===true;const launcher=document.querySelector('[data-awm-launcher]')||document.getElementById('awm-launcher-v54');const image=launcher?.querySelector('img');if(image)image.src=icons[active?1:0];if(launcher){launcher.dataset.maskActive=String(active);launcher.setAttribute('aria-pressed',String(active));}}
export async function applyMaskHelper(enabled){
 if(!enabled){maskGeneration++;const owned=mask;mask=null;if(owned){try{await owned.api.dispose();}finally{owned.scope.dispose();}}document.getElementById('awm-mask-parking')?.remove();updateIcon();return;}
 if(mask){if(maskHost?.isConnected)mask.api.mount(maskHost);return;}
 if(maskStarting)return maskStarting;
 const generation=maskGeneration;
 maskStarting=(async()=>{
  if(document.getElementById('mh-root'))throw Error('独立截图打码脚本已运行，请先关闭原脚本再启用内置版');
  const module=await import(sourceUrl('mask-helper.js'));const {blockedMaskWords}=await import('./mask-bindings.js');if(generation!==maskGeneration)return;
  const scope=createScriptScope();
  try{const api=module.createMaskHelper({...scope.env,icons,boundTargets:boundMaskTargets,blockedWords:blockedMaskWords,status:()=>{},onMaskChange:updateIcon});mask={api,scope};const parking=document.createElement('div');parking.id='awm-mask-parking';parking.hidden=true;document.body.append(parking);api.mount(maskHost?.isConnected?maskHost:parking);updateIcon();}catch(error){scope.dispose();throw error;}
 })();
 try{await maskStarting;}finally{maskStarting=null;}
}

globalThis.__awmMaskMount=host=>{maskHost=host;if(mask)mask.api.mount(host);};
let toggleBusy=false;globalThis.__awmMaskToggle=async()=>{if(toggleBusy)return;toggleBusy=true;try{if(!mask){settings.maskHelperEnabled=true;saveExtensionSettings();globalThis.__awmBindExtraToolsSettings?.();await applyMaskHelper(true);}if(!mask)throw Error('打码加载期间已关闭，请重新长按');mask.api.toggle();updateIcon();}catch(error){globalThis.toastr?.error?.(error.message);}finally{toggleBusy=false;}};
globalThis.__awmMountCuMask=mountCuMaskBinding;
globalThis.addEventListener('awm-mask-bindings-changed',()=>mask?.api.refresh());
globalThis.addEventListener('awm-mask-state-changed',updateIcon);

updateIcon();for(const item of globalThis.__awmGetCuMaskTargets?.()||[])if(item.doc&&item.target)mountCuMaskBinding(item.doc,item.target,item.side);

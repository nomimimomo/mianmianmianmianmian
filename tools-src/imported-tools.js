import {settings,saveExtensionSettings} from './upstream/features/state.js';
import {createScriptScope} from './script-scope.js';
import {boundMaskTargets,mountCuMaskBinding} from './mask-bindings.js';
let greeting=null,mask=null,maskHost=null;
const icons=[new URL('../vendor/mask-idle.png',import.meta.url).href,new URL('../vendor/mask-active.png',import.meta.url).href];globalThis.__awmMaskIcons=icons;
const sourceUrl=name=>new URL('../vendor/'+name,import.meta.url).href;
export async function applyGreetingManager(enabled){
 if(!enabled){if(greeting){await greeting.api.dispose();greeting.scope.dispose();greeting.menu.remove();greeting=null;}return;}
 if(greeting)return;
 if(!globalThis.TavernHelper?.getChatMessages||!globalThis.TavernHelper?.setChatMessages)throw Error('开场白管理需要启用酒馆助手');
 if(document.getElementById('greeting-jumper-css-V9-0'))throw Error('独立开场白脚本已运行，请先关闭原脚本再启用内置版');
 const module=await import(sourceUrl('greeting-manager.js'));const scope=createScriptScope();
 try{const api=module.createGreetingManager(scope.env);const menu=document.createElement('div');menu.className='list-group-item flex-container flexGap5 interactable';menu.id='awm-greeting-manager-entry';menu.textContent='开场白管理';menu.onclick=()=>Promise.resolve(api.open()).catch(error=>globalThis.toastr?.error?.(error.message||'开场白管理器打开失败'));document.getElementById('extensionsMenu')?.append(menu);greeting={api,scope,menu};}catch(error){scope.dispose();throw error;}
}
function updateIcon(){const image=document.querySelector('#awm-launcher-v54 img');if(image)image.src=icons[mask?.api.active()?1:0];}
export async function applyMaskHelper(enabled){
 if(!enabled){if(mask){await mask.api.dispose();mask.scope.dispose();mask=null;}document.getElementById('awm-mask-parking')?.remove();return;}
 if(mask){if(maskHost?.isConnected)mask.api.mount(maskHost);return;}
 if(document.getElementById('mh-root'))throw Error('独立截图打码脚本已运行，请先关闭原脚本再启用内置版');
 const module=await import(sourceUrl('mask-helper.js'));const {blockedMaskWords}=await import('./mask-bindings.js');const scope=createScriptScope();
 try{const api=module.createMaskHelper({...scope.env,icons,boundTargets:boundMaskTargets,blockedWords:blockedMaskWords,status:message=>{const status=document.getElementById('awm-mask-save-status');if(status)status.textContent=message;},onMaskChange:updateIcon});mask={api,scope};const parking=document.createElement('div');parking.id='awm-mask-parking';parking.hidden=true;document.body.append(parking);api.mount(maskHost?.isConnected?maskHost:parking);updateIcon();}catch(error){scope.dispose();throw error;}
}
globalThis.__awmMaskMount=host=>{maskHost=host;if(mask)mask.api.mount(host);};
let toggleBusy=false;globalThis.__awmMaskToggle=async()=>{if(toggleBusy)return;toggleBusy=true;try{if(!mask){await applyMaskHelper(true);settings.maskHelperEnabled=true;saveExtensionSettings();globalThis.__awmBindExtraToolsSettings?.();}mask.api.toggle();updateIcon();}catch(error){globalThis.toastr?.error?.(error.message);}finally{toggleBusy=false;}};
globalThis.__awmMountCuMask=mountCuMaskBinding;
globalThis.addEventListener('awm-mask-bindings-changed',()=>mask?.api.refresh());
globalThis.addEventListener('awm-mask-state-changed',updateIcon);

updateIcon();for(const item of globalThis.__awmGetCuMaskTargets?.()||[])if(item.doc&&item.target)mountCuMaskBinding(item.doc,item.target,item.side);

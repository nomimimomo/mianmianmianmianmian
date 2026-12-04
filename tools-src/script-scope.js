import * as core from '/script.js';
import {Popup,POPUP_TYPE,POPUP_RESULT,callGenericPopup} from '/scripts/popup.js';
export function createScriptScope(){
 let active=true;const timers=new Map(),observers=new Set(),cleanups=[],globals=new Map();
 const popups=new Set();
 class ScopedPopup extends Popup{constructor(...args){super(...args);popups.add(this);}}
 const ctx=()=>globalThis.SillyTavern?.getContext?.()||{};
 const listen=(target,type,fn,options)=>{const handler=(...args)=>active&&fn(...args);target.addEventListener(type,handler,options);cleanups.push(()=>target.removeEventListener(type,handler,options));return handler;};
 const eventOn=(event,fn)=>{const handler=(...args)=>{if(!active)return;return Promise.resolve(fn(...args)).catch(error=>console.error('[鱼板面工具] 事件处理失败',error));};ctx().eventSource?.on(event,handler);cleanups.push(()=>ctx().eventSource?.removeListener?.(event,handler));return {stop:()=>ctx().eventSource?.removeListener?.(event,handler)};};
 const setTimer=(repeat,fn,ms,...args)=>{const id=(repeat?globalThis.setInterval:globalThis.setTimeout)(()=>{if(!repeat)timers.delete(id);if(active)fn(...args);},ms,...args);timers.set(id,repeat);return id;};
 const clear=id=>{globalThis.clearTimeout(id);globalThis.clearInterval(id);timers.delete(id);};
 function targetProxy(target){return new Proxy(target,{get(object,key){if(key==='addEventListener')return(type,fn,opts)=>listen(object,type,fn,opts);const value=Reflect.get(object,key,object);return typeof value==='function'?value.bind(object):value;}});}
 const doc=targetProxy(document);
 const saveCharacter=async id=>{
  const character=ctx().characters?.[id];if(String(ctx().characterId)!==String(id)||!character?.avatar)throw Error('角色已切换或不可用');
  const snapshot=structuredClone({first_mes:character.first_mes??character.data?.first_mes??'',alternate_greetings:character.data?.alternate_greetings||[],regex:character.data?.extensions?.regex_scripts});
  const post=async(url,body)=>{const response=await fetch(url,{method:'POST',headers:ctx().getRequestHeaders(),body:JSON.stringify(body)});if(!response.ok)throw Error('角色保存接口 '+response.status);return response;};
  const patch={avatar:character.avatar,first_mes:snapshot.first_mes,data:{first_mes:snapshot.first_mes,alternate_greetings:snapshot.alternate_greetings}};
  if(snapshot.regex){const raw=await(await post('/api/characters/get',{avatar_url:character.avatar})).json();patch.data.extensions={...(raw.data?.extensions||raw.extensions||{}),regex_scripts:snapshot.regex};}
  if(ctx().characters?.[ctx().characterId]?.avatar!==character.avatar)throw Error('角色已切换，保存已停止');
  await post('/api/characters/merge-attributes',patch);
  const read=await(await post('/api/characters/get',{avatar_url:character.avatar})).json();const data=read.data||read;
  if(data.first_mes!==snapshot.first_mes||JSON.stringify(data.alternate_greetings||[])!==JSON.stringify(snapshot.alternate_greetings))throw Error('开场白保存回读不一致，草稿仍保留');
  if(snapshot.regex&&JSON.stringify(data.extensions?.regex_scripts)!==JSON.stringify(snapshot.regex))throw Error('正则保存回读不一致，草稿仍保留');
 };
 const tavern=new Proxy({}, {get(_,key){if(key==='getContext')return ctx;if(key==='saveCharacter')return saveCharacter;if(key==='Popup')return ScopedPopup;if(key==='POPUP_TYPE')return POPUP_TYPE;if(key==='POPUP_RESULT')return POPUP_RESULT;if(key==='callGenericPopup')return async(...args)=>new ScopedPopup(...args).show();return ctx()[key]??core[key]??globalThis.SillyTavern?.[key];}});
 const helper=new Proxy({}, {get(_,key){if(key==='eventOn')return eventOn;if(key==='tavern_events')return ctx().eventTypes||core.event_types;if(key==='getCharData')return which=>which==='current'?ctx().characters?.[ctx().characterId]:globalThis.TavernHelper?.getCharData?.(which);const value=globalThis.TavernHelper?.[key];return typeof value==='function'?(...args)=>{if(!active)throw Error('工具已关闭');return value.apply(globalThis.TavernHelper,args);}:value;}});
 let win;win=new Proxy(globalThis,{get(object,key){if(['top','parent','window'].includes(key))return win;if(key==='document')return doc;if(key==='SillyTavern')return tavern;if(key==='TavernHelper')return helper;if(key==='eventOn')return eventOn;if(key==='tavern_events')return ctx().eventTypes||core.event_types;if(key==='addEventListener')return(type,fn,opts)=>listen(globalThis,type,fn,opts);return Reflect.get(object,key,object);},set(object,key,value){if(!globals.has(key))globals.set(key,{exists:Object.hasOwn(object,key),value:object[key]});object[key]=value;return true;}});
 class Observer extends MutationObserver{constructor(fn){super((...args)=>active&&fn(...args));observers.add(this);}}
 class Resizer extends ResizeObserver{constructor(fn){super((...args)=>active&&fn(...args));observers.add(this);}}
 return {env:{window:win,document:doc,localStorage:globalThis.localStorage,SillyTavern:tavern,TavernHelper:helper,$:globalThis.jQuery,_:typeof globalThis._?.escape==='function'?globalThis._:{escape:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')},toastr:globalThis.toastr,navigator:globalThis.navigator,console,confirm:globalThis.confirm.bind(globalThis),eventOn,tavern_events:ctx().eventTypes||core.event_types,MutationObserver:Observer,ResizeObserver:Resizer,setTimeout:(fn,ms,...args)=>setTimer(false,fn,ms,...args),setInterval:(fn,ms,...args)=>setTimer(true,fn,ms,...args),clearTimeout:clear,clearInterval:clear,core,ready:()=>Boolean(ctx().extensionSettings&&ctx().saveSettingsDebounced)},dispose(){active=false;for(const popup of popups){try{popup.complete(POPUP_RESULT.CANCELLED);}catch(_){}}for(const id of timers.keys())clear(id);for(const observer of observers)observer.disconnect();for(const cleanup of cleanups)cleanup();for(const [key,old]of globals){if(old.exists)globalThis[key]=old.value;else delete globalThis[key];}}};
}

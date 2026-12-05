// A single presentation surface for the existing selection actions. Original
// roots stay intact: their delegated handlers and private selected-text state
// must not be replaced by cloned buttons or synthetic click forwarding.
import {
 isSelectionControl, offeredSelectionAction, readSelectionActions, selectionActionSelector, selectionProviderKey,
 selectionSettingsChanged, setCapturedSelectionActions, showSelectionAction,
} from './selection-actions.js';
import {selectionOwners, trackSelectionShadows} from './selection-providers.js';
import {selectionOverlays} from './selection-overlay.js';

export function startSelectionToolbar({document:doc=document,window:win=window,paint=null,settings={}}={}){
 win.__awmSelectionToolbarCleanup?.();
 // Existing providers with a relocation contract keep their established
 // layout. Automatically discovered controls use in-place positioning.
 const dockable='#awmInlineSelection,#be-float-bar,#pk-repo-selection,#pk-snip-action-menu,[data-selection-toolbar="dock"]';
 const declared='[data-selection-toolbar]';
 const excluded='#awmSelectionToolbar,[data-awm-extra-tools-slot],#awm-panel-v03,dialog,[role="dialog"]';
 const toolbar=doc.createElement('div');toolbar.id='awmSelectionToolbar';toolbar.hidden=true;
 toolbar.setAttribute('role','toolbar');toolbar.setAttribute('aria-label','鱼板面划线操作');
 const style=doc.createElement('style');style.id='awm-selection-toolbar-style';
 style.textContent=`
 #awmSelectionToolbar{position:fixed!important;z-index:2147483646!important;display:flex;flex-wrap:wrap;align-items:center;gap:2px;box-sizing:border-box;width:max-content;max-width:calc(100vw - 16px);padding:4px;border:1px solid var(--SmartThemeBorderColor,#b8aabe);border-radius:10px;background:var(--SmartThemeBlurTintColor,#eee);color:var(--SmartThemeBodyColor,#333);box-shadow:0 3px 14px #0003;pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:manipulation;isolation:isolate}
 #awmSelectionToolbar[hidden]{display:none!important}
 #awmSelectionToolbar .awm-selection-slot{display:flex;align-items:center;max-width:100%;min-width:0}
 #awmSelectionToolbar .awm-selection-space{flex:none;pointer-events:none}
 #awmSelectionToolbar .awm-selection-slot>*{position:static!important;inset:auto!important;transform:none!important;translate:none!important;margin:0!important;padding:0!important;max-width:100%!important;min-width:0!important;width:auto!important;height:auto!important;flex-wrap:wrap!important;gap:2px!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;color:inherit!important;pointer-events:auto!important}
 #awmSelectionToolbar #awmInlineSelection[hidden]{display:none!important}
 #awmSelectionToolbar :is(#pk-repo-selection,#pk-snip-action-menu):not(.show){display:none!important}
 #awmSelectionToolbar #be-float-bar:not(.show){display:none!important}
 #awmSelectionToolbar :is(${selectionActionSelector}){box-sizing:border-box;align-items:center;justify-content:center;gap:4px;flex-direction:row!important;height:30px!important;width:auto!important;min-height:30px!important;min-width:30px!important;max-width:100%;margin:0!important;padding:3px 6px!important;white-space:nowrap;border:0!important;border-radius:5px!important;background:transparent!important;color:inherit!important;font-size:12px!important;line-height:1.25!important;touch-action:manipulation}
 #awmSelectionToolbar button svg{width:14px!important;height:14px!important;flex:none}
 #awmSelectionToolbar button:hover{background:color-mix(in srgb,currentColor 9%,transparent)!important}
 #awmSelectionToolbar button:focus-visible{outline:2px solid var(--SmartThemeQuoteColor,#9b7da6);outline-offset:-2px}
 #awmSelectionToolbar button:disabled{opacity:.4!important}
 #awmSelectionToolbar :is([hidden],.pk-action-divider,.be-fbtn-divider),
 [data-awm-selection-hidden]{display:none!important}
 #awmSelectionToolbar #be-float-bar{animation:none!important}
 #awmSelectionToolbar #be-float-bar::after{display:none}
 [data-awm-selection-provider]+[data-awm-selection-provider]{margin-top:10px}
 [data-awm-selection-provider] h4{margin:0 0 4px;font-size:.9em}
 [data-awm-selection-provider] .awm-selection-options{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px}
 [data-awm-selection-provider] .awm-selection-options label{width:auto!important;max-width:100%;margin:0!important}
 @media(pointer:coarse){#awmSelectionToolbar{gap:0;padding:2px}#awmSelectionToolbar :is(${selectionActionSelector}){height:38px!important;min-height:38px!important;min-width:38px!important}}
 `;
 doc.head.append(style);doc.body.append(toolbar);
 const mounts=new Map(), providers=new Map(), changed=new Set(), marked=new Set();
 const shadows=new Map();
 const overlays=selectionOverlays(doc,toolbar,style),owners=selectionOwners(doc,schedule);
 let saved=null,blocked=null,suspended=false,frame=0,stopped=false,pressed=false,pressTimer=0;
 const context=()=>win.SillyTavern?.getContext?.()||{};
 const identity=()=>{const c=context();return JSON.stringify([c.characterId,c.groupId,c.getCurrentChatId?.()??c.chatId]);};
 function liveRange(){
  const selection=win.getSelection();if(!selection?.rangeCount||selection.isCollapsed)return null;
  const range=selection.getRangeAt(0),node=range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement;
  const body=node?.closest?.('#chat .mes[mesid] .mes_text');
  if(!body||!body.contains(range.endContainer)||node.closest('input,textarea,[contenteditable=true]'))return null;
  const row=body.closest('.mes'),id=Number(row.getAttribute('mesid'));
  const message=context().chat?.[id];
  return {range:range.cloneRange(),body,id,owner:identity(),message,stamp:message&&JSON.stringify([message.mes,message.swipe_id]),text:range.toString()};
 }
 function valid(record){return record&&record.owner===identity()&&record.body.isConnected&&record.body.contains(record.range.startContainer)&&record.body.contains(record.range.endContainer)&&record.range.toString()===record.text&&(!record.message||context().chat?.[record.id]===record.message&&JSON.stringify([record.message.mes,record.message.swipe_id])===record.stamp);}
 const sameRange=(a,b)=>a&&b&&a.startContainer===b.startContainer&&a.startOffset===b.startOffset&&a.endContainer===b.endContainer&&a.endOffset===b.endOffset;
 function providerEnabled(node, provider){
  const disabled=context().extensionSettings?.disabledExtensions;
  return node.closest('[data-selection-enabled]')?.getAttribute('data-selection-enabled')!=='false'
   && provider.host?.closest('[data-selection-enabled]')?.getAttribute('data-selection-enabled')!=='false'
   && !(provider.extensionId && Array.isArray(disabled) && disabled.includes(provider.extensionId));
 }
 function register(node){
  if(providers.has(node))return;
  const scope=node.getRootNode(),host=scope.host,origin=shadows.get(scope)?.origin??(!host?owners.fromStyles(node):null);
  const key=selectionProviderKey(node);
  providers.set(node,{key:host ? (origin?.id || selectionProviderKey(host))+'/'+key : key,host,scope,origin});
  overlays.prepare(scope);
 }
 function mount(){
  for(const [node,{anchor,slot}] of mounts){
   if(node.isConnected && anchor.isConnected)continue;
   // An extension can remove the wrapper that originally owned its bar.
   // In that case remove its relocated root as well.
   if(node.parentElement===slot)node.remove();
   anchor.remove();slot.remove();mounts.delete(node);
  }
  for(const node of doc.querySelectorAll(dockable)){
   if(mounts.has(node)||node.closest(excluded))continue;
   register(node);
   const anchor=doc.createComment('awm-selection-original');node.before(anchor);
   const slot=doc.createElement('div');slot.className='awm-selection-slot';slot.append(node);
   mounts.set(node,{anchor,slot});toolbar.append(slot);
  }
  for(const node of doc.querySelectorAll(declared)){
   if(!node.closest(excluded))register(node);
  }
 }
 function discover(record){
  if(!record){changed.clear();return;}
  const selection=record.range.getBoundingClientRect();
  for(const element of changed){
   if(!element.isConnected||insideExcluded(element))continue;
   if([...providers.keys()].some(node=>node.contains(element)))continue;
   let solo=null;
   for(let node=element;node&&node!==doc.body&&node!==doc.documentElement;node=node.parentElement){
    if(node.matches('form,textarea,input,[contenteditable="true"],.mes_text,.mes,#chat'))break;
    const style=win.getComputedStyle(node);
    if(!['fixed','absolute'].includes(style.position)||style.display==='none'||style.visibility==='hidden'||node.hidden)continue;
    const individual=isSelectionControl(node);
    const actions=individual?[node]:node.querySelectorAll(selectionActionSelector);
    if(!actions.length||actions.length>30)continue;
    const rect=node.getBoundingClientRect();
    const dx=Math.max(rect.left-selection.right,selection.left-rect.right,0);
    const dy=Math.max(rect.top-selection.bottom,selection.top-rect.bottom,0);
    if(!rect.width||!rect.height||rect.width>=win.innerWidth*.96&&rect.height>=win.innerHeight*.65||dx>180||dy>160)continue;
    if(individual){solo=node;continue;}
    if([...providers.keys()].some(child=>node.contains(child)))break;
    register(node);solo=null;break;
   }
   if(solo)register(solo);
  }
  changed.clear();
 }
 function insideExcluded(node){return !!(node.closest(excluded)||node.getRootNode().host?.closest(excluded));}
 function updateActions(foreign){
  const actions=[], hidden=new Set(), offeredByDock=new Map();
  for(const [node,provider] of providers){
   if(!node.isConnected){providers.delete(node);continue;}
   const owner=owners.describe(node,provider.host,provider.origin);
   const key=!provider.host&&owner.group&&owner.group!==provider.key?owner.group+'/'+provider.key:provider.key;
   const own=readSelectionActions(node,key,offeredSelectionAction,provider.key);
   if(!providerEnabled(node,{...provider,...owner})){for(const action of own)hidden.add(action.node);continue;}
   for(const action of own)actions.push({...action,group:owner.group||provider.key,sourceName:owner.name});
   if(foreign)continue;
   let any=false;
   for(const action of own){
    if(!showSelectionAction(action,settings))hidden.add(action.node);
    else any=true;
   }
   offeredByDock.set(node, any);
  }
  for(const action of marked)if(!hidden.has(action))action.removeAttribute('data-awm-selection-hidden');
  for(const action of hidden)if(!marked.has(action))action.setAttribute('data-awm-selection-hidden','');
  marked.clear();
  for(const action of hidden)marked.add(action);
  setCapturedSelectionActions(doc,actions);
  return offeredByDock;
 }
 function position(range){
  const vv=win.visualViewport,left=vv?.offsetLeft||0,top=vv?.offsetTop||0,width=vv?.width||win.innerWidth,height=vv?.height||win.innerHeight,gap=8;
  toolbar.style.maxWidth=Math.max(1,width-gap*2)+'px';toolbar.style.maxHeight=Math.max(1,height-gap*2)+'px';toolbar.style.overflowY='auto';
  const size=toolbar.getBoundingClientRect(),rects=range?[...range.getClientRects()].filter(r=>r.height&&r.bottom>top&&r.top<top+height):[];
  const first=rects[0]||range?.getBoundingClientRect();
  const last=rects.at(-1)||first;
  let x=first?first.left+first.width/2-size.width/2:left+(width-size.width)/2;
  let y=last?last.bottom+12:top+height-size.height-18;
  if(y+size.height>top+height-gap&&first)y=first.top-size.height-12;
  toolbar.style.left=Math.round(Math.max(left+gap,Math.min(x,left+width-size.width-gap)))+'px';
  toolbar.style.top=Math.round(Math.max(top+gap,Math.min(y,top+height-size.height-gap)))+'px';
  // Themes can give body a transformed containing block. Correct this toolbar's
  // coordinates in place without changing the theme or borrowing a plugin host.
  const placed=toolbar.getBoundingClientRect(),sx=placed.width/toolbar.offsetWidth||1,sy=placed.height/toolbar.offsetHeight||1;
  const desiredX=parseFloat(toolbar.style.left),desiredY=parseFloat(toolbar.style.top);
  if(Math.abs(placed.left-desiredX)>1)toolbar.style.left=desiredX+(desiredX-placed.left)/sx+'px';
  if(Math.abs(placed.top-desiredY)>1)toolbar.style.top=desiredY+(desiredY-placed.top)/sy+'px';
 }
 function update(){
  frame=0;if(stopped||pressed)return;mount();
  for(const [scope,entry] of shadows){
   if(scope.host.isConnected)entry.connected=true;
   else if(entry.connected){entry.observer.disconnect();shadows.delete(scope);}
  }
  if(saved&&!valid(saved)){blocked=saved.range;saved=null;suspended=true;paint?.clear();}
  const selected=liveRange();
  if(selected&&!sameRange(blocked,selected.range)){
   saved=selected;suspended=false;
  }
  if(selected&&!suspended)paint?.set(selected.body);else if(!pressed)paint?.clear();
  // Keep independently owned readers and selection surfaces callable outside
  // the chat without subjecting those actions to the fish toolbar display.
  const nativeSelection=win.getSelection(),foreign=(!selected&&nativeSelection?.rangeCount&&!nativeSelection.isCollapsed)||doc.activeElement?.tagName==='IFRAME';
  const chatActive=!foreign&&!suspended&&!!saved;
  discover(chatActive?saved:null);
  for(const [node,{anchor,slot}] of mounts){
   if(foreign&&node.parentElement===slot)anchor.before(node);
   else if(!foreign&&node.parentElement!==slot&&node.isConnected)slot.append(node);
  }
  const offeredByDock=updateActions(foreign);
  let any=false;
  let standalone=false;
  for(const [node,{slot}] of mounts){
   const style=win.getComputedStyle(node);
   slot.hidden=node.parentElement!==slot||!offeredByDock.get(node)||node.hidden||style.display==='none'||style.visibility==='hidden';
   any||=!slot.hidden;
   if(!slot.hidden && node.matches('#awmInlineSelection,#pk-snip-action-menu,[data-selection-standalone]'))standalone=true;
  }
  const editing=doc.querySelector('#chat [data-awm-editor]');
  const wanted=new Set();
  if(chatActive&&!editing){
   const maximum=(win.visualViewport?.width||win.innerWidth)-28;
   for(const [node,offered] of offeredByDock){
    if(!offered||mounts.has(node)||node.hidden)continue;
    const computed=win.getComputedStyle(node);
    if(computed.display==='none'||computed.visibility==='hidden'||!node.getBoundingClientRect().height)continue;
    overlays.reserve(node,isSelectionControl(node),Math.max(30,maximum));
    wanted.add(node);
   }
  }
  overlays.releaseMissing(wanted);
  any||=wanted.size>0;
  // Paragraph-tap editing and the repo's explicit picking mode remain available.
  const show=any&&!editing&&!suspended&&(saved||standalone);
  toolbar.hidden=!show;if(show){position(saved?.range);overlays.align();}
 }
 function schedule(){if(!stopped&&!frame)frame=win.requestAnimationFrame(update);}
 function selectionChanged(){
  const record=liveRange();
  if(!pressed&&!record)saved=null;
  schedule();
 }
 function down(event){
  const path=event.composedPath();
  const overlay=overlays.contains(path);
  if(!path.includes(toolbar)&&!overlay){
   thaw();
   if(event.target.closest?.('#chat .mes_text')){blocked=null;suspended=false;}
   if(!event.target.closest?.('#chat .mes_text')){blocked=liveRange()?.range||saved?.range||null;suspended=true;saved=null;toolbar.hidden=true;overlays.releaseMissing(new Set());paint?.clear();}
   return;
  }
  freeze();win.clearTimeout(pressTimer);pressTimer=win.setTimeout(thaw,1200);
  // Runs before document/root delegates, without stopping their event flow.
  // Preserve the native Range on Android when pressing an action collapses it.
  if(valid(saved)&&!liveRange()){
   const selection=win.getSelection();selection.removeAllRanges();selection.addRange(saved.range.cloneRange());
  }
  if(overlay||path.some(node=>node.nodeType===1&&node.matches(selectionActionSelector)))event.preventDefault();
 }
 function freeze(){
  if(pressed)return;pressed=true;
  for(const {slot} of mounts.values()){slot.style.width=slot.offsetWidth+'px';slot.style.height=slot.offsetHeight+'px';slot.style.flex='0 0 auto';}
  toolbar.style.width=toolbar.offsetWidth+'px';toolbar.style.height=toolbar.offsetHeight+'px';
 }
 function thaw(){
  if(!pressed)return;pressed=false;win.clearTimeout(pressTimer);
  for(const {slot} of mounts.values()){slot.style.removeProperty('width');slot.style.removeProperty('height');slot.style.removeProperty('flex');}
  toolbar.style.removeProperty('width');toolbar.style.removeProperty('height');selectionChanged();
 }
 function up(){if(!pressed)return;win.clearTimeout(pressTimer);pressTimer=win.setTimeout(thaw,450);}
 function clicked(){if(pressed){win.clearTimeout(pressTimer);pressTimer=win.setTimeout(thaw,0);}}
 function reset(){blocked=liveRange()?.range||saved?.range||null;saved=null;suspended=true;changed.clear();toolbar.hidden=true;overlays.releaseMissing(new Set());paint?.clear();schedule();}
 function selectStart(event){
  if(event.target.closest?.('#chat .mes_text')){
   blocked=null;suspended=false;schedule();
  }
 }
 const structural=dockable+','+declared;
 function mutations(records){
  const inspect=!suspended&&!!(saved||liveRange());
  let dirty=false;
  const track=node=>{
   if(!node||node.nodeType!==1||node.matches('style,script,link,meta')||node.closest('[data-awm-selection-settings]'))return;
   if(node.shadowRoot)observeShadow(node.shadowRoot);
   if(node.matches(structural)||node.querySelector(structural))dirty=true;
   if(inspect&&!insideExcluded(node)){
    changed.add(node);dirty=true;
    // An extension can append a prepared wrapper with the floating
    // toolbar and all of its actions already inside it.
    let count=0;
    for(const child of node.querySelectorAll('[role="toolbar"],[role="menu"],'+selectionActionSelector)){
     changed.add(child);
     if(++count>=64)break;
    }
   }
  };
  for(const record of records){
   if(record.attributeName?.startsWith('data-awm-selection-'))continue;
   const node=record.target.nodeType===1?record.target:record.target.parentElement;
   if(node?.closest('[data-awm-selection-settings]'))continue;
   for(const [provider,details] of providers)if(provider===node||provider.contains(node)||details.host===node){dirty=true;break;}
   if(record.type==='childList'){
    for(const added of record.addedNodes)track(added);
    for(const removed of record.removedNodes){
     if(removed.nodeType!==1)continue;
     for(const [provider,details] of providers)if(removed===provider||removed.contains(provider)||removed===details.host||removed.contains(details.host ?? null)){dirty=true;break;}
    }
   }else if(inspect||node?.matches(structural+', [data-selection-enabled],[data-extension-id]'))track(node);
  }
  if(dirty)schedule();
 }
 function observeShadow(root,origin=null){
  if(shadows.has(root))return;
  const observer=new win.MutationObserver(mutations);
  observer.observe(root,{childList:true,subtree:true,attributes:true,characterData:true});
  shadows.set(root,{observer,origin});
  for(const node of root.querySelectorAll('[role="toolbar"],[role="menu"],'+selectionActionSelector))changed.add(node);
  schedule();
 }
 const restoreShadow=trackSelectionShadows(win,observeShadow);
 for(const node of doc.querySelectorAll('*'))if(node.shadowRoot)observeShadow(node.shadowRoot);
 const bodyObserver=new win.MutationObserver(mutations);
 bodyObserver.observe(doc.body,{childList:true,subtree:true,attributes:true,characterData:true});
 bodyObserver.observe(doc.documentElement,{childList:true});
 const resize=new win.ResizeObserver(schedule);resize.observe(toolbar);
 doc.addEventListener('selectionchange',selectionChanged);
 doc.addEventListener(selectionSettingsChanged,schedule);
 doc.addEventListener('selectstart',selectStart,true);
 win.addEventListener('pointerdown',down,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',up,true);
 win.addEventListener('click',clicked,true);win.addEventListener('touchend',clicked,true);
 doc.addEventListener('scroll',schedule,true);win.addEventListener('resize',schedule);
 win.visualViewport?.addEventListener('resize',schedule);win.visualViewport?.addEventListener('scroll',schedule);
 const c=context(),source=c.eventSource,events=['CHAT_CHANGED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED'].map(key=>c.eventTypes?.[key]).filter(Boolean);
 const extensionEvents=['EXTENSION_SETTINGS_LOADED','EXTENSIONS_UPDATED'].map(key=>c.eventTypes?.[key]).filter(Boolean);
 for(const event of events)source?.on?.(event,reset);
 for(const event of extensionEvents)source?.on?.(event,schedule);
 function dispose(){
  if(stopped)return;stopped=true;win.cancelAnimationFrame(frame);win.clearTimeout(pressTimer);
  bodyObserver.disconnect();resize.disconnect();restoreShadow();overlays.dispose();
  for(const {observer} of shadows.values())observer.disconnect();
  for(const [node,{anchor,slot}] of mounts){
   if(node.parentElement===slot&&anchor.isConnected)anchor.replaceWith(node);else anchor.remove();
  }
  for(const action of marked)action.removeAttribute('data-awm-selection-hidden');
  setCapturedSelectionActions(doc,[]);
  toolbar.remove();style.remove();paint?.dispose();doc.removeEventListener('selectionchange',selectionChanged);
  doc.removeEventListener(selectionSettingsChanged,schedule);
  doc.removeEventListener('selectstart',selectStart,true);
  win.removeEventListener('pointerdown',down,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',up,true);
  win.removeEventListener('click',clicked,true);win.removeEventListener('touchend',clicked,true);
  doc.removeEventListener('scroll',schedule,true);win.removeEventListener('resize',schedule);
  win.visualViewport?.removeEventListener('resize',schedule);win.visualViewport?.removeEventListener('scroll',schedule);
  for(const event of events)source?.removeListener?.(event,reset);
  for(const event of extensionEvents)source?.removeListener?.(event,schedule);
  if(win.__awmSelectionToolbarCleanup===dispose)delete win.__awmSelectionToolbarCleanup;
 }
 win.__awmSelectionToolbarCleanup=dispose;schedule();return dispose;
}

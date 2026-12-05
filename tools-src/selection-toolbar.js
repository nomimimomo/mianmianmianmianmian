// A single presentation surface for the existing selection actions. Original
// roots stay intact: their delegated handlers and private selected-text state
// must not be replaced by cloned buttons or synthetic click forwarding.
import {selectionSettingsChanged,showSelectionAction} from './selection-actions.js';

export function startSelectionToolbar({document:doc=document,window:win=window,paint=null,settings={}}={}){
 win.__awmSelectionToolbarCleanup?.();
 const ids=['awmInlineSelection','be-float-bar','pk-repo-selection','pk-snip-action-menu'];
 const toolbar=doc.createElement('div');toolbar.id='awmSelectionToolbar';toolbar.hidden=true;
 toolbar.setAttribute('role','toolbar');toolbar.setAttribute('aria-label','鱼板面划线操作');
 const style=doc.createElement('style');style.id='awm-selection-toolbar-style';
 style.textContent=`
 #awmSelectionToolbar{position:fixed!important;z-index:2147483646!important;display:flex;flex-wrap:wrap;align-items:center;gap:2px;box-sizing:border-box;width:max-content;max-width:calc(100vw - 16px);padding:4px;border:1px solid var(--SmartThemeBorderColor,#b8aabe);border-radius:10px;background:var(--SmartThemeBlurTintColor,#eee);color:var(--SmartThemeBodyColor,#333);box-shadow:0 3px 14px #0003;pointer-events:auto;user-select:none;-webkit-user-select:none;touch-action:manipulation;isolation:isolate}
 #awmSelectionToolbar[hidden]{display:none!important}
 #awmSelectionToolbar .awm-selection-slot{display:flex;align-items:center;max-width:100%;min-width:0}
 #awmSelectionToolbar .awm-selection-slot>:is(#awmInlineSelection,#pk-repo-selection,#be-float-bar,#pk-snip-action-menu){position:static!important;inset:auto!important;transform:none!important;translate:none!important;margin:0!important;padding:0!important;max-width:100%!important;min-width:0!important;width:auto!important;height:auto!important;flex-wrap:wrap!important;gap:2px!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;color:inherit!important;pointer-events:auto!important}
 #awmSelectionToolbar #awmInlineSelection[hidden]{display:none!important}
 #awmSelectionToolbar :is(#pk-repo-selection,#pk-snip-action-menu):not(.show){display:none!important}
 #awmSelectionToolbar #be-float-bar:not(.show){display:none!important}
 #awmSelectionToolbar button{box-sizing:border-box;display:inline-flex!important;align-items:center;justify-content:center;gap:4px;flex-direction:row!important;height:30px!important;width:auto!important;min-height:30px!important;min-width:30px!important;max-width:100%;margin:0!important;padding:3px 6px!important;white-space:nowrap;border:0!important;border-radius:5px!important;background:transparent!important;color:inherit!important;font-size:12px!important;line-height:1.25!important;touch-action:manipulation}
 #awmSelectionToolbar button svg{width:14px!important;height:14px!important;flex:none}
 #awmSelectionToolbar button:hover{background:color-mix(in srgb,currentColor 9%,transparent)!important}
 #awmSelectionToolbar button:focus-visible{outline:2px solid var(--SmartThemeQuoteColor,#9b7da6);outline-offset:-2px}
 #awmSelectionToolbar button:disabled{opacity:.4!important}
 #awmSelectionToolbar :is([hidden],[data-awm-selection-hidden],.pk-action-divider,.be-fbtn-divider){display:none!important}
 #awmSelectionToolbar #be-float-bar{animation:none!important}
 #awmSelectionToolbar #be-float-bar::after{display:none}
 @media(pointer:coarse){#awmSelectionToolbar{gap:0;padding:2px}#awmSelectionToolbar button{height:38px!important;min-height:38px!important;min-width:38px!important}}
 `;
 doc.head.append(style);doc.body.append(toolbar);
 const mounts=new Map();let saved=null,blocked=null,suspended=false,frame=0,stopped=false,pressed=false,pressTimer=0,layer=null;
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
 function visible(node){
  let hasAction=false;
  for(const button of node.querySelectorAll('button')){
   const enabled=showSelectionAction(button,settings);
   button.toggleAttribute('data-awm-selection-hidden',!enabled);
   if(enabled&&!button.hidden&&button.style.display!=='none')hasAction=true;
  }
  return hasAction&&!node.hidden&&(node.id==='awmInlineSelection'||node.classList.contains('show'));
 }
 function mount(){
  for(const id of ids){
   const node=doc.getElementById(id),old=mounts.get(id);
   if(old&&old.node!==node){old.observer.disconnect();old.anchor.remove();old.slot.remove();mounts.delete(id);}
   if(!node||mounts.has(id))continue;
   const anchor=doc.createComment('awm-selection-original:'+id);node.before(anchor);
   const observer=new win.MutationObserver(schedule);
   observer.observe(node,{attributes:true,attributeFilter:['class','style','hidden'],childList:true,subtree:true});
   const slot=doc.createElement('div');slot.className='awm-selection-slot';slot.append(node);
   mounts.set(id,{node,anchor,observer,slot});toolbar.append(slot);
  }
  const next=doc.getElementById('pk-layer');
  if(next!==layer){layerObserver.disconnect();layer=next;if(layer)layerObserver.observe(layer,{childList:true});}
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
  if(saved&&!valid(saved)){blocked=saved.range;saved=null;suspended=true;paint?.clear();}
  const selected=liveRange();
  if(selected&&!sameRange(blocked,selected.range)){saved=selected;suspended=false;}
  if(selected&&!suspended)paint?.set(selected.body);else if(!pressed)paint?.clear();
  // BookExcerpt also works in its reader and same-origin iframes. Keep those
  // non-chat surfaces on their original lifecycle rather than hiding them.
  const nativeSelection=win.getSelection(),foreign=(!selected&&nativeSelection?.rangeCount&&!nativeSelection.isCollapsed)||doc.activeElement?.tagName==='IFRAME';
  const book=mounts.get('be-float-bar');
  if(book){
   if(foreign&&book.node.parentElement===book.slot&&book.anchor.isConnected)book.anchor.before(book.node);
   else if(!foreign&&book.node.parentElement!==book.slot&&book.node.isConnected)book.slot.append(book.node);
  }
  const inline=mounts.get('awmInlineSelection')?.node;
  const picking=mounts.get('pk-snip-action-menu')?.node;
  let any=false;
  for(const {node,slot} of mounts.values()){
   slot.hidden=node.parentElement!==slot||!node.isConnected||!visible(node);
   any||=!slot.hidden;
  }
  const editing=doc.querySelector('#chat [data-awm-editor]');
  // Paragraph-tap editing and the repo's explicit picking mode remain available.
  const show=any&&!editing&&!suspended&&(saved||inline&&!mounts.get(inline.id).slot.hidden||picking&&!mounts.get(picking.id).slot.hidden);
  toolbar.hidden=!show;if(show)position(saved?.range);
 }
 function schedule(){if(!stopped&&!frame)frame=win.requestAnimationFrame(update);}
 function selectionChanged(){if(!pressed&&!liveRange()){saved=null;}schedule();}
 function down(event){
  if(!toolbar.contains(event.target)){
   thaw();
   if(event.target.closest?.('#chat .mes_text')){blocked=null;suspended=false;}
   if(!event.target.closest?.('#chat .mes_text')){blocked=liveRange()?.range||saved?.range||null;suspended=true;saved=null;toolbar.hidden=true;paint?.clear();}
   return;
  }
  freeze();win.clearTimeout(pressTimer);pressTimer=win.setTimeout(thaw,1200);
  // Runs before document/root delegates, without stopping their event flow.
  // Preserve the native Range on Android when pressing an action collapses it.
  if(valid(saved)&&!liveRange()){
   const selection=win.getSelection();selection.removeAllRanges();selection.addRange(saved.range.cloneRange());
  }
  if(event.target.closest('button'))event.preventDefault();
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
 function reset(){blocked=liveRange()?.range||saved?.range||null;saved=null;suspended=true;toolbar.hidden=true;paint?.clear();schedule();}
 function selectStart(event){if(event.target.closest?.('#chat .mes_text')){blocked=null;suspended=false;schedule();}}
 const bodyObserver=new win.MutationObserver(schedule),layerObserver=new win.MutationObserver(schedule);
 bodyObserver.observe(doc.body,{childList:true});
 const resize=new win.ResizeObserver(schedule);resize.observe(toolbar);
 doc.addEventListener('selectionchange',selectionChanged);
 doc.addEventListener(selectionSettingsChanged,schedule);
 doc.addEventListener('selectstart',selectStart,true);
 win.addEventListener('pointerdown',down,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',up,true);
 win.addEventListener('click',clicked,true);win.addEventListener('touchend',clicked,true);
 doc.addEventListener('scroll',schedule,true);win.addEventListener('resize',schedule);
 win.visualViewport?.addEventListener('resize',schedule);win.visualViewport?.addEventListener('scroll',schedule);
 const c=context(),source=c.eventSource,events=['CHAT_CHANGED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED'].map(key=>c.eventTypes?.[key]).filter(Boolean);
 for(const event of events)source?.on?.(event,reset);
 function dispose(){
  if(stopped)return;stopped=true;win.cancelAnimationFrame(frame);win.clearTimeout(pressTimer);
  bodyObserver.disconnect();layerObserver.disconnect();resize.disconnect();
  for(const {node,anchor,observer,slot} of mounts.values()){
   observer.disconnect();
   for(const button of node.querySelectorAll('[data-awm-selection-hidden]'))button.removeAttribute('data-awm-selection-hidden');
   if(node.parentElement===slot&&anchor.isConnected)anchor.replaceWith(node);else anchor.remove();
  }
  toolbar.remove();style.remove();paint?.dispose();doc.removeEventListener('selectionchange',selectionChanged);
  doc.removeEventListener(selectionSettingsChanged,schedule);
  doc.removeEventListener('selectstart',selectStart,true);
  win.removeEventListener('pointerdown',down,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',up,true);
  win.removeEventListener('click',clicked,true);win.removeEventListener('touchend',clicked,true);
  doc.removeEventListener('scroll',schedule,true);win.removeEventListener('resize',schedule);
  win.visualViewport?.removeEventListener('resize',schedule);win.visualViewport?.removeEventListener('scroll',schedule);
  for(const event of events)source?.removeListener?.(event,reset);
  if(win.__awmSelectionToolbarCleanup===dispose)delete win.__awmSelectionToolbarCleanup;
 }
 win.__awmSelectionToolbarCleanup=dispose;schedule();return dispose;
}

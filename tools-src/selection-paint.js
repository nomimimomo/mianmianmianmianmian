// Selection-paint fallback for mobile Chromium; this does not diagnose the device bug.
// Only the browser's highlighted glyphs change. Source text and Range stay intact.
let instance=0;
export function createSelectionPaint({document:doc=document,window:win=window}={}){
 let marker;
 do{marker='awm-selection-paint-'+(++instance);}while(doc.querySelector('.'+marker));
 let current=null,originalClass=null,style=null,disposed=false;
 function clear(){
  if(!current)return;
  const body=current;current=null;
  body.classList.remove(marker);
  const previous=String(originalClass||'').trim().split(/\s+/).filter(Boolean);
  // Preserve other plugins' intervening class changes. Otherwise restore the exact attribute.
  if(previous.length===body.classList.length&&previous.every(name=>body.classList.contains(name))){
   if(originalClass===null)body.removeAttribute('class');else body.setAttribute('class',originalClass);
  }
  originalClass=null;
 }
 function ensureStyle(){
  if(style)return;
  style=doc.createElement('style');style.dataset.awmSelectionPaint=marker;
  style.textContent=`
 #chat .mes_text.${marker}::selection,
 #chat .mes_text.${marker} *::selection{
  color:#17212b!important;background-color:#cfe2ff!important;text-shadow:none!important;
 }
 /* Selection must never reveal the original text hidden by screenshot masks. */
 #chat .mes_text.${marker} .mh-mask[data-style="black"]::selection,
 #chat .mes_text.${marker} .mh-mask[data-style="black"] *::selection{
  color:transparent!important;background-color:#000!important;text-shadow:none!important;
 }
 #chat .mes_text.${marker} .mh-mask[data-style="mosaic"]::selection,
 #chat .mes_text.${marker} .mh-mask[data-style="mosaic"] *::selection{
  color:transparent!important;background-color:#888!important;text-shadow:none!important;
 }`;
  doc.head.append(style);
 }
 function set(body){
  if(disposed)return false;
  if(!body?.isConnected||body.ownerDocument!==doc||!body.matches?.('#chat .mes[mesid] .mes_text')){clear();return false;}
  if(body===current)return true;
  clear();ensureStyle();current=body;originalClass=body.getAttribute('class');body.classList.add(marker);return true;
 }
 return {set,clear,dispose(){if(disposed)return;clear();style?.remove();style=null;disposed=true;}};
}

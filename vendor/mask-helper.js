// Display-only screenshot masking. Identity rows and preferences live in C/U settings.
export function createMaskHelper(env) {
 const {window,document,MutationObserver,setTimeout,clearTimeout}=env;
 const doc=document,selector='.mes_text, .ch_name, .name_text, .mes .timestamp';
 let active=false,disposed=false,chat=null,timer=null,rendering=false;
 const pending=new Set(),subscriptions=[];
 const style=doc.createElement('style');style.id='awm-mask-render-style';
 style.textContent=`
 .mh-mask{display:inline!important;padding:0!important;margin:0!important;border:0!important}
 .mh-mask[data-style="blur"]{display:inline-block!important;filter:blur(5px)!important}
 .mh-mask[data-style="black"]{background:#000!important;color:transparent!important;-webkit-text-fill-color:transparent!important;border-radius:3px}
 .mh-mask[data-style="mosaic"]{background:repeating-conic-gradient(#888 0% 25%,#aaa 0% 50%) 0/6px 6px!important;color:transparent!important;-webkit-text-fill-color:transparent!important}
 .mh-mask[data-style="text"],.mh-mask[data-style="emoji"]{filter:none!important;color:inherit!important;-webkit-text-fill-color:currentColor!important}`;
 doc.head.append(style);
 const originals=new WeakMap();
 const targets=()=>{
  const bound=env.boundTargets?.()||[],blocked=env.blockedWords?.()||new Set();
  const words=new Set(bound.map(item=>item.word));
  const legacy=window.SillyTavern?.getContext?.()?.extensionSettings?.mask_helper_manual_data?.manual||[];
  return [...bound,...legacy.filter(item=>item?.on&&!words.has(item.word)&&!blocked.has(item.word))]
   .filter(item=>typeof item.word==='string'&&item.word.trim()).sort((a,b)=>b.word.length-a.word.length);
 };
 function containers(root){return [...(root?.matches?.(selector)?[root]:[]),...root?.querySelectorAll?.(selector)||[]].filter(el=>!el.closest('[data-awm-editor]'));}
 function clear(root){
  for(const span of root?.querySelectorAll?.('.mh-mask')||[])span.replaceWith(doc.createTextNode(originals.get(span)??span.dataset.original??span.textContent));
  for(const el of root?.querySelectorAll?.('[data-mh-masked]')||[])delete el.dataset.mhMasked;
  root?.normalize?.();
 }
 function paint(el,list,pattern){
  clear(el);if(!list.length)return;
  const walker=doc.createTreeWalker(el,4,{acceptNode(node){return node.parentElement?.closest('script,style,textarea,input,select,[contenteditable=true],.mh-mask')?2:1;}}),nodes=[];
  while(walker.nextNode())nodes.push(walker.currentNode);
  for(const node of nodes){
   const text=node.nodeValue,re=new RegExp(pattern,'g');let match,last=0,fragment;
   while((match=re.exec(text))){
    fragment??=doc.createDocumentFragment();
    fragment.append(doc.createTextNode(text.slice(last,match.index)));
    const item=list.find(value=>value.word===match[0]),span=doc.createElement('span');
    span.className='mh-mask';span.dataset.style=item.style||'text';originals.set(span,match[0]);
    // Never write replacement text back to the chat model or chat files.
    span.textContent=['text','emoji'].includes(item.style)?String(item.custom||(item.style==='emoji'?'🌸':'XX')):match[0];
    fragment.append(span);last=match.index+match[0].length;
   }
   if(fragment){fragment.append(doc.createTextNode(text.slice(last)));node.replaceWith(fragment);}
  }
 }
 let hasMasked=false;
 function render(roots){
  if(disposed||!chat||rendering)return;
  if(!active&&!hasMasked)return;
  rendering=true;
  try{
   const list=active?targets():[],pattern=list.map(item=>item.word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
   for(const root of roots){
    if(!root?.isConnected)continue;
    if(!active){
     if(root.querySelector?.('.mh-mask,[data-mh-masked]'))clear(root);
     if(root===chat)hasMasked=false;
    }else{
     for(const el of containers(root))paint(el,list,pattern);
     if(list.length)hasMasked=true;
    }
   }
  }finally{
   // Drain only our synchronous DOM edits. Later real edits must always be observed.
   observer.takeRecords();rendering=false;
  }
 }
 function schedule(root=chat){
  if(disposed||!active||!root)return;pending.add(root);
  if(timer!==null)return;
  timer=setTimeout(()=>{timer=null;const roots=pending.has(chat)?[chat]:[...pending];pending.clear();render(roots);},32);
 }
 const observer=new MutationObserver(records=>{
  if(!active||rendering)return;
  for(const record of records){const node=record.target.nodeType===1?record.target:record.target.parentElement;
   // A native message edit can replace text inside an already masked container.
   const container=node?.closest?.(selector);schedule(container||node||chat);
  }
 });
 function connect(){
  const next=doc.getElementById('chat');
  if(next===chat)return;
  observer.disconnect();if(chat&&hasMasked)clear(chat);chat=next;
  hasMasked=Boolean(chat?.querySelector?.('.mh-mask,[data-mh-masked]'));
  if(chat)observer.observe(chat,{childList:true,subtree:true,characterData:true});
  schedule();
 }
 const hostObserver=new MutationObserver(connect);
 hostObserver.observe(doc.body,{childList:true});
 const parent=doc.getElementById('chat')?.parentElement;
 if(parent&&parent!==doc.body)hostObserver.observe(parent,{childList:true});
 function refresh(){connect();if(chat)render([chat]);}
 function setMasking(on){
  if(disposed)return;
  if(on&&!targets().length)throw Error('没有启用的打码名字，请在 C/U 名字管理中添加或开启匹配词');
  const previous=active;active=!!on;
  try{refresh();}catch(error){active=previous;if(!active&&chat)clear(chat);throw error;}
  env.onMaskChange?.();
  return active;
 }
 const ctx=window.SillyTavern?.getContext?.()||{},types=env.tavern_events||ctx.eventTypes||{};
 for(const key of ['CHAT_CHANGED','CHARACTER_EDITED','PERSONA_CHANGED','USER_AVATAR_CHANGED','MESSAGE_RECEIVED','MESSAGE_SENT','MESSAGE_EDITED','CHARACTER_MESSAGE_RENDERED','USER_MESSAGE_RENDERED','MESSAGE_SWIPED']){
  if(!types[key])continue;
  if(env.eventOn){const subscription=env.eventOn(types[key],refresh);if(subscription?.stop)subscriptions.push(()=>subscription.stop());}
  else if(ctx.eventSource?.on){ctx.eventSource.on(types[key],refresh);subscriptions.push(()=>ctx.eventSource.removeListener?.(types[key],refresh));}
 }
 connect();
 return {active:()=>active,toggle:()=>setMasking(!active),refresh,mount(){},async dispose(){
  if(disposed)return;active=false;clearTimeout(timer);pending.clear();observer.disconnect();hostObserver.disconnect();
  for(const stop of subscriptions)stop();if(chat)clear(chat);style.remove();disposed=true;env.onMaskChange?.();
 }};
}

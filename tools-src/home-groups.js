let stop=null;
export function applyHomeGroups(enabled){
 stop?.();stop=null;if(!enabled)return;
 const lists=new Map();let queued=false,disposed=false;
 function restore(list,state){const fragment=document.createDocumentFragment();for(const el of [...list.querySelectorAll('.recentChat')].sort((a,b)=>(state.order.get(a)||0)-(state.order.get(b)||0))){el.classList.toggle('hidden',state.hidden.get(el)===true);fragment.append(el);}for(const el of [...list.children])if(!el.dataset.awmHomeGroup)fragment.append(el);list.replaceChildren(fragment);delete list.dataset.grouped;delete list.dataset.awmHomeGrouped;}
 function group(list){
  if(list.dataset.grouped&&!list.dataset.awmHomeGrouped)return;
  let state=lists.get(list);if(!state){state={hidden:new WeakMap(),order:new WeakMap(),next:0,open:new Map()};lists.set(list,state);}
  if(list.dataset.awmHomeGrouped)restore(list,state);
  const rows=[...list.children].filter(el=>el.classList.contains('recentChat'));
  const groups=new Map();for(const row of rows){state.hidden.set(row,row.classList.contains('hidden'));row.classList.remove('hidden');if(!state.order.has(row))state.order.set(row,++state.next);const name=row.querySelector('.characterName')?.textContent?.trim()||'?';const avatar=row.querySelector('.avatar img')?.getAttribute('src')||'';const key=avatar||name;if(!groups.has(key))groups.set(key,{name,avatar,rows:[]});groups.get(key).rows.push(row);}
  if(groups.size<2)return;
  const fragment=document.createDocumentFragment();for(const [key,g]of groups){const header=document.createElement('button');header.type='button';header.dataset.awmHomeGroup='header';header.style.cssText='display:flex;align-items:center;gap:8px;width:100%;padding:8px 6px;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer';const img=document.createElement('img');img.src=g.avatar;img.alt='';img.style.cssText='width:24px;height:24px;border-radius:50%;object-fit:cover';const name=document.createElement('strong');name.textContent=g.name;const count=document.createElement('small');count.textContent='('+g.rows.length+')';const arrow=document.createElement('span');arrow.style.marginInlineStart='auto';const wrap=document.createElement('div');wrap.dataset.awmHomeGroup='rows';let open=state.open.get(key)||false;const update=()=>{wrap.hidden=!open;header.setAttribute('aria-expanded',String(open));arrow.textContent=open?'▾':'▸';};header.onclick=()=>{open=!open;state.open.set(key,open);update();};header.append(img,name,count,arrow);for(const row of g.rows)wrap.append(row);update();fragment.append(header,wrap);}
  const extras=[...list.children].filter(el=>!el.classList.contains('recentChat'));list.replaceChildren(fragment,...extras);list.dataset.grouped='1';list.dataset.awmHomeGrouped='1';
 }
 function scan(){queued=false;if(disposed)return;observer.disconnect();for(const list of lists.keys())if(!list.isConnected)lists.delete(list);for(const list of document.querySelectorAll('.recentChatList'))group(list);observer.observe(document.body,{childList:true,subtree:true});}
 const observer=new MutationObserver(records=>{if(queued||!records.some(r=>(r.target.closest?.('.recentChatList')&&!r.target.closest?.('[data-awm-home-group=header]'))||[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches?.('.recentChatList')||n.querySelector?.('.recentChatList')))))return;queued=true;requestAnimationFrame(scan);});
 const showMore=event=>{const list=event.target.closest?.('.showMoreChats')?.closest('.recentChatList');if(!list||!lists.has(list))return;observer.disconnect();restore(list,lists.get(list));requestAnimationFrame(scan);};document.addEventListener('click',showMore,true);
 scan();stop=()=>{disposed=true;observer.disconnect();document.removeEventListener('click',showMore,true);for(const [list,state]of lists)if(list.isConnected&&list.dataset.awmHomeGrouped)restore(list,state);lists.clear();};
}

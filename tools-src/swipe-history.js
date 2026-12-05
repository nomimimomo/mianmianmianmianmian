import * as native from '/script.js';

// Complete reply snapshots are stored only in this chat's server-saved metadata.
// Native 1.19.1 emits MESSAGE_SWIPE_DELETED after splicing but before replacing mes.
export const SWIPE_HISTORY_KEY='awmSwipeHistoryV1';
export const SWIPE_HISTORY_TTL=72*60*60*1000;
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const ctx=()=>globalThis.SillyTavern?.getContext?.()||{};
const messages=()=>ctx().chat??native.chat??[];
const metadata=()=>ctx().chatMetadata??native.chat_metadata;
const uuid=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let busy=false,snapshots=new WeakMap(),regeneration=null;
const signature=m=>JSON.stringify([m.mes,m.swipe_id,m.swipes,m.swipe_info,m.extra,m.send_date,m.gen_started,m.gen_finished]);
function owner(){
 const c=ctx(),group=c.groupId||'',id=c.characterId??native.this_chid,character=c.characters?.[id]??native.characters?.[id];
 const file=String(c.getCurrentChatId?.()??native.getCurrentChatId?.()??character?.chat??'');
 if(!file||(!group&&!character?.avatar))throw Error('请先打开一个已保存的聊天');
 if(!metadata()||typeof metadata()!=='object')throw Error('聊天元数据尚未就绪');
 return {key:JSON.stringify([group,group?'':character.avatar,file]),group,file,character};
}
function assertOwner(expected){if(owner().key!==expected.key)throw Error('聊天已切换，请重新打开重 R 列表');}
const generating=()=>Boolean(native.isGenerating?.()||ctx().isGenerating?.()||native.is_send_press);
function assertWritable(){if(generating())throw Error('请等待生成结束后再操作回复版本');}
function uniqueMessageId(message){return Boolean(message._awmSwipeId)&&messages().filter(m=>m._awmSwipeId===message._awmSwipeId).length===1;}
function ensureMessageIds(){
 const groups=new Map();for(const m of messages())if(m._awmSwipeId){if(!groups.has(m._awmSwipeId))groups.set(m._awmSwipeId,[]);groups.get(m._awmSwipeId).push(m);}
 let changed=false;
 // Preserve an already-observed original, regardless of where a copy is inserted.
 // After a reload neither duplicate can prove ownership, so give both fresh ids.
 const originals=new Set();for(const group of groups.values()){const known=group.filter(m=>snapshots.has(m));if(known.length===1)originals.add(known[0]);}
 for(const m of messages())if(!m.is_user&&(!m._awmSwipeId||(groups.get(m._awmSwipeId)?.length>1&&!originals.has(m)))){m._awmSwipeId=uuid();changed=true;}
 return changed;
}
export function captureSwipeTarget(id){const m=messages()[Number(id)];if(!m||m.is_user)throw Error('找不到这一楼的角色回复');return {owner:owner(),message:m};}
function resolve(target){assertOwner(target.owner);const id=messages().indexOf(target.message);if(id<0)throw Error('原楼层已删除，请重新打开重 R 列表');return {id,message:target.message};}
function normalized(m,raw=false){
 const texts=Array.isArray(m.swipes)&&m.swipes.length?m.swipes.map(String):[String(m.mes||'')];
 const validIndex=Number.isInteger(m.swipe_id)&&m.swipe_id>=0&&m.swipe_id<texts.length;
 const index=validIndex?m.swipe_id:0,uncommitted=Number.isInteger(m.swipe_id)&&!validIndex;
 if(!raw&&!uncommitted)texts[index]=String(m.mes??texts[index]);
 const info=texts.map((_,i)=>copy(m.swipe_info?.[i]||{}));
 if(!raw&&!uncommitted)info[index]={...info[index],extra:copy(m.extra||{}),send_date:m.send_date,gen_started:m.gen_started,gen_finished:m.gen_finished};
 return {texts,info,index};
}
const activeHistory=()=>{
 const items=metadata()?.[SWIPE_HISTORY_KEY]?.items;
 return (Array.isArray(items)?items:[]).filter(item=>item&&typeof item.text==='string'&&Number.isFinite(item.deletedAt)&&item.deletedAt>Date.now()-SWIPE_HISTORY_TTL);
};
function setHistory(items){metadata()[SWIPE_HISTORY_KEY]={version:1,retentionDays:3,items};}
function historyIndex(items){
 const index=new Map();for(const item of items){if(!index.has(item.messageId))index.set(item.messageId,new Map());index.get(item.messageId).set(item.text,item);}return index;
}
function addSnapshot(items,message,data,id,index=historyIndex(items)){
 let records=index.get(message._awmSwipeId);if(!records){records=new Map();index.set(message._awmSwipeId,records);}
 let changed=false;
 data.texts.forEach((text,index)=>{
  if(records.has(text))return;
  const record={id:uuid(),deletedAt:Date.now(),messageId:message._awmSwipeId,sourceFloor:id,sourceVersion:index,text,info:copy(data.info[index]||{})};
  items.push(record);records.set(text,record);changed=true;
 });return changed;
}
// Run synchronously at event boundaries; saving is queued outside native event handlers.
// raw=true is essential during native deletion: mes still contains the removed reply.
export function observeSwipeVersions({rawMessage=null,completeMessage=null,messageId=null}={}){
 owner();
 if(regeneration){
  const r=regeneration,rows=messages(),replacement=rows[r.floor];
  if(owner().key!==r.owner.key)regeneration=null;
  else if(!rows.includes(r.message)&&rows.length===r.floor+1&&r.prefix.every((message,index)=>rows[index]===message)&&replacement&&!replacement.is_user&&replacement!==r.message){
   replacement._awmSwipeId=r.id;regeneration=null;
  }
 }
 let changed=ensureMessageIds(),items=activeHistory(),index=historyIndex(items);
 const previousItems=metadata()?.[SWIPE_HISTORY_KEY]?.items;
 if(Array.isArray(previousItems)&&items.length!==previousItems.length)changed=true;
 const rows=messages(),specific=rawMessage??completeMessage??(Number.isInteger(messageId)?rows[messageId]:null);
 const candidates=specific?[specific]:rows;
 candidates.forEach((message,candidateIndex)=>{
  if(message.is_user)return;
  const before=snapshots.get(message),fingerprint=signature(message)+'|'+message._awmSwipeId,records=index.get(message._awmSwipeId);
  if(before?.fingerprint===fingerprint&&before.texts.every(text=>records?.has(text)))return;
  const id=specific?rows.indexOf(message):candidateIndex,data=normalized(message,message===rawMessage);
  if(before){
   changed=addSnapshot(items,message,before,id,index)||changed;
   const previous=new Set(before.texts),present=new Set(data.texts);
   for(const item of index.get(message._awmSwipeId)?.values()||[])if(previous.has(item.text)&&!present.has(item.text)){item.deletedAt=Date.now();changed=true;}
  }
  // Ignore streaming partials. GENERATION_STARTED already captured the old reply.
  if(generating()&&message!==rawMessage&&message!==completeMessage)return;
  changed=addSnapshot(items,message,data,id,index)||changed;snapshots.set(message,{...data,fingerprint});
 });
 if(changed)setHistory(items);return changed;
}
export function resetSwipeObservation(){snapshots=new WeakMap();regeneration=null;}
export function beginSwipeRegeneration(type,_options,dryRun){
 regeneration=null;if(type!=='regenerate'||dryRun)return;
 const rows=messages(),message=rows.at(-1);if(!message||message.is_user)return;
 ensureMessageIds();regeneration={owner:owner(),floor:rows.length-1,prefix:rows.slice(0,-1),message,id:message._awmSwipeId};
}
export function endSwipeRegeneration(){regeneration=null;}
function checkpoint(message){snapshots.set(message,{...normalized(message),fingerprint:signature(message)+'|'+message._awmSwipeId});}
async function diskChat(expected){
 const headers=(ctx().getRequestHeaders??native.getRequestHeaders)?.();if(!headers)throw Error('酒馆聊天接口尚未就绪');
 const response=await fetch(expected.group?'/api/chats/group/get':'/api/chats/get',{method:'POST',headers,cache:'no-store',body:JSON.stringify(expected.group?{id:expected.file}:{ch_name:expected.character.name,avatar_url:expected.character.avatar,file_name:expected.file})});
 if(!response.ok)throw Error('未能回读聊天存档（'+response.status+'）');const data=await response.json();
 if(!Array.isArray(data)||!data[0]||'mes' in data[0])throw Error('聊天存档回读格式不正确');
 return {metadata:data[0].chat_metadata||{},messages:data.slice(1)};
}
async function saveVerified(expected,target){
 assertOwner(expected);const save=native.saveChatConditional??ctx().saveChat;if(typeof save!=='function')throw Error('酒馆保存接口尚未就绪');
 const expectedHistory=JSON.stringify(metadata()[SWIPE_HISTORY_KEY]),msg=target&&resolve(target),expectedMessage=msg&&JSON.stringify(msg.message);
 await save();assertOwner(expected);const disk=await diskChat(expected);assertOwner(expected);
 if(JSON.stringify(disk.metadata[SWIPE_HISTORY_KEY])!==expectedHistory)throw Error('回复历史未保存完整，操作已停止');
 if(msg&&JSON.stringify(disk.messages[msg.id])!==expectedMessage)throw Error('回复版本保存回读不一致，操作未完成');
 return disk;
}
async function exclusive(task){if(busy)throw Error('正在处理回复版本，请稍候');busy=true;try{return await task();}finally{busy=false;}}
const fields=['mes','swipe_id','swipes','swipe_info','extra','send_date','gen_started','gen_finished'];
function captureFields(m){return Object.fromEntries(fields.map(key=>[key,{exists:Object.hasOwn(m,key),value:copy(m[key])}]))}
function restoreFields(m,saved){for(const [key,item]of Object.entries(saved)){if(item.exists)m[key]=item.value;else delete m[key];}}
function applyVersion(m,texts,info,index){
 m.swipes=texts;m.swipe_info=info;m.swipe_id=index;m.mes=texts[index];
 const selected=info[index]||{};m.extra=copy(selected.extra||{});
 for(const key of ['send_date','gen_started','gen_finished']){if(selected[key]!==undefined)m[key]=selected[key];else delete m[key];}
}
async function refresh(target,event='MESSAGE_SWIPED'){
 try{
  const {id,message}=resolve(target),update=ctx().updateMessageBlock??native.updateMessageBlock,element=globalThis.jQuery?.('#chat .mes[mesid="'+id+'"]');
  if(typeof native.updateMessageElement==='function'&&element?.length)native.updateMessageElement(message,{messageId:id,messageElement:element});else update?.(id,message);
  native.refreshSwipeButtons?.();await native.updateSwipeCounter?.(id,{message});
  const type=(ctx().eventTypes??native.event_types)?.[event];if(type)await(ctx().eventSource??native.eventSource)?.emit?.(type,id);
 }catch(error){console.warn('[鱼板面] 回复已保存，界面刷新未完成',error);globalThis.toastr?.warning?.('回复版本已保存，界面刷新未完成，请重新打开该聊天');}
}
// One verified save for each explicit operation. Roll back only our own unchanged state.
async function mutate(target,action){return exclusive(async()=>{
 assertWritable();const {message}=resolve(target),old=captureFields(message),oldHistory=copy(metadata()[SWIPE_HISTORY_KEY]),oldTainted=metadata().tainted;
 const result=action(message);metadata().tainted=true;checkpoint(message);const submitted=signature(message);
 try{await saveVerified(target.owner,target);}catch(error){
  try{assertOwner(target.owner);if(signature(message)===submitted){restoreFields(message,old);
   const others=activeHistory().filter(item=>item.messageId!==message._awmSwipeId),previous=(oldHistory?.items||[]).filter(item=>item.messageId===message._awmSwipeId);
   if(oldHistory===undefined&&!others.length)delete metadata()[SWIPE_HISTORY_KEY];else setHistory([...previous,...others]);
   if(oldTainted===undefined)delete metadata().tainted;else metadata().tainted=oldTainted;checkpoint(message);
  }}catch(_){}
  throw error;
 }
 await refresh(target);return result;
});}
export async function pruneSwipeHistory(){return exclusive(async()=>{
 const expected=owner(),old=metadata()[SWIPE_HISTORY_KEY];if(!old||!Array.isArray(old.items))return;
 const next=activeHistory();if(next.length===old.items.length)return;setHistory(next);
 try{await saveVerified(expected);}catch(error){try{assertOwner(expected);metadata()[SWIPE_HISTORY_KEY]=old;}catch(_){}throw error;}
});}
export async function listSwipeVersions(target){
 const {id,message}=resolve(target),data=normalized(message);
 const current=new Set(data.texts);
 return {messageId:id,versions:data.texts.map((text,index)=>({index,text,current:index===data.index})),history:uniqueMessageId(message)?activeHistory().filter(item=>item.messageId===message._awmSwipeId&&!current.has(item.text)).sort((a,b)=>b.deletedAt-a.deletedAt).map(copy):[]};
}
export function floorsWithArchivedSwipes(){
 const byId=new Map(messages().filter(message=>message._awmSwipeId).map(message=>[message._awmSwipeId,message]));
 const archived=new Set();
 for(const item of activeHistory()){
  const message=byId.get(item.messageId);
  if(message&&item.text!==message.mes&&!message.swipes?.includes(item.text))archived.add(message);
 }
 return archived;
}
export async function selectSwipeVersion(target,index,expectedText){return mutate(target,message=>{
 const data=normalized(message);checkIndex(data,index,expectedText);applyVersion(message,data.texts,data.info,index);return index;
});}
function checkIndex(data,index,expectedText){if(!Number.isInteger(index)||index<0||index>=data.texts.length||expectedText!==undefined&&data.texts[index]!==expectedText)throw Error('所选版本已变化，请重新选择');}
export async function deleteSwipeVersion(target,index,expectedText){return mutate(target,message=>{
 const data=normalized(message);checkIndex(data,index,expectedText);if(data.texts.length<2)throw Error('至少保留一个回复版本');
 const text=data.texts[index],texts=data.texts.filter((_,i)=>i!==index),info=data.info.filter((_,i)=>i!==index);
 setHistory(activeHistory().filter(item=>item.messageId!==message._awmSwipeId||item.text!==text));
 applyVersion(message,texts,info,index===data.index?Math.min(index,texts.length-1):data.index-(index<data.index?1:0));
});}
function findRecord(message,id){const record=activeHistory().find(item=>item.id===id&&item.messageId===message._awmSwipeId);if(!record||!uniqueMessageId(message))throw Error('找不到这一楼三天内的唯一历史记录');return record;}
export async function deleteHistoricalSwipe(target,id){return mutate(target,message=>{
 const record=findRecord(message,id),data=normalized(message);
 if(data.texts.includes(record.text))throw Error('这一版本已在当前列表，请从回复版本列表删除');
 setHistory(activeHistory().filter(item=>item.messageId!==message._awmSwipeId||item.text!==record.text));
});}
export async function restoreSwipeVersion(target,id,{select=false}={}){return mutate(target,message=>{
 const record=findRecord(message,id),data=normalized(message),existing=data.texts.indexOf(record.text),index=existing>=0?existing:data.texts.length;
 if(existing<0){data.texts.push(record.text);data.info.push(copy(record.info||{}));}
 applyVersion(message,data.texts,data.info,select?index:data.index);
 return {index,alreadyPresent:existing>=0};
});}
export async function keepOnlySwipeVersion(target,{index,recordId,text}={}){return mutate(target,message=>{
 const data=normalized(message);let keepText,info;
 if(recordId){const record=findRecord(message,recordId);keepText=record.text;info=copy(record.info||{});}
 else{checkIndex(data,index,text);keepText=data.texts[index];info=data.info[index];}
 setHistory(activeHistory().filter(item=>item.messageId!==message._awmSwipeId||item.text===keepText));
 applyVersion(message,[keepText],[info],0);return 0;
});}
export async function persistCapturedSwipeHistory(target){
 // Do not hold up native event emission (native may still be swapping mes).
 for(let attempt=0;attempt<100&&busy;attempt++)await new Promise(resolve=>setTimeout(resolve,30));
 return exclusive(async()=>{resolve(target);await saveVerified(target.owner);});
}
// Compatibility helpers retained for tests and callers; the manager uses observeSwipeVersions.
export function snapshotSwipeVersions(message){return normalized(message);}
export function captureNativeSwipeDeletion(target,snapshot,deletedIndex){
 const {id,message}=resolve(target),data=normalized(message,true);
 if(!snapshot||snapshot.texts.length!==data.texts.length+1||typeof snapshot.texts[deletedIndex]!=='string'||snapshot.texts.filter((_,i)=>i!==deletedIndex).some((text,i)=>text!==data.texts[i]))return false;
 ensureMessageIds();const items=activeHistory();addSnapshot(items,message,snapshot,id);setHistory(items);snapshots.set(message,copy(data));
 return items.find(item=>item.messageId===message._awmSwipeId&&item.text===snapshot.texts[deletedIndex]);
}
export async function archiveNativeSwipeDeletion(target,snapshot,deletedIndex){const record=captureNativeSwipeDeletion(target,snapshot,deletedIndex);if(!record)return false;await persistCapturedSwipeHistory(target);return true;}

import * as native from '/script.js';
import { appendRecord, branchNumbers, hasReplyText, newStore, readStore, recordKey, writeStore } from './swipe-store.js';
import { reconcileSwipeBackups } from './swipe-backups.js';

// Native 1.19.1 emits MESSAGE_SWIPE_DELETED after splicing but before replacing mes.
// The old key is only a migration source. History no longer has a separate TTL.
export const SWIPE_HISTORY_KEY='awmSwipeHistoryV1';
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const ctx=()=>globalThis.SillyTavern?.getContext?.()||{};
const messages=()=>ctx().chat??native.chat??[];
const metadata=()=>ctx().chatMetadata??native.chat_metadata;
const uuid=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const contexts=new Map();
let busy=false,scanning=false,snapshots=new WeakMap(),nativeTransitions=new WeakMap(),regeneration=null;
const signature=m=>JSON.stringify([m.mes,m.swipe_id,m.swipes,m.swipe_info,m.extra,m.send_date,m.gen_started,m.gen_finished]);
function owner(){
 const c=ctx(),group=c.groupId||'',id=c.characterId??native.this_chid,character=c.characters?.[id]??native.characters?.[id];
 const file=String(c.getCurrentChatId?.()??native.getCurrentChatId?.()??character?.chat??'');
 if(!file||(!group&&!character?.avatar))throw Error('请先打开一个已保存的聊天');
 if(!metadata()||typeof metadata()!=='object')throw Error('聊天元数据尚未就绪');
 const integrity=typeof metadata().integrity==='string'?metadata().integrity:'';
 return {key:JSON.stringify([String(group),group?'':character.avatar,file,integrity]),group,file,character,integrity};
}
function assertOwner(expected){if(owner().key!==expected.key)throw Error('聊天已切换，请重新打开重 R 列表');}
function headers(){
 const context=ctx(),get=context.getRequestHeaders??native.getRequestHeaders;
 if(typeof get!=='function')throw Error('酒馆请求接口尚未就绪');
 return get.call(context);
}
const generating=()=>Boolean(native.isGenerating?.()||ctx().isGenerating?.()||native.is_send_press);
function assertWritable(){if(generating())throw Error('请等待生成结束后再操作回复版本');}
const eligible=m=>m&&!m.is_user&&!m.is_system;
function uniqueMessageId(message){return Boolean(message._awmSwipeId)&&messages().filter(m=>m._awmSwipeId===message._awmSwipeId).length===1;}
function ensureMessageIds(){
 const groups=new Map();for(const m of messages())if(m._awmSwipeId){if(!groups.has(m._awmSwipeId))groups.set(m._awmSwipeId,[]);groups.get(m._awmSwipeId).push(m);}
 let changed=false;
 // Preserve an already-observed original, regardless of where a copy is inserted.
 // After a reload neither duplicate can prove ownership, so give both fresh ids.
 const originals=new Set();for(const group of groups.values()){const known=group.filter(m=>snapshots.has(m));if(known.length===1)originals.add(known[0]);}
 for(const m of messages())if(eligible(m)&&(!m._awmSwipeId||(groups.get(m._awmSwipeId)?.length>1&&!originals.has(m)))){m._awmSwipeId=uuid();changed=true;}
 return changed;
}
export function captureSwipeTarget(id){const m=messages()[Number(id)];if(!eligible(m))throw Error('找不到这一楼的角色回复');return {owner:owner(),message:m};}
function resolve(target){assertOwner(target.owner);const id=messages().indexOf(target.message);if(id<0)throw Error('原楼层已删除，请重新打开重 R 列表');return {id,message:target.message};}
export function assertSwipeTarget(target){return resolve(target);}
function normalized(m,raw=false){
 const texts=Array.isArray(m.swipes)&&m.swipes.length?Array.from(m.swipes,text=>typeof text==='string'?text:''):[typeof m.mes==='string'?m.mes:''];
 const validIndex=Number.isInteger(m.swipe_id)&&m.swipe_id>=0&&m.swipe_id<texts.length;
 const index=validIndex?m.swipe_id:0,uncommitted=Number.isInteger(m.swipe_id)&&!validIndex;
 const nativeTransition=nativeTransitions.get(m);
 const waitingForNative=!!nativeTransition&&m.mes===nativeTransition.removedText&&texts[index]!==m.mes;
 if(nativeTransition&&!waitingForNative)nativeTransitions.delete(m);
 const useDisplayed=!raw&&!uncommitted&&!waitingForNative&&hasReplyText(m.mes);
 if(useDisplayed)texts[index]=m.mes;
 const info=texts.map((_,i)=>copy(m.swipe_info?.[i]||{}));
 if(useDisplayed)info[index]={...info[index],extra:copy(m.extra||{}),send_date:m.send_date,gen_started:m.gen_started,gen_finished:m.gen_finished};
 return {texts,info,index};
}
function stateFor(expected){
 let entry=contexts.get(expected.key);
 if(!entry){
  entry={owner:expected,store:null,pending:new Map(),load:null,idsDirty:false,legacy:copy(metadata()?.[SWIPE_HISTORY_KEY]),timer:null};
  contexts.set(expected.key,entry);
 }
 return entry;
}
function loaded(entry){
 if(entry.store)return Promise.resolve(entry.store);
 if(!entry.load){
  entry.load=readStore(entry.owner).then(result=>{
   entry.store=result??newStore(entry.owner,entry.legacy);
   entry.needsMigration=!result&&Boolean(entry.legacy?.items?.length);
   if(entry.needsMigration)scheduleArchiveWrite(entry);
   globalThis.dispatchEvent?.(new Event('awm-swipe-history-loaded'));
   return entry.store;
  }).finally(()=>{entry.load=null;});
 }
 return entry.load;
}
function historyWithPending(entry){
 if(!entry.store&&!entry.pending.size)return [];
 const data={...entry.store,items:[...(entry.store?.items??[])],removed:entry.store?.removed??[]};
 for(const record of entry.pending.values())appendRecord(data,record);
 return data.items;
}
function queueVersions(entry,message,data,floor){
 const sameFloor=item=>item.messageId===message._awmSwipeId;
 const known=[...(entry.store?.items??[]).filter(sameFloor),...[...entry.pending.values()].filter(sameFloor)];
 const existing=new Set(known.map(item=>item.text));
 const numberFor=branchNumbers(known);
 let count=0;
 data.texts.forEach((text,index)=>{
  if(!hasReplyText(text)||existing.has(text))return;
  const key=recordKey(message._awmSwipeId,text);
  if(entry.store?.removed.includes(key)||entry.pending.has(key))return;
  entry.pending.set(key,{id:uuid(),deletedAt:Date.now(),messageId:message._awmSwipeId,sourceFloor:floor,sourceVersion:index,
   number:numberFor(text,index+1),text,info:copy(data.info[index]||{}),sources:[]});
  existing.add(text);
  count++;
 });
 if(count){
  console.debug('[鱼板面] 分支历史已捕获',{floor,count});
  scheduleArchiveWrite(entry);
 }
 return Boolean(count);
}
// Run synchronously at event boundaries; saving is queued outside native event handlers.
// raw=true is essential during native deletion: mes still contains the removed reply.
export function observeSwipeVersions({rawMessage=null,completeMessage=null,messageId=null}={}){
 const expected=owner(),entry=stateFor(expected);
 void loaded(entry).catch(error=>console.warn('[鱼板面] 分支历史加载失败',error.message));
 let changed=false;
 if(regeneration){
  const r=regeneration,rows=messages(),replacement=rows[r.floor];
  if(expected.key!==r.owner.key)regeneration=null;
  else if(!rows.includes(r.message)&&rows.length===r.floor+1&&r.prefix.every((message,index)=>rows[index]===message)&&eligible(replacement)&&replacement!==r.message){
   replacement._awmSwipeId=r.id;entry.idsDirty=true;
   changed=queueVersions(entry,replacement,r.snapshot,r.floor)||changed;
   regeneration=null;
  }
 }
 if(ensureMessageIds()){entry.idsDirty=true;changed=true;}
 const rows=messages(),specific=rawMessage??completeMessage??(Number.isInteger(messageId)?rows[messageId]:null);
 const candidates=specific?[specific]:rows;
 candidates.forEach((message,candidateIndex)=>{
  if(!eligible(message))return;
  const before=snapshots.get(message),fingerprint=signature(message)+'|'+message._awmSwipeId;
  if(before?.fingerprint===fingerprint&&message!==completeMessage)return;
  const id=specific?rows.indexOf(message):candidateIndex,data=normalized(message,message===rawMessage);
  // Ignore streaming partials. GENERATION_STARTED already captured the old reply.
  if(generating()&&message!==rawMessage&&message!==completeMessage)return;
  if(before)changed=queueVersions(entry,message,before,id)||changed;
  if(message===completeMessage||data.texts.length>1||before)changed=queueVersions(entry,message,data,id)||changed;
  snapshots.set(message,{...data,fingerprint});
 });
 return changed||entry.needsMigration===true;
}
export function resetSwipeObservation(){snapshots=new WeakMap();nativeTransitions=new WeakMap();regeneration=null;}
export function beginSwipeRegeneration(type,_options,dryRun){
 regeneration=null;if(type!=='regenerate'||dryRun)return;
 const rows=messages(),message=rows.at(-1);if(!eligible(message))return;
 const expected=owner();if(ensureMessageIds())stateFor(expected).idsDirty=true;
 regeneration={owner:expected,floor:rows.length-1,prefix:rows.slice(0,-1),message,id:message._awmSwipeId,snapshot:normalized(message)};
}
export function endSwipeRegeneration(){regeneration=null;}
function checkpoint(message){snapshots.set(message,{...normalized(message),fingerprint:signature(message)+'|'+message._awmSwipeId});}
export async function readSwipeOwnerChat(expected){
 assertOwner(expected);
 const response=await fetch(expected.group?'/api/chats/group/get':'/api/chats/get',{method:'POST',headers:headers(),cache:'no-store',body:JSON.stringify(expected.group?{id:expected.file}:{ch_name:expected.character.name,avatar_url:expected.character.avatar,file_name:expected.file})});
 if(!response.ok)throw Error('未能回读聊天存档（'+response.status+'）');const data=await response.json();
 if(!Array.isArray(data)||!data[0]||'mes' in data[0])throw Error('聊天存档回读格式不正确');
 return {metadata:data[0].chat_metadata||{},messages:data.slice(1)};
}
async function saveVerified(expected,target){
 assertOwner(expected);const save=native.saveChatConditional??ctx().saveChat;if(typeof save!=='function')throw Error('酒馆保存接口尚未就绪');
 const msg=target&&resolve(target),expectedMessage=msg&&JSON.stringify(msg.message);
 await save();assertOwner(expected);const disk=await readSwipeOwnerChat(expected);assertOwner(expected);
 if(msg&&JSON.stringify(disk.messages[msg.id])!==expectedMessage)throw Error('回复版本保存回读不一致，操作未完成');
 return disk;
}
async function exclusive(task){if(busy)throw Error('正在处理回复版本，请稍候');busy=true;try{return await task();}finally{busy=false;}}
async function waitForArchiveWrite(){
 for(let attempt=0;attempt<100&&busy;attempt++)await new Promise(resolve=>setTimeout(resolve,30));
}
async function writableStore(entry){
 await loaded(entry);
 const latest=await readStore(entry.owner), state=latest?copy(latest):newStore(entry.owner,entry.legacy);
 const pending=[...entry.pending.entries()];
 for(const [,record] of pending)appendRecord(state,record);
 return {state,original:latest,pending};
}
async function finishWrite(entry,work){
 if(JSON.stringify(work.state)!==JSON.stringify(work.original)){
  await writeStore(entry.owner,work.state,headers);
 }
 entry.store=work.state;entry.needsMigration=false;
 for(const [key,record] of work.pending)if(entry.pending.get(key)===record)entry.pending.delete(key);
}
function scheduleArchiveWrite(entry,delay=50){
 if(entry.timer)return;
 entry.timer=setTimeout(async()=>{
  entry.timer=null;
  if(busy){scheduleArchiveWrite(entry,100);return;}
  try{
   await exclusive(async()=>{
    if(entry.pending.size||entry.needsMigration)await finishWrite(entry,await writableStore(entry));
   });
   if(entry.pending.size)scheduleArchiveWrite(entry);
  }catch(error){
   console.error('[鱼板面] 分支存档保存失败',error.message);
   // A later capture, explicit retry, or foreground refresh can retry this entry.
  }
 },delay);
}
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
// For a dual delete, persist the suppression marker before mutating native
// storage. Compensation is restricted to this owner and still-unchanged rows.
async function mutate(target,action){return exclusive(async()=>{
 assertWritable();const {message}=resolve(target),entry=stateFor(target.owner);
 const work=await writableStore(entry),beforeData=copy(work.state);
 assertWritable();resolve(target);
 const old=captureFields(message),oldSignature=signature(message),oldTainted=metadata().tainted;
 let result;
 try{result=action(message,work.state);}catch(error){restoreFields(message,old);throw error;}
 const submitted=signature(message),nativeChanged=submitted!==oldSignature;
 const archiveChanged=JSON.stringify(beforeData)!==JSON.stringify(work.state);
 // Network writes may yield. Do not expose the tentative native edit during
 // the archive write or apply it if the floor changes in the meantime.
 const next=captureFields(message);
 restoreFields(message,old);
 if(archiveChanged||work.pending.length)await finishWrite(entry,work);
 try{
  if(!nativeChanged)return result;
  assertWritable();resolve(target);
  if(signature(message)!==oldSignature)throw Error('回复版本已变化，请重新选择');
  restoreFields(message,next);metadata().tainted=true;checkpoint(message);
  await saveVerified(target.owner,target);
 }catch(error){
  try{
   resolve(target);
   if(signature(message)===submitted){
    restoreFields(message,old);
    if(oldTainted===undefined)delete metadata().tainted;else metadata().tainted=oldTainted;
    checkpoint(message);
   }
   const disk=await readSwipeOwnerChat(target.owner);
   const {id}=resolve(target);
   if(signature(message)===oldSignature&&disk.messages[id]?._awmSwipeId===message._awmSwipeId&&
      signature(disk.messages[id])===oldSignature&&archiveChanged){
    await writeStore(target.owner,beforeData,headers);entry.store=beforeData;
   }
  }catch(restoreError){console.error('[鱼板面] 分支删除回滚无法核对',restoreError.message);}
  console.error('[鱼板面] 分支操作未完成',error.message);
  throw error;
 }
 await refresh(target);return result;
});}

async function syncBackups(target,{recoverAll=false}={}){
 if(scanning)throw Error('正在读取分支备份，请稍候');
 const expected=target?.owner??owner(),entry=stateFor(expected);
 const validate=()=>target?resolve(target):assertOwner(expected);
 scanning=true;
 try{
  validate();await loaded(entry);validate();
  if(!target&&!recoverAll&&!entry.store.items.length&&!entry.pending.size)return {matched:0,added:0,pruned:0,failed:0};
  if((target||recoverAll)&&ensureMessageIds())entry.idsDirty=true;
  const baseline=await readStore(expected)??newStore(expected,entry.legacy);
  const state=copy(baseline);
  const live=messages().map(copy),selectedId=target?.message._awmSwipeId??null;
  const result=await reconcileSwipeBackups({owner:expected,state,live,headers,selectedId,recoverAll,validate,uuid});
  await waitForArchiveWrite();
  await exclusive(async()=>{
   validate();
   const work=await writableStore(entry);
   validate();
   // Keep captures/deletions that arrived during network reads. A pruned
   // record is removed only if it is still the same record we checked.
   const checked=new Map(baseline.items.map(item=>[item.id,item]));
   const reconciled=new Map(state.items.map(item=>[item.id,item]));
   work.state.items=work.state.items.filter(item=>!checked.has(item.id)||reconciled.has(item.id)||JSON.stringify(item)!==JSON.stringify(checked.get(item.id)));
   const liveItems=new Map(work.state.items.map(item=>[item.id,item]));
   for(const record of state.items){
    const item=liveItems.get(record.id);
    if(item){if(checked.has(item.id))item.sources=[...new Set(record.sources??[])];}
    else if(!checked.has(record.id))appendRecord(work.state,record);
   }
   work.state.indexed=state.indexed;
   if(JSON.stringify(work.state)!==JSON.stringify(work.original??newStore(expected,entry.legacy))||work.pending.length){
    await finishWrite(entry,work);
   }
  });
  return result;
 }catch(error){console.warn('[鱼板面] 分支备份检索或清理失败',error.message);throw error;}
 finally{scanning=false;}
}
export async function pruneSwipeHistory(){return syncBackups(null);}
export async function importSwipeBackups(target=null){return syncBackups(target,{recoverAll:!target});}
export async function listSwipeVersions(target){
 const entry=stateFor(target.owner);resolve(target);await loaded(entry);
 const {id,message}=resolve(target),data=normalized(message);
 const saved=uniqueMessageId(message)?historyWithPending(entry).filter(item=>item.messageId===message._awmSwipeId&&hasReplyText(item.text)):[];
 const numberFor=branchNumbers(saved);
 const versions=data.texts.flatMap((text,index)=>hasReplyText(text)?[{index,text,current:index===data.index,number:numberFor(text,index+1)}]:[]);
 const current=new Set(versions.map(item=>item.text));
 const history=saved.filter(item=>!current.has(item.text)).map(item=>({...copy(item),number:numberFor(item.text)}));
 console.debug('[鱼板面] 分支列表已读取',{floor:id,current:versions.length,archived:history.length});
 return {messageId:id,versions,history};
}
export function floorsWithArchivedSwipes(){
 let entry;try{entry=stateFor(owner());}catch{return new Set();}
 const byId=new Map(messages().filter(message=>message._awmSwipeId).map(message=>[message._awmSwipeId,message]));
 const archived=new Set();
 for(const item of historyWithPending(entry)){
  const message=byId.get(item.messageId);
  if(message&&item.text!==message.mes&&!message.swipes?.includes(item.text))archived.add(message);
 }
 return archived;
}
export async function selectSwipeVersion(target,index,expectedText){return mutate(target,message=>{
 const data=normalized(message);checkIndex(data,index,expectedText);applyVersion(message,data.texts,data.info,index);return index;
});}
function checkIndex(data,index,expectedText){if(!Number.isInteger(index)||index<0||index>=data.texts.length||expectedText!==undefined&&data.texts[index]!==expectedText)throw Error('所选版本已变化，请重新选择');}
function suppress(state,message,text){
 const key=recordKey(message._awmSwipeId,text);
 if(!state.removed.includes(key))state.removed.push(key);
 state.items=state.items.filter(item=>item.messageId!==message._awmSwipeId||item.text!==text);
}
export async function deleteSwipeVersion(target,index,expectedText){return mutate(target,(message,state)=>{
 const data=normalized(message);checkIndex(data,index,expectedText);
 if(!hasReplyText(data.texts[index])||data.texts.filter(hasReplyText).length<2)throw Error('至少保留一个有正文的回复版本');
 const text=data.texts[index],texts=data.texts.filter((_,i)=>i!==index),info=data.info.filter((_,i)=>i!==index);
 suppress(state,message,text);
 let next=index===data.index?Math.min(index,texts.length-1):data.index-(index<data.index?1:0);
 if(!hasReplyText(texts[next]))next=texts.findIndex(hasReplyText);
 applyVersion(message,texts,info,next);
});}
function findRecord(message,id,state){const record=state.items.find(item=>item.id===id&&item.messageId===message._awmSwipeId);if(!record||!uniqueMessageId(message))throw Error('找不到这一楼的唯一历史记录');return record;}
export async function deleteHistoricalSwipe(target,id){return mutate(target,(message,state)=>{
 const record=findRecord(message,id,state),data=normalized(message);
 if(data.texts.includes(record.text))throw Error('这一版本已在当前列表，请从回复版本列表删除');
 suppress(state,message,record.text);
});}
export async function restoreSwipeVersion(target,id,{select=false}={}){return mutate(target,(message,state)=>{
 const record=findRecord(message,id,state),data=normalized(message),existing=data.texts.indexOf(record.text),index=existing>=0?existing:data.texts.length;
 if(existing<0){data.texts.push(record.text);data.info.push(copy(record.info||{}));}
 applyVersion(message,data.texts,data.info,select||!hasReplyText(data.texts[data.index])?index:data.index);
 return {index,alreadyPresent:existing>=0};
});}
export async function keepOnlySwipeVersion(target,{index,recordId,text}={}){return mutate(target,(message,state)=>{
 const data=normalized(message);let keepText,info;
 if(recordId){const record=findRecord(message,recordId,state);keepText=record.text;info=copy(record.info||{});}
 else{checkIndex(data,index,text);keepText=data.texts[index];info=data.info[index];}
 const discarded=new Set([...data.texts,...state.items.filter(item=>item.messageId===message._awmSwipeId).map(item=>item.text)]);
 for(const candidate of discarded)if(candidate!==keepText)suppress(state,message,candidate);
 applyVersion(message,[keepText],[info],0);return 0;
});}
export async function persistCapturedSwipeHistory(target){
 // Do not hold up native event emission (native may still be swapping mes).
 await waitForArchiveWrite();
 return exclusive(async()=>{
  resolve(target);const entry=stateFor(target.owner);await loaded(entry);
  if(entry.pending.size||entry.needsMigration)await finishWrite(entry,await writableStore(entry));
  if(entry.idsDirty&&!generating()){
   await saveVerified(target.owner);
   entry.idsDirty=false;
  }
 });
}
// Compatibility helpers retained for tests and callers; the manager uses observeSwipeVersions.
export function snapshotSwipeVersions(message){return normalized(message);}
export function snapshotNativeSwipeVersions(message){return normalized(message,true);}
export function captureNativeSwipeDeletion(target,snapshot,deletedIndex){
 const {id,message}=resolve(target),data=normalized(message,true);
 const before=[snapshot,snapshots.get(message)].find(candidate=>candidate?.texts.length===data.texts.length+1
  && Number.isInteger(deletedIndex)&&deletedIndex>=0&&deletedIndex<candidate.texts.length
  && candidate.texts.filter((_,index)=>index!==deletedIndex).every((text,index)=>text===data.texts[index]));
 if(!before)return false;
 const entry=stateFor(target.owner);if(ensureMessageIds())entry.idsDirty=true;
 const removedText=before.texts[deletedIndex];
 nativeTransitions.set(message,{removedText});
 queueVersions(entry,message,before,id);
 snapshots.set(message,{...data,fingerprint:signature(message)+'|'+message._awmSwipeId});
 return historyWithPending(entry).find(item=>item.messageId===message._awmSwipeId&&item.text===removedText);
}
export async function archiveNativeSwipeDeletion(target,snapshot,deletedIndex){const record=captureNativeSwipeDeletion(target,snapshot,deletedIndex);if(!record)return false;await persistCapturedSwipeHistory(target);return true;}

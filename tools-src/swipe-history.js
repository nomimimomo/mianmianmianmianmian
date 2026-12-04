import * as native from '/script.js';

// Reply-version history lives in this chat's server-saved metadata, never browser storage.
// References: st-regen-splice 0.1.37 deleteSwipe/native-entry; native SillyTavern chat save API.
export const SWIPE_HISTORY_KEY='awmSwipeHistoryV1';
export const SWIPE_HISTORY_TTL=3*24*60*60*1000;
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const ctx=()=>globalThis.SillyTavern?.getContext?.()||{};
const messages=()=>ctx().chat??native.chat??[];
const metadata=()=>ctx().chatMetadata??native.chat_metadata;
const uniqueId=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let busy=false;
const signature=m=>JSON.stringify([m.mes,m.swipe_id,m.swipes,m.swipe_info,m.extra,m.send_date,m.gen_started,m.gen_finished]);
const anchor=m=>JSON.stringify([m.name,m.is_user,m.send_date]);
function ensureMessageId(message){if(!message._awmSwipeId||messages().some(other=>other!==message&&other._awmSwipeId===message._awmSwipeId))message._awmSwipeId=uniqueId();return message._awmSwipeId;}
const uniqueMessageId=message=>Boolean(message._awmSwipeId)&&messages().filter(other=>other._awmSwipeId===message._awmSwipeId).length===1;
function owner(){
 const c=ctx(),group=c.groupId||'',id=c.characterId??native.this_chid,character=c.characters?.[id]??native.characters?.[id];
 const file=String(c.getCurrentChatId?.()??native.getCurrentChatId?.()??character?.chat??'');
 if(!file||(!group&&!character?.avatar))throw Error('请先打开一个已保存的聊天');
 if(!metadata()||typeof metadata()!=='object')throw Error('聊天元数据尚未就绪');
 return {key:JSON.stringify([group,group?'':character.avatar,file]),group,file,character};
}
function assertOwner(expected){if(owner().key!==expected.key)throw Error('聊天已切换，请重新打开重 R 列表');}
function assertWritable(){if(native.isGenerating?.()||ctx().isGenerating?.()||native.is_send_press)throw Error('请等待生成结束后再操作回复版本');}
export function captureSwipeTarget(id){
 const m=messages()[Number(id)];if(!m||m.is_user)throw Error('找不到这一楼的角色回复');
 return {owner:owner(),message:m};
}
function resolve(target){assertOwner(target.owner);const id=messages().indexOf(target.message);if(id<0)throw Error('原楼层已删除，请重新打开重 R 列表');return {id,message:target.message};}
function normalized(m){
 const texts=Array.isArray(m.swipes)&&m.swipes.length?m.swipes.slice():[String(m.mes||'')];
 const index=Number.isInteger(m.swipe_id)&&m.swipe_id>=0&&m.swipe_id<texts.length?m.swipe_id:0;
 texts[index]=String(m.mes??texts[index]);
 const info=texts.map((_,i)=>copy(m.swipe_info?.[i]||{}));
 info[index]={...info[index],extra:copy(m.extra||{}),send_date:m.send_date,gen_started:m.gen_started,gen_finished:m.gen_finished};
 return {texts,info,index};
}
const activeHistory=()=>{
 const items=metadata()?.[SWIPE_HISTORY_KEY]?.items;
 return (Array.isArray(items)?items:[]).filter(item=>item&&typeof item.text==='string'&&Number.isFinite(item.deletedAt)&&item.deletedAt>Date.now()-SWIPE_HISTORY_TTL);
};
function setHistory(items){metadata()[SWIPE_HISTORY_KEY]={version:1,retentionDays:3,items};}
async function diskChat(expected){
 const headers=(ctx().getRequestHeaders??native.getRequestHeaders)?.();if(!headers)throw Error('酒馆聊天接口尚未就绪');
 const response=await fetch(expected.group?'/api/chats/group/get':'/api/chats/get',{method:'POST',headers,cache:'no-store',body:JSON.stringify(expected.group?{id:expected.file}:{ch_name:expected.character.name,avatar_url:expected.character.avatar,file_name:expected.file})});
 if(!response.ok)throw Error('未能回读聊天存档（'+response.status+'）');const data=await response.json();
 if(!Array.isArray(data)||!data[0]||'mes' in data[0])throw Error('聊天存档回读格式不正确');
 return {metadata:data[0].chat_metadata||{},messages:data.slice(1)};
}
async function saveVerified(expected,target){
 assertOwner(expected);const save=native.saveChatConditional??ctx().saveChat;if(typeof save!=='function')throw Error('酒馆保存接口尚未就绪');
 const expectedHistory=JSON.stringify(metadata()[SWIPE_HISTORY_KEY]);
 const msg=target&&resolve(target),expectedMessage=msg&&JSON.stringify(msg.message);
 await save();assertOwner(expected);const disk=await diskChat(expected);assertOwner(expected);
 if(JSON.stringify(disk.metadata[SWIPE_HISTORY_KEY])!==expectedHistory)throw Error('回复历史未保存完整，操作已停止');
 if(msg&&JSON.stringify(disk.messages[msg.id])!==expectedMessage)throw Error('回复版本保存回读不一致，操作未完成');
 return disk;
}
async function exclusive(task){if(busy)throw Error('正在处理回复版本，请稍候');busy=true;try{return await task();}finally{busy=false;}}
const fields=['mes','swipe_id','swipes','swipe_info','extra','send_date','gen_started','gen_finished'];
function captureFields(m){return Object.fromEntries(fields.map(key=>[key,{exists:Object.hasOwn(m,key),value:copy(m[key])}]));}
function restoreFields(m,saved){for(const [key,item]of Object.entries(saved)){if(item.exists)m[key]=item.value;else delete m[key];}}
function applyVersion(m,texts,info,index){
 m.swipes=texts;m.swipe_info=info;m.swipe_id=index;m.mes=texts[index];
 const selected=info[index]||{};m.extra=copy(selected.extra||{});
 for(const key of ['send_date','gen_started','gen_finished']){if(selected[key]!==undefined)m[key]=selected[key];else delete m[key];}
}
async function refresh(target,event='MESSAGE_SWIPED'){
 try{
  const {id,message}=resolve(target),update=ctx().updateMessageBlock??native.updateMessageBlock;
  const element=globalThis.jQuery?.('#chat .mes[mesid="'+id+'"]');
  // The full native renderer refreshes timestamp/model/token/generation labels too.
  if(typeof native.updateMessageElement==='function'&&element?.length)native.updateMessageElement(message,{messageId:id,messageElement:element});else update?.(id,message);
  native.refreshSwipeButtons?.();await native.updateSwipeCounter?.(id,{message});
  const type=(ctx().eventTypes??native.event_types)?.[event];if(type)await(ctx().eventSource??native.eventSource)?.emit?.(type,id);
 }catch(error){console.warn('[鱼板面] 回复已保存，界面刷新未完成',error);globalThis.toastr?.warning?.('回复版本已保存，界面刷新未完成，请重新打开该聊天');}
}
export async function pruneSwipeHistory(){return exclusive(async()=>{
 const expected=owner(),old=metadata()[SWIPE_HISTORY_KEY];if(!old||!Array.isArray(old.items))return;
 const next=activeHistory();if(next.length===old.items.length)return;setHistory(next);
 try{await saveVerified(expected);}catch(error){if(owner().key===expected.key)metadata()[SWIPE_HISTORY_KEY]=old;throw error;}
});}
export async function listSwipeVersions(target){
 const {id,message}=resolve(target),data=normalized(message);
 return {messageId:id,versions:data.texts.map((text,index)=>({index,text,current:index===data.index})),history:uniqueMessageId(message)?activeHistory().filter(item=>item.messageId&&item.messageId===message._awmSwipeId).map(copy):[]};
}
export async function selectSwipeVersion(target,index,expectedText){return exclusive(async()=>{
 assertWritable();const {message}=resolve(target),data=normalized(message);
 if(!Number.isInteger(index)||index<0||index>=data.texts.length||expectedText!==undefined&&data.texts[index]!==expectedText)throw Error('所选版本已变化，请重新选择');
 if(index===data.index)return;
 const old=captureFields(message);applyVersion(message,data.texts,data.info,index);const submitted=signature(message);
 try{await saveVerified(target.owner,target);}catch(error){if(signature(message)===submitted)restoreFields(message,old);throw error;}
 await refresh(target);return index;
});}
export async function deleteSwipeVersion(target,index,expectedText){return exclusive(async()=>{
 assertWritable();const {id,message}=resolve(target),data=normalized(message);
 if(data.texts.length<2)throw Error('至少保留一个回复版本');
 if(!Number.isInteger(index)||index<0||index>=data.texts.length||expectedText!==undefined&&data.texts[index]!==expectedText)throw Error('所选版本已变化，请重新选择');
 const oldHistory=metadata()[SWIPE_HISTORY_KEY],previousId=message._awmSwipeId;
 ensureMessageId(message);
 const record={id:uniqueId(),deletedAt:Date.now(),messageId:message._awmSwipeId,sourceFloor:id,sourceVersion:index,text:data.texts[index],info:data.info[index],anchor:anchor(message)};
 const before=signature(message);setHistory([record,...activeHistory()]);
 // Persist the full deleted text before removing it from the current versions.
 try{await saveVerified(target.owner,target);}catch(error){if(owner().key===target.owner.key){if(oldHistory===undefined)delete metadata()[SWIPE_HISTORY_KEY];else metadata()[SWIPE_HISTORY_KEY]=oldHistory;if(previousId)message._awmSwipeId=previousId;else delete message._awmSwipeId;}throw error;}
 resolve(target);if(signature(message)!==before)throw Error('原楼层已变化，历史已保留，请重新选择');
 const old=captureFields(message),texts=data.texts.filter((_,i)=>i!==index),info=data.info.filter((_,i)=>i!==index);
 const selected=index===data.index?Math.min(index,texts.length-1):data.index-(index<data.index?1:0);
 const oldTainted=metadata().tainted;metadata().tainted=true;
 applyVersion(message,texts,info,selected);const submitted=signature(message);
 try{await saveVerified(target.owner,target);}catch(error){if(signature(message)===submitted)restoreFields(message,old);if(owner().key===target.owner.key){if(oldTainted===undefined)delete metadata().tainted;else metadata().tainted=oldTainted;}throw error;}
 await refresh(target);return record.id;
});}
export async function restoreSwipeVersion(target,recordId){return exclusive(async()=>{
 assertWritable();const {message}=resolve(target),items=activeHistory(),record=items.find(item=>item.id===recordId);
 if(!record||record.messageId!==message._awmSwipeId||!uniqueMessageId(message))throw Error('找不到这一楼三天内的唯一删除记录');
 const old=captureFields(message),oldHistory=metadata()[SWIPE_HISTORY_KEY],data=normalized(message);
 const existing=data.texts.indexOf(record.text);let index=existing;
 if(existing<0){index=data.texts.length;data.texts.push(record.text);data.info.push(copy(record.info||{}));message.swipes=data.texts;message.swipe_info=data.info;}
 setHistory(items.filter(item=>item.id!==recordId));const submitted=signature(message);
 try{await saveVerified(target.owner,target);}catch(error){if(signature(message)===submitted)restoreFields(message,old);if(owner().key===target.owner.key)metadata()[SWIPE_HISTORY_KEY]=oldHistory;throw error;}
 await refresh(target,'MESSAGE_UPDATED');return {index,alreadyPresent:existing>=0};
});}

// A light in-memory snapshot allows native swipe-deletion events to be archived too.
export function captureNativeSwipeDeletion(target,snapshot,deletedIndex){
 const {id,message}=resolve(target),texts=Array.isArray(message.swipes)?message.swipes:[];
 if(!snapshot||snapshot.texts.length!==texts.length+1||typeof snapshot.texts[deletedIndex]!=='string')return false;
 const remaining=snapshot.texts.filter((_,i)=>i!==deletedIndex);if(remaining.some((text,i)=>text!==texts[i]))return false;
 ensureMessageId(message);
 const text=snapshot.texts[deletedIndex],record={id:uniqueId(),deletedAt:Date.now(),messageId:message._awmSwipeId,sourceFloor:id,sourceVersion:deletedIndex,text,info:copy(snapshot.info[deletedIndex]||{}),anchor:anchor(message)};
 setHistory([record,...activeHistory()]);return record;
}
export async function persistCapturedSwipeHistory(target){
 // A native deletion can arrive while one of our saves is finishing. Keep it queued.
 for(let attempt=0;attempt<60&&busy;attempt++)await new Promise(resolve=>setTimeout(resolve,50));
 return exclusive(async()=>{resolve(target);await saveVerified(target.owner,target);});
}
export async function archiveNativeSwipeDeletion(target,snapshot,deletedIndex){const record=captureNativeSwipeDeletion(target,snapshot,deletedIndex);if(!record)return false;await persistCapturedSwipeHistory(target);return true;}
export function snapshotSwipeVersions(message){return normalized(message);}

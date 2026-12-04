import * as native from '/script.js';

// References: SillyTavern bookmarks.js (main_chat/integrity), yantai-echoes
// (save original route before switching), st-regen-splice (per-character chat links).
// Uses only existing SillyTavern chat endpoints; no live chat is replaced to make a branch.
const context=()=>globalThis.SillyTavern?.getContext?.()||{};
const cleanFile=value=>typeof value==='string'?value.replace(/\.jsonl$/i,''):'';
const snapshot=value=>JSON.parse(JSON.stringify(value));
let changing=false;
function identity(){
 const ctx=context(),id=ctx.characterId??native.this_chid,character=ctx.characters?.[id]??native.characters?.[id];
 if(ctx.groupId||id===null||id===undefined||id===''||!character?.avatar)throw Error('请先打开一个角色聊天');
 const file=cleanFile(native.getCurrentChatId?.()??ctx.getCurrentChatId?.()??character.chat);
 if(!file)throw Error('当前聊天尚未命名，请先保存聊天');
 return {ctx,id,character,avatar:character.avatar,file};
}
function currentMessages(){return context().chat??native.chat??[];}
function assertIdentity(expected,content){
 const now=identity();
 if(now.avatar!==expected.avatar||now.file!==expected.file)throw Error('聊天已切换，操作已停止');
 if(content!==undefined&&JSON.stringify(currentMessages())!==content)throw Error('聊天内容已变化，请重新操作');
 if(native.isGenerating?.()||context().isGenerating?.())throw Error('请等待生成结束后再切换分支');
 return now;
}
function storage(){const ctx=context();if(!ctx.extensionSettings)throw Error('酒馆设置尚未就绪');return ctx.extensionSettings.awmBranchManagerV1??={entries:{}};}
const storageKey=(avatar,file)=>JSON.stringify([avatar,file]);
function remember(owner,file,metadata){
 const info=metadata?.awmBranchV1;
 if(!info||info.version!==1)return;
 const store=storage();store.entries??={};store.entries[storageKey(owner.avatar,file)]={...info,worldbookPlan:info.worldbookPlan??null};
 (context().saveSettingsDebounced??native.saveSettingsDebounced)?.();
}
async function post(url,body){
 const headers=(context().getRequestHeaders??native.getRequestHeaders)?.();
 if(!headers)throw Error('酒馆请求接口尚未就绪');
 const response=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store'});
 if(!response.ok)throw Error('聊天接口读取或保存失败（'+response.status+'）');
 const text=await response.text();if(!text)return {};
 let result;try{result=JSON.parse(text);}catch(_){throw Error('聊天接口返回格式不正确');}
 if(result?.error)throw Error(result.error==='integrity'?'聊天存档校验不一致，已停止操作，原聊天保留':'聊天接口未完成操作');
 return result;
}
async function readChat(owner,file){
 const data=await post('/api/chats/get',{ch_name:owner.character.name,avatar_url:owner.avatar,file_name:file});
 if(!Array.isArray(data)||!data[0]||typeof data[0]!=='object'||'mes' in data[0])throw Error('未能读取聊天存档，原聊天保留');
 return {header:{...data[0],chat_metadata:data[0].chat_metadata||{}},messages:data.slice(1)};
}
async function listFiles(owner){
 const data=await post('/api/characters/chats',{avatar_url:owner.avatar,simple:true});
 if(!data||typeof data!=='object')throw Error('聊天列表返回格式不正确');
 return (Array.isArray(data)?data:Object.values(data)).filter(row=>row&&typeof row.file_name==='string');
}
async function saveOriginal(owner){
 assertIdentity(owner);
 const content=JSON.stringify(currentMessages());
 if(!currentMessages().length)throw Error('当前聊天为空，未创建分支');
 const save=native.saveChatConditional??context().saveChat;
 if(typeof save!=='function')throw Error('当前酒馆缺少聊天保存接口');
 await save();assertIdentity(owner,content);
 // Native saveChat catches transport errors internally; confirm the original route on disk.
 const saved=await readChat(owner,owner.file);assertIdentity(owner,content);
 if(JSON.stringify(saved.messages)!==content)throw Error('当前聊天尚未保存完整，未切换或创建分支');
 return {content,saved};
}
async function exclusive(task){if(changing)throw Error('正在切换分支，请稍候');changing=true;try{return await task();}finally{changing=false;}}

export async function listSavedBranches(){
 const owner=identity(),rows=await listFiles(owner);assertIdentity(owner);
 const entries=storage().entries||{},links=new Map();
 for(const message of currentMessages())for(const file of [...(Array.isArray(message.extra?.branches)?message.extra.branches:[]),message.extra?.bookmark_link].filter(Boolean))links.set(cleanFile(file),owner.file);
 const byName=new Map(rows.map(row=>[cleanFile(row.file_name),row]));
 if(!byName.has(owner.file))byName.set(owner.file,{file_name:owner.file});
 return [...byName].map(([name,row])=>{
  const own=entries[storageKey(owner.avatar,name)]||{};
  return {name,avatar:owner.avatar,isCurrent:name===owner.file,parentName:own.parentName||links.get(name)||'',greetingIndex:Number.isInteger(own.greetingIndex)?own.greetingIndex:null,greetingPreview:own.greetingPreview||'',worldbookPlan:own.worldbookPlan||null,preview:String(row.mes??row.preview_message??'').slice(0,180)};
 }).sort((a,b)=>Number(b.isCurrent)-Number(a.isCurrent)||b.name.localeCompare(a.name));
}

export async function openSavedBranch(item){return exclusive(async()=>{
 const owner=identity(),file=cleanFile(item?.name);
 if(!file||item?.avatar!==owner.avatar)throw Error('所选分支已变化，请重新打开分支列表');
 if(file===owner.file)return {worldbookPlan:context().chatMetadata?.awmBranchV1?.worldbookPlan??native.chat_metadata?.awmBranchV1?.worldbookPlan??null};
 const target=await readChat(owner,file);assertIdentity(owner);
 await saveOriginal(owner);assertIdentity(owner);
 if(typeof native.openCharacterChat!=='function')throw Error('当前酒馆缺少聊天切换接口');
 await native.openCharacterChat(file);
 const opened=identity();if(opened.avatar!==owner.avatar||opened.file!==file)throw Error('聊天分支切换未完成，原存档仍保留');
 remember(owner,file,target.header.chat_metadata);
 return {worldbookPlan:target.header.chat_metadata.awmBranchV1?.worldbookPlan??null};
});}

export async function createBranchFromGreeting(text,{greetingIndex=null,worldbookPlan=null}={}){return exclusive(async()=>{
 if(typeof text!=='string'||!text.trim())throw Error('这个开场白没有可插入的正文');
 const owner=identity();
 const {content}=await saveOriginal(owner);
 const files=new Set((await listFiles(owner)).map(row=>cleanFile(row.file_name)));assertIdentity(owner,content);
 const uuid=globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
 const base=owner.file.replace(/ - Branch #\d+$/,'');let number=1;while(files.has(base+' - Branch #'+number))number++;
 const name=base+' - Branch #'+number;
 const source={version:1,parentName:owner.file,greetingIndex:Number.isInteger(greetingIndex)?greetingIndex:null,greetingPreview:text.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,120),createdAt:new Date().toISOString(),worldbookPlan:worldbookPlan?snapshot(worldbookPlan):null};
 const metadata={main_chat:owner.file,integrity:uuid,awmBranchV1:source};
 const message={name:owner.character.name??context().name2??'Assistant',is_user:false,is_system:false,send_date:new Date().toISOString(),mes:text,extra:{},swipe_id:0,swipes:[text]};
 const messages=[message];
 // Save an independent snapshot. The current chat, its swipes and integrity are untouched.
 await post('/api/chats/save',{ch_name:owner.character.name,avatar_url:owner.avatar,file_name:name,chat:[{user_name:'unused',character_name:'unused',chat_metadata:metadata},...messages],force:false});
 assertIdentity(owner,content);
 const verified=await readChat(owner,name);assertIdentity(owner,content);
 if(verified.header.chat_metadata.integrity!==uuid||JSON.stringify(verified.messages)!==JSON.stringify(messages))throw Error('新分支保存回读不一致，未离开原聊天');
 remember(owner,name,metadata);
 if(typeof native.openCharacterChat!=='function')throw Error('新分支已保存；当前酒馆缺少聊天切换接口');
 await native.openCharacterChat(name);
 const opened=identity();if(opened.avatar!==owner.avatar||opened.file!==name)throw Error('新分支已保存，切换未完成');
 return {name,parentName:owner.file,greetingIndex:source.greetingIndex,worldbookPlan:source.worldbookPlan};
});}

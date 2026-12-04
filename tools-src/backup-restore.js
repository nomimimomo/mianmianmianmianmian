import * as native from '/script.js';

const context=()=>globalThis.SillyTavern?.getContext?.()||{};
const clone=value=>JSON.parse(JSON.stringify(value));
const cleanFile=value=>String(value||'').replace(/\.jsonl$/i,'');
let restoring=false;

// Backups are user data, never executable input. Reject partially damaged files.
export function parseBackupChat(text){
 const source=String(text??'').replace(/^\uFEFF/,'').trim();
 if(!source)throw Error('这个备份没有聊天内容');
 let rows;
 try{const whole=JSON.parse(source);rows=Array.isArray(whole)?whole:Array.isArray(whole?.chat)?whole.chat:Array.isArray(whole?.messages)?whole.messages:[whole];}
 catch(_){rows=source.split(/\r?\n/).filter(line=>line.trim()).map((line,index)=>{try{return JSON.parse(line);}catch(_){throw Error('备份第 '+(index+1)+' 行损坏，未恢复');}});}
 if(!Array.isArray(rows)||!rows.length)throw Error('这个备份没有聊天内容');
 let header={user_name:'unused',character_name:'unused',chat_metadata:{}};
 if(rows[0]&&typeof rows[0]==='object'&&!Array.isArray(rows[0])&&!Object.hasOwn(rows[0],'mes')){
  if(!['chat_metadata','user_name','character_name','create_date','chat_create_date'].some(key=>Object.hasOwn(rows[0],key)))throw Error('这不是可识别的聊天备份');
  header=clone(rows[0]);rows=rows.slice(1);
 }
 if(!rows.length)throw Error('这个备份没有聊天消息');
 if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||typeof row.mes!=='string'))throw Error('备份含有无法识别的消息，未恢复');
 if(header.chat_metadata!=null&&(typeof header.chat_metadata!=='object'||Array.isArray(header.chat_metadata)))throw Error('备份的聊天信息损坏，未恢复');
 return {header,messages:clone(rows)};
}

async function post(url,body){
 const ctx=context(),provider=ctx.getRequestHeaders||native.getRequestHeaders;
 if(typeof provider!=='function')throw Error('酒馆请求接口尚未就绪');
 const response=await fetch(url,{method:'POST',headers:provider.call(ctx),body:JSON.stringify(body),cache:'no-store'});
 if(!response.ok)throw Error('酒馆接口请求失败（'+response.status+'）');
 let result;try{result=await response.json();}catch(_){throw Error('酒馆接口返回格式不正确');}
 if(result?.error)throw Error(result.error==='integrity'?'同名聊天已存在，未覆盖现有聊天':'酒馆没有完成恢复');
 return result;
}
function findCharacter(avatar){return (context().characters||native.characters||[]).find(character=>character?.avatar===avatar);}
function validName(value){const name=cleanFile(value).trim();if(!name||name.length>180||/[\x00-\x1f<>:"/\\|?*]/.test(name)||name.includes('..')||/[. ]$/.test(name))throw Error('聊天名称不可为空或包含路径、特殊字符');return name;}
function entries(value){if(!value||typeof value!=='object')throw Error('未能读取现有聊天列表，未恢复');return Array.isArray(value)?value:Object.values(value);}

// A new chat is saved and read back. Neither the source backup nor live chat is changed.
export async function restoreBackupToChat({text,avatar,name,sourceName=''}){
 if(restoring)throw Error('正在恢复，请稍候');restoring=true;
 try{
  const parsed=parseBackupChat(text),character=findCharacter(avatar);
  if(!character)throw Error('所选角色已不存在，请重新选择');
  const base=validName(name),files=entries(await post('/api/characters/chats',{avatar_url:avatar,simple:true}));
  const occupied=new Set(files.filter(row=>typeof row?.file_name==='string').map(row=>cleanFile(row.file_name).toLocaleLowerCase()));
  let file=base,index=2;while(occupied.has(file.toLocaleLowerCase()))file=base+' ('+index+++')';
  if(findCharacter(avatar)!==character)throw Error('角色资料已变化，请重新选择');
  const integrity=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const header={...parsed.header,chat_metadata:{...(parsed.header.chat_metadata||{}),integrity,awmBackupRestoreV1:{sourceBackup:String(sourceName),restoredAt:new Date().toISOString()}}};
  const messages=parsed.messages;
  await post('/api/chats/save',{ch_name:character.name,avatar_url:avatar,file_name:file,chat:[header,...messages],force:false});
  let verified;
  try{verified=await post('/api/chats/get',{ch_name:character.name,avatar_url:avatar,file_name:file});}
  catch(error){throw Error('恢复文件已提交，回读未完成：'+error.message+'。请先检查聊天列表');}
  if(!Array.isArray(verified)||verified[0]?.chat_metadata?.integrity!==integrity||JSON.stringify(verified.slice(1))!==JSON.stringify(messages))throw Error('恢复文件已提交，但回读内容不一致，请先检查聊天列表');
  return {name:file,avatar,count:messages.length};
 }finally{restoring=false;}
}

function defaultName(source){return ('恢复 '+cleanFile(source).replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').replace(/\.{2,}/g,'_').slice(0,110)+' '+new Date().toISOString().slice(0,19).replaceAll(':','-')).trim();}

export async function openBackupRestore({name:sourceName,readText}={}){
 if(document.getElementById('awmBackupRestoreDialog'))throw Error('请先完成当前备份恢复');
 if(typeof readText!=='function')throw Error('备份读取接口不可用');
 const text=await readText(),parsed=parseBackupChat(text),ctx=context();
 if(document.getElementById('awmBackupRestoreDialog'))throw Error('请先完成当前备份恢复');
 const characters=(ctx.characters||native.characters||[]).filter(character=>character?.avatar);
 if(!characters.length)throw Error('请先导入一个角色，再选择恢复目标');
 const dialog=document.createElement('dialog');dialog.id='awmBackupRestoreDialog';
 dialog.innerHTML=`<style>
 #awmBackupRestoreDialog{width:min(560px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:16px;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:12px;color:var(--SmartThemeBodyColor,#333);background:var(--SmartThemeBlurTintColor,#f4f3f1);font:inherit;overflow:auto}
 #awmBackupRestoreDialog::backdrop{background:#0006}
 #awmBackupRestoreDialog h3{margin:0 0 12px;font-size:1.05em}
 #awmBackupRestoreDialog .restore-source{overflow-wrap:anywhere;opacity:.75;font-size:.85em;margin:0 0 12px}
 #awmBackupRestoreDialog label{display:grid;gap:5px;margin:12px 0}
 #awmBackupRestoreDialog input,#awmBackupRestoreDialog select{box-sizing:border-box;width:100%;min-width:0;padding:7px 9px;border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:6px;color:inherit;background:var(--SmartThemeBlurTintColor,#fff);font:inherit}
 #awmBackupRestoreDialog .restore-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
 #awmBackupRestoreDialog button{padding:6px 12px;font:inherit;color:inherit;background:var(--SmartThemeBlurTintColor,#fff);border:1px solid var(--SmartThemeBorderColor,#aaa);border-radius:6px;cursor:pointer}
 #awmBackupRestoreDialog [role=status]{font-size:.9em;overflow-wrap:anywhere;margin:10px 0 0}
 </style><h3>恢复为聊天</h3><p class="restore-source"></p><label>恢复到角色<select data-character aria-label="恢复到角色"></select></label><label>新聊天名称<input data-name aria-label="新聊天名称"></label><p data-note>恢复为新文件，原聊天和备份都会保留。</p><p role="status" data-status></p><div class="restore-actions"><button type="button" data-cancel>取消</button><button type="button" data-restore>恢复为新聊天</button></div>`;
 const q=key=>dialog.querySelector('[data-'+key+']');
 dialog.querySelector('.restore-source').textContent=String(sourceName||'聊天备份')+' · '+parsed.messages.length+' 条消息';
 for(const character of characters){const option=document.createElement('option');option.value=character.avatar;option.textContent=character.name+' · '+character.avatar;q('character').append(option);}
 const active=ctx.characters?.[ctx.characterId]?.avatar;
 const named=characters.find(character=>character.name===parsed.header.character_name);
 q('character').value=named?.avatar||active||characters[0].avatar;q('name').value=defaultName(sourceName||parsed.header.character_name||'聊天');
 (document.documentElement||document.body).append(dialog);
 let busy=false,result=null;
 const finished=new Promise(resolve=>dialog.addEventListener('close',()=>{dialog.remove();resolve(result);},{once:true}));
 q('cancel').onclick=()=>{if(!busy)dialog.close();};
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 q('restore').onclick=async()=>{
  if(busy)return;busy=true;dialog.querySelectorAll('button,input,select').forEach(node=>node.disabled=true);q('status').textContent='正在恢复并核验聊天文件…';
  try{result=await restoreBackupToChat({text,avatar:q('character').value,name:q('name').value,sourceName});dialog.close();}
  catch(error){q('status').textContent=error.message;}
  finally{busy=false;if(dialog.isConnected)dialog.querySelectorAll('button,input,select').forEach(node=>node.disabled=false);}
 };
 dialog.showModal();return finished;
}

globalThis.__awmBackupRestore=openBackupRestore;

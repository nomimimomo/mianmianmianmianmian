import {chat,getCurrentChatId,printMessages,saveChatConditional} from '/script.js';
export const liveChat=()=>globalThis.SillyTavern?.getContext?.()?.chat||chat;
let deleting=false;
export async function deleteSelectedMessages(ids){
 if(deleting)throw Error('正在删除，请稍候');
 const before=liveChat().slice(),identity=getCurrentChatId();
 const selected=[...new Set(ids.map(Number))].sort((a,b)=>a-b);
 if(!selected.length||selected.some(id=>!Number.isInteger(id)||id<0||id>=before.length))throw Error('所选楼层已变化，请重新选择');
 const expected=before.filter((_,i)=>!selected.includes(i));
 const matches=()=>{const now=liveChat();return now.length===expected.length&&now.every((m,i)=>m===expected[i]||JSON.stringify(m)===JSON.stringify(expected[i]));};
 const owner=typeof globalThis.TavernHelper?.deleteChatMessages==='function'?globalThis.TavernHelper:globalThis;
 const fn=owner.deleteChatMessages||globalThis.deleteChatMessages;
 if(typeof fn!=='function')throw Error('请先启用酒馆助手');
 deleting=true;
 try{
  try{await fn.call(owner,selected,{refresh:'none'});}catch(error){
   if(getCurrentChatId()!==identity||!matches())throw error;
   // The helper may throw in a listener after changing the chat. Never delete again.
   await saveChatConditional();console.warn('[鱼板面] 删除已完成，已补存聊天',error);
  }
  if(getCurrentChatId()!==identity)return {switched:true};
  if(!matches())throw Error('删除结果与所选楼层不一致，已停止，请重新读取');
  let refreshError=null;
  try{document.querySelectorAll('#chat>.mes,#chat>#show_more_messages').forEach(el=>el.remove());await printMessages();}catch(error){refreshError=error;console.error('[鱼板面] 删除成功，但聊天显示刷新失败',error);}
  return {refreshError};
 }finally{deleting=false;}
}

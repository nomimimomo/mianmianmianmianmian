import { chat, eventSource, event_types, getCurrentChatId, showMoreMessages, getFirstDisplayedMessageId } from '/script.js';
import { executeSlashCommandsWithOptions } from '/scripts/slash-commands.js';

export function modelName(message) {
 const index=Number.isInteger(message?.swipe_id)?message.swipe_id:0;
 return String(message?.swipe_info?.[index]?.extra?.model||message?.extra?.model||'');
}
export async function jumpToFloor(id) {
 if(!Number.isInteger(id)||id<0||id>=chat.length)throw Error('楼层不存在');
 const identity=getCurrentChatId();
 const first=getFirstDisplayedMessageId();
 if(Number.isFinite(first)&&id<first)await showMoreMessages(first-id);
 if(identity!==getCurrentChatId())throw Error('聊天已切换，请重新选择楼层');
 const row=document.querySelector(`#chat .mes[mesid="${id}"]`);
 if(!row)throw Error('楼层尚未渲染，请重试');
 row.scrollIntoView({block:'center',behavior:'smooth'});
 row.animate([{outline:'2px solid var(--SmartThemeQuoteColor)'},{outline:'2px solid transparent'}],{duration:2000});
}
export function startChatTools(settings,save) {
 const update=()=>{
  document.querySelectorAll('#chat .mes[mesid]').forEach(row=>{
   const msg=chat[Number(row.getAttribute('mesid'))];
   let badge=row.querySelector('.awm-chat-model');
   const name=settings.showModelInChat!==false&&!msg?.is_user?modelName(msg):'';
   if(!name){badge?.remove();return;}
   if(row.querySelector('.ih-chat-model-badge')){badge?.remove();return;}
   if(!badge){badge=document.createElement('small');badge.className='awm-chat-model';badge.style.cssText='margin-inline-start:6px;opacity:.7;overflow-wrap:anywhere';(row.querySelector('.ch_name')||row).append(badge);}
   badge.textContent=name;badge.title=name;
  });
 };
 let pending=false;
 const schedule=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;update();});};
 for(const name of ['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_SWIPED','CHARACTER_MESSAGE_RENDERED','GENERATION_ENDED'])if(event_types[name])eventSource.on(event_types[name],schedule);
 if(document.querySelector('#chat'))new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&!n.matches?.('.awm-chat-model')&&(n.matches?.('.mes')||n.querySelector?.('.mes')))))schedule();}).observe(document.querySelector('#chat'),{childList:true,subtree:true});
 schedule();
 const panel=document.createElement('details');panel.id='awm-extra-tools-settings';
 panel.innerHTML='<summary>鲜虾鱼板面 · 聊天与分组工具</summary><p>设置更改后刷新生效。聊天文件请求加速需要后端，本版本不启用。</p>';
 const labels={showModelInChat:'显示聊天消息使用的模型',presetGroupingEnabled:'预设分组',regexQuickOperationOptimizationEnabled:'正则分组',messageCompletionScrollToMiddleEnabled:'生成完成后定位新消息',chatListScrollOptimizationEnabled:'管理聊天文件滚动优化',chatListAutoClearEnabled:'管理聊天文件关闭清理',chatLossMitigationEnabled:'重载聊天丢失保护',worldInfoListOptimizationEnabled:'世界书新布局',worldInfoSearchReplaceEnabled:'世界书查找替换'};
 for(const [key,text]of Object.entries(labels)){const label=document.createElement('label'),input=document.createElement('input');label.style.display='block';input.type='checkbox';input.checked=settings[key]!==false;input.onchange=()=>{settings[key]=input.checked;save();if(key==='showModelInChat')update();};label.append(input,document.createTextNode(text));panel.append(label);}
 (document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings'))?.append(panel);
}
export const triggerSlash=command=>executeSlashCommandsWithOptions(command);

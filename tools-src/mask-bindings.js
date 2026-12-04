import {user_avatar} from '/scripts/personas.js';

const context=()=>globalThis.SillyTavern?.getContext?.()||{};
function store(){const ctx=context();if(!ctx.extensionSettings)throw Error('酒馆设置尚未就绪');return ctx.extensionSettings.awmMaskBindingsV1??={entries:{}};}
const bindingKey=(side,id)=>side+':'+String(id);
const styles=[['blur','🌫️ 模糊'],['black','⬛ 涂黑'],['mosaic','🟪 马赛克'],['text','🅰️ 文字'],['emoji','😀 Emoji']];
const nameKey=/^(?:姓名|本名|真名|全名|中文名|英文名|名字|名称|角色名|人设名|昵称|小名|别名|别称|称呼|爱称|乳名|曾用名|name|full[ _-]?name|real[ _-]?name|chinese[ _-]?name|english[ _-]?name|nick[ _-]?names?|aliases?|other[ _-]?names?|preferred[ _-]?names?|pet[ _-]?names?)$/i;
const aliasKey=/(?:昵称|小名|别名|别称|称呼|爱称|乳名|曾用名|nick|alias|other|preferred|pet)/i;

// Only explicit identity fields are used. Prose and worldbook text are never guessed.
export function extractProfileNames(target,card){
 const data=card?.data||card||{},names=[];
 const add=word=>{word=String(word??'').trim().replace(/^[\s"'`“”‘’\[\]{}]+|[\s"'`“”‘’\[\]{}。.;；]+$/g,'').trim();if(!word||word.length>48||/[<>\n:=：]/.test(word)||/\{\{|\}\}|^(?:无|暂无|未知|未设置|null|none|n\/a)$/i.test(word))return;if(!names.includes(word)&&names.length<64)names.push(word);};
 const parse=(value,key)=>{
  if(Array.isArray(value)){for(const part of value)parse(part,key);return;}
  if(typeof value!=='string')return;
  let text=value.replace(/<[^>]*>/g,'').trim();
  const parentheses=[...text.matchAll(/[（(]([^()（）]+)[)）]/g)].map(m=>m[1]);
  text=text.replace(/[（(][^()（）]*[)）]/g,'');
  for(let part of text.split(/[,，、;；|/\n]+/)){
   part=part.replace(/^\s*[-*]\s+/,'').trim();
   // Unquoted whitespace-separated Chinese nicknames are common in persona YAML.
   if(aliasKey.test(key)&&!/[A-Za-z]/.test(part))for(const word of part.split(/\s+/))add(word);else add(part);
  }
  for(const part of parentheses){const explicit=part.match(/^([^：:]+)[：:]\s*(.+)$/);if(explicit&&nameKey.test(explicit[1]))parse(explicit[2],explicit[1]);}
 };
 parse(data.name||target?.name||'','name');if(target?.name!==data.name)parse(target?.name||'','name');
 const visit=(object,depth=0)=>{if(!object||typeof object!=='object'||depth>3)return;for(const [key,value]of Object.entries(object)){if(nameKey.test(key))parse(value,key);else if(value&&typeof value==='object'&&!['character_book','extensions','alternate_greetings'].includes(key))visit(value,depth+1);}};
 visit(data);
 const description=String(data.description||'');
 try{visit(JSON.parse(description));}catch(_){}
 let listKey='';
 for(const raw of description.split(/\r?\n/)){
  const line=raw.replace(/\*\*|__/g,'').trim();
  const xml=line.match(/<([\w\u4e00-\u9fff_-]+)\b[^>]*>([^<>]+)<\/\1>/);if(xml&&nameKey.test(xml[1]))parse(xml[2],xml[1]);
  const table=line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);if(table&&nameKey.test(table[1].trim())){parse(table[2],table[1]);listKey='';continue;}
  const field=line.match(/^(?:[-*+]\s+|#{1,6}\s*)?["'`]?([^:：=\[\](\n]{1,32}?)["'`]?\s*(?:[:：=]|\(\s*["'])\s*(.*)$/);
  if(field&&nameKey.test(field[1].trim())){const key=field[1].trim(),value=/^[^:：=]+\(/.test(line)?field[2].replace(/["']?\)\s*[,;]?$/,''):field[2];parse(value,key);listKey=value.trim()? '':key;continue;}
  if(listKey&&/^[-*]\s+/.test(line))parse(line.replace(/^[-*]\s+/,''),listKey);else if(line)listKey='';
 }
 return names;
}

function wordsFor(item){
 if(Array.isArray(item.words))return item.words;
 return [...new Set([item.name,...(item.aliases||[])].filter(Boolean))].map(word=>({word,on:item.enabled===true,style:item.style||'text',custom:item.custom||''}));
}
export function blockedMaskWords(){return new Set(Object.values(store().entries||{}).flatMap(item=>[...(item.excluded||[]),...wordsFor(item).filter(word=>!word.on).map(word=>word.word)]));}
const detectedBindings=new Map();
// Seed the current C/U names even when their editors have never been opened.
// Explicit removals/renames remain excluded during automatic refreshes.
export function ensureCurrentMaskBindings(){
 const ctx=context();if(!ctx.extensionSettings)return;
 const entries=store().entries??={},pu=ctx.powerUserSettings||{};
 const character=ctx.characters?.[ctx.characterId],persona=pu.persona_descriptions?.[user_avatar];
 const candidates=[];
 if(character?.avatar)candidates.push({side:'char',id:character.avatar,name:ctx.name2||character.name||character.data?.name,card:character});
 if(user_avatar)candidates.push({side:'user',id:user_avatar,name:ctx.name1||pu.personas?.[user_avatar],card:{data:{name:pu.personas?.[user_avatar]||ctx.name1,description:persona?.description??pu.persona_description??''}}});
 let changed=false;
 for(const target of candidates){
  if(!target.name)continue;
  const key=bindingKey(target.side,target.id),previous=entries[key],data=target.card?.data||target.card;
  const cached=detectedBindings.get(key);
  if(cached&&cached.entry===previous&&cached.name===target.name&&cached.dataName===data?.name&&cached.description===data?.description&&cached.aliases===data?.aliases)continue;
  const value=previous||{name:target.name,enabled:true,style:'text',custom:target.side==='char'?'C':'U',words:[],excluded:[]};
  const words=wordsFor(value).map(item=>({...item})),excluded=value.excluded||[];
  for(const word of extractProfileNames(target,target.card)){
   if(excluded.includes(word)||words.some(item=>item.word===word))continue;
   const legacy=ctx.extensionSettings.mask_helper_manual_data?.manual?.find(item=>item.word===word);
   words.push({word,on:legacy?.on??value.enabled!==false,style:legacy?.style||value.style||'text',custom:legacy?.custom||value.custom||(target.side==='char'?'C':'U')});
  }
  if(!previous||JSON.stringify(words)!==JSON.stringify(value.words)){
   entries[key]={...value,words};changed=true;
  }
  detectedBindings.set(key,{entry:entries[key],name:target.name,dataName:data?.name,description:data?.description,aliases:data?.aliases});
 }
 if(changed)ctx.saveSettingsDebounced?.();
}
export function boundMaskTargets(){
 ensureCurrentMaskBindings();
 const result=new Map(),ctx=context();
 for(const [key,item]of Object.entries(store().entries||{})){
  const words=wordsFor(item);for(const value of words)if(value.on)result.set(value.word,{...value,on:true});
  // Keep current native names in sync without mixing the selected C/U owners.
  if(!item.words&&item.enabled){const word=key===bindingKey('char',ctx.characters?.[ctx.characterId]?.avatar)?ctx.name2:key===bindingKey('user',user_avatar)?ctx.name1:'';if(word)result.set(word,{word,on:true,style:item.style||'text',custom:item.custom||''});}
 }
 return [...result.values()].sort((a,b)=>b.word.length-a.word.length);
}

const css=`
#awm-cu-mask-binding{--mask-accent:var(--SmartThemeQuoteColor,#9c83af);font:inherit;min-width:0;padding:10px 0 12px;container-type:inline-size;color:var(--ink,inherit)}
#awm-cu-mask-binding *{box-sizing:border-box}
#awm-cu-mask-binding .mask-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 6px}
#awm-cu-mask-binding .mask-heading strong{font-size:12px;font-weight:600;color:var(--muted,#8a8783)}
#awm-cu-mask-binding .mask-actions{display:flex;gap:4px}
#awm-cu-mask-binding button{font:inherit;color:inherit;cursor:pointer;box-shadow:none;min-height:0;margin:0}
#awm-cu-mask-binding .mask-icon{border:0;background:transparent;padding:3px 6px;font-size:17px;border-radius:6px;line-height:1.2}
#awm-cu-mask-binding .mask-icon:hover{background:var(--soft,#f8f7f5)}
#awm-cu-mask-binding .mask-list{display:grid;grid-template-columns:minmax(0,1fr);gap:4px 16px}
@container (min-width:660px){#awm-cu-mask-binding .mask-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (min-width:1040px){#awm-cu-mask-binding .mask-list{grid-template-columns:repeat(3,minmax(0,1fr))}}
#awm-cu-mask-binding .mask-row{display:grid;grid-template-columns:28px minmax(45px,1fr) 94px 64px 22px;align-items:center;gap:6px;min-width:0;padding:5px 2px;border-radius:6px}
#awm-cu-mask-binding input.mask-word{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;padding-inline:5px}
#awm-cu-mask-binding .mask-delete{width:22px;height:28px;border:0;background:transparent;padding:0;font-size:18px;line-height:1;border-radius:5px;opacity:.6}
#awm-cu-mask-binding .mask-delete:hover,#awm-cu-mask-binding .mask-delete:focus-visible{opacity:1;background:var(--soft,#f8f7f5)}
#awm-cu-mask-binding .mask-switch{position:relative;width:28px;height:16px;min-width:28px;padding:0;border:1px solid var(--line,#c6bdca);border-radius:10px;background:var(--soft,#e6e0e8);transition:background .15s}
#awm-cu-mask-binding .mask-switch:after{content:'';position:absolute;left:1px;top:1px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px #0003;transition:transform .15s}
#awm-cu-mask-binding .mask-switch[aria-checked=true]{background:var(--mask-accent);border-color:var(--mask-accent)}
#awm-cu-mask-binding .mask-switch[aria-checked=true]:after{transform:translateX(12px)}
#awm-cu-mask-binding .mask-switch:focus-visible{outline:2px solid var(--mask-accent);outline-offset:3px}
#awm-cu-mask-binding .mask-field{font:inherit;font-size:12px;min-width:0;width:100%;height:30px;min-height:0;margin:0;padding:4px 7px;color:inherit;background:var(--panel,#fff);border:1px solid var(--line,#c6bdca);border-radius:8px;box-shadow:none;outline:none}
#awm-cu-mask-binding .mask-field:focus{border-color:var(--mask-accent)}
#awm-cu-mask-binding .mask-field[hidden]{display:none}
#awm-cu-mask-binding .mask-add{display:flex;gap:6px;margin-top:6px}
#awm-cu-mask-binding .mask-add[hidden]{display:none}
@container (max-width:340px){#awm-cu-mask-binding .mask-row{grid-template-columns:28px minmax(34px,1fr) 80px 52px 20px;gap:4px}}
`;

export function mountCuMaskBinding(doc,target,side){
 if(!doc?.body)return;
 doc.getElementById('awm-cu-mask-binding')?.remove();if(!target?.id||target.kind!=='existing')return;
 const anchor=doc.querySelector('.avatar-row');if(!anchor)return;
 if(!doc.getElementById('awm-cu-mask-style')){const style=doc.createElement('style');style.id='awm-cu-mask-style';style.textContent=css;doc.head.append(style);}
 const key=bindingKey(side,target.id),entries=store().entries??={};
 const legacy=context().extensionSettings?.mask_helper_manual_data?.manual||[];
 const previous=entries[key],match=legacy.find(item=>item.word===target.name);
 const defaults={on:previous?previous.enabled!==false:match?.on!==false,style:previous?.style||match?.style||'text',custom:previous?.custom||match?.custom||(side==='char'?'C':'U')};
 const value={...previous,name:target.name,enabled:defaults.on,style:defaults.style,custom:defaults.custom,words:previous?wordsFor(previous).map(item=>({...item})):[],excluded:[...(previous?.excluded||[])]};
 const snapshot=()=>{try{return doc.defaultView?.__mmSnapshot?.()?.card||{};}catch(_){return {};}};
 const save=()=>{entries[key]=value;context().saveSettingsDebounced();globalThis.dispatchEvent(new Event('awm-mask-bindings-changed'));};
 const detect=()=>{let changed=false;for(const word of extractProfileNames(target,snapshot())){if(value.excluded.includes(word)||value.words.some(item=>item.word===word))continue;const old=legacy.find(item=>item.word===word);value.words.push({word,...defaults,...(old?{on:old.on,style:old.style,custom:old.custom}:{})});changed=true;}if(changed||!previous)save();};
 const root=doc.createElement('section');root.id='awm-cu-mask-binding';root.setAttribute('aria-label','名字打码');
 const heading=doc.createElement('div');heading.className='mask-heading';const title=doc.createElement('strong');title.textContent='名字管理';
 const actions=doc.createElement('div');actions.className='mask-actions';const refresh=doc.createElement('button'),plus=doc.createElement('button');
 for(const [button,text,label]of [[refresh,'↻','从人设重新检测名字'],[plus,'＋','补充关键词']]){button.type='button';button.className='mask-icon';button.textContent=text;button.title=label;button.setAttribute('aria-label',label);}
 actions.append(refresh,plus);heading.append(title,actions);
 const list=doc.createElement('div');list.className='mask-list';
 const addLine=doc.createElement('form');addLine.className='mask-add';addLine.hidden=true;const input=doc.createElement('input');input.className='mask-field';input.placeholder='补充关键词';const add=doc.createElement('button');add.type='submit';add.className='mask-icon';add.textContent='＋';addLine.append(input,add);
 const draw=()=>{list.replaceChildren();for(const item of value.words){
  const row=doc.createElement('div');row.className='mask-row';row.dataset.word=item.word;
  const toggle=doc.createElement('button');toggle.type='button';toggle.className='mask-switch';toggle.setAttribute('role','switch');toggle.setAttribute('aria-checked',String(item.on));toggle.setAttribute('aria-label','打码 '+item.word);toggle.onclick=()=>{item.on=!item.on;toggle.setAttribute('aria-checked',String(item.on));save();};
  const name=doc.createElement('input');name.type='text';name.className='mask-field mask-word';name.value=item.word;name.title='编辑匹配词';name.setAttribute('aria-label','匹配词 '+item.word);name.maxLength=48;
  name.oninput=()=>name.setCustomValidity('');
  name.onchange=()=>{const next=name.value.trim();if(next===item.word){name.value=next;return;}if(!next||value.words.some(other=>other!==item&&other.word===next)){name.value=item.word;name.setCustomValidity(next?'这个匹配词已存在':'匹配词不能为空');name.reportValidity();return;}value.excluded=[...new Set([...value.excluded,item.word])].filter(word=>word!==next);item.word=next;save();draw();};
  name.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();name.blur();}};
  const remove=doc.createElement('button');remove.type='button';remove.className='mask-delete';remove.textContent='×';remove.title='删除匹配词';remove.setAttribute('aria-label','删除匹配词 '+item.word);remove.onclick=()=>{value.excluded=[...new Set([...value.excluded,item.word])];value.words=value.words.filter(other=>other!==item);save();draw();};
  const style=doc.createElement('select');style.className='mask-field';style.setAttribute('aria-label',item.word+'的打码样式');for(const [id,text]of styles){const option=doc.createElement('option');option.value=id;option.textContent=text;style.append(option);}style.value=item.style;
  const custom=doc.createElement('input');custom.className='mask-field';custom.value=item.custom||'';custom.setAttribute('aria-label',item.word+'打码为');custom.title='文字或 Emoji，可为这个名字设置不同变体';
  const sync=()=>{custom.hidden=!['text','emoji'].includes(item.style);custom.placeholder=item.style==='emoji'?'🌸':'XX';};
  style.onchange=()=>{item.style=style.value;sync();save();};custom.oninput=()=>{item.custom=custom.value;save();};sync();
  row.append(toggle,name,style,custom,remove);list.append(row);
 }};
 refresh.onclick=()=>{detect();draw();};plus.onclick=()=>{addLine.hidden=!addLine.hidden;if(!addLine.hidden)input.focus();};
 addLine.onsubmit=event=>{event.preventDefault();for(const word of input.value.split(/[,，、\n]+/).map(word=>word.trim()).filter(Boolean)){if(word.length<=48&&!value.words.some(item=>item.word===word)){value.excluded=value.excluded.filter(excluded=>excluded!==word);value.words.push({word,...defaults});}}input.value='';save();draw();};
 root.append(heading,list,addLine);anchor.after(root);detect();draw();
}

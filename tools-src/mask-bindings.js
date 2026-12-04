import {user_avatar} from '/scripts/personas.js';
const context=()=>globalThis.SillyTavern?.getContext?.()||{};
function store(){const ctx=context();if(!ctx.extensionSettings)throw Error('酒馆设置尚未就绪');return ctx.extensionSettings.awmMaskBindingsV1??={entries:{}};}
const bindingKey=(side,id)=>side+':'+String(id);
export function blockedMaskWords(){return new Set(Object.values(store().entries||{}).filter(e=>!e.enabled).flatMap(e=>[e.name,...(e.aliases||[])].filter(Boolean)));}
export function boundMaskTargets(){
 const ctx=context(),result=[];for(const [key,item]of Object.entries(store().entries||{})){
  if(!item.enabled)continue;const current=key===bindingKey('char',ctx.characters?.[ctx.characterId]?.avatar)?ctx.name2:key===bindingKey('user',user_avatar)?ctx.name1:'';
  for(const word of new Set([current,item.name,...(item.aliases||[])].filter(Boolean)))result.push({word,on:true,style:item.style||'text',custom:item.custom||''});
 }return result.sort((a,b)=>b.word.length-a.word.length);
}
export function mountCuMaskBinding(doc,target,side){
 if(!doc?.body)return;
 doc.getElementById('awm-cu-mask-binding')?.remove();if(!target?.id||target.kind==='new')return;
 const anchor=doc.querySelector('.avatar-row');if(!anchor)return;
 const key=bindingKey(side,target.id),entries=store().entries??={};
 const legacy=context().extensionSettings?.mask_helper_manual_data?.manual?.find(item=>item.word===target.name);
 let value=entries[key]||{enabled:legacy?.on===true,name:target.name,style:legacy?.style||'text',custom:legacy?.custom||(side==='char'?'C':'U'),aliases:[]};
 value={...value,aliases:Array.isArray(value.aliases)?value.aliases:[]};
 const root=doc.createElement('div');root.id='awm-cu-mask-binding';root.style.cssText='padding:8px 0;display:grid;gap:6px;font:inherit;min-width:0';
 const line=doc.createElement('div');line.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';
 const label=doc.createElement('label');label.style.cssText='display:flex;align-items:center;gap:5px;white-space:nowrap';const enabled=doc.createElement('input');enabled.type='checkbox';enabled.style.cssText='flex:0 0 16px;width:16px;height:16px;margin:0';enabled.checked=value.enabled;label.append(enabled,doc.createTextNode('截图替换名'));
 const style=doc.createElement('select');for(const [id,text]of [['text','文字'],['emoji','Emoji'],['blur','模糊'],['black','黑条'],['mosaic','马赛克']]){const option=doc.createElement('option');option.value=id;option.textContent=text;style.append(option);}style.value=value.style;
 const replacement=doc.createElement('input');replacement.type='text';replacement.value=value.custom;replacement.placeholder=side==='char'?'角色替换名':'User 替换名';replacement.setAttribute('aria-label','截图替换名');replacement.style.cssText='flex:1 1 110px;min-width:80px;width:0';
 line.append(label,style,replacement);const details=doc.createElement('details'),summary=doc.createElement('summary'),chips=doc.createElement('div');chips.style.cssText='display:flex;gap:5px;flex-wrap:wrap;padding:6px 0';
 const addLine=doc.createElement('div');addLine.style.cssText='display:flex;gap:6px';const input=doc.createElement('input');input.placeholder='添加小名／昵称';input.style.cssText='flex:1;min-width:0';const add=doc.createElement('button');add.type='button';add.textContent='＋';add.setAttribute('aria-label','添加昵称');addLine.append(input,add);details.append(summary,chips,addLine);
 const save=()=>{value={...value,name:target.name,enabled:enabled.checked,style:style.value,custom:replacement.value};entries[key]=value;context().saveSettingsDebounced();globalThis.dispatchEvent(new Event('awm-mask-bindings-changed'));};
 const draw=()=>{summary.textContent='小名／昵称'+(value.aliases.length?' · '+value.aliases.length:'');chips.replaceChildren();for(const alias of value.aliases){const chip=doc.createElement('span');chip.style.cssText='display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid var(--line,var(--SmartThemeBorderColor,#aaa));border-radius:12px';const remove=doc.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除昵称 '+alias);remove.style.cssText='border:0;padding:0 2px;background:none;color:inherit';remove.onclick=()=>{value.aliases=value.aliases.filter(v=>v!==alias);save();draw();};chip.append(doc.createTextNode(alias),remove);chips.append(chip);}};
 const addAlias=()=>{const names=input.value.split(/[,，、\n]+/).map(v=>v.trim()).filter(Boolean);value.aliases=[...new Set([...value.aliases,...names])];input.value='';save();draw();};add.onclick=addAlias;input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();addAlias();}};
 for(const field of [enabled,style,replacement])field.onchange=save;
 root.append(line,details);for(const control of [style,replacement,input,add]){control.style.font='inherit';control.style.color='inherit';control.style.boxSizing='border-box';control.style.borderRadius='6px';control.style.border='1px solid var(--line,var(--SmartThemeBorderColor,#aaa))';control.style.background='var(--panel,var(--SmartThemeBlurTintColor,transparent))';control.style.padding='4px 7px';}
 anchor.after(root);draw();
}

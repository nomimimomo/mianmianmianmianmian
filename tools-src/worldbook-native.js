import {eventSource,event_types,getRequestHeaders} from '/script.js';
import {world_names,world_info,selected_world_info,METADATA_KEY,loadWorldInfo,openWorldInfoEditor} from '/scripts/world-info.js';
import {power_user} from '/scripts/power-user.js';
import {settings,saveExtensionSettings} from './upstream/features/state.js';
import {buildWorldbookOwners,ownerNote,characterBinding,getLoadedWorldbooks} from './worldbook-binding-index.js';
import {installWorldInfoSearchReplacePanel,removeWorldInfoSearchReplacePanel} from './upstream/worldinfo/searchReplace.js';
import {startMobileWorldbook,refreshMobileWorldbook} from './upstream/worldinfo/mobile-worldbook.js';

const selects='#world_editor_select,#world_info,select#WIMultiSelector,#WIMultiSelector select,.character_world_info_selector,.character_extra_world_info_selector';
const choiceSelector='#WIMultiSelector .select2-selection__choice,.awm-compat-wi-global-selector-chip,.bai-bai-wi-global-selector-chip';
const removeSelector='.select2-selection__choice__remove,.awm-compat-wi-global-selector-chip-remove,.bai-bai-wi-global-selector-chip-remove';
let started=false,owners=new Map(),queued=false,loading=null,dirty=true,openSelect=null;
let loadedPanel=null, loadedSignature='', openRevision=0;
const knownRoots=new WeakSet(),fetched=new Map(),revisions=new Map(),optionLabels=new WeakMap();
const panelState={worldInfoSearchReplacePanel:null,worldInfoSearchReplaceHandlers:[],worldInfoSearchReplaceStats:null};
const ctx=()=>globalThis.SillyTavern?.getContext?.()||{};
const nativeName=value=>{const text=String(value??'');return /^\d+$/.test(text)&&world_names?.[Number(text)]!==undefined?world_names[Number(text)]:world_names?.includes(text)?text:null;};
function nameForOption(option){return nativeName(option?.value)|| (world_names.includes(option?.textContent?.trim())?option.textContent.trim():null);}
function globalSelect(){return document.querySelector('select#WIMultiSelector,#WIMultiSelector select');}
function nameForChoice(choice){
 const data=globalThis.jQuery?.(choice).data?.('data');
 if(data){const name=nameForOption(data.element)||nativeName(data.id);if(name)return name;}
 if(choice.matches('.awm-compat-wi-global-selector-chip,.bai-bai-wi-global-selector-chip'))return nameForOption([...globalSelect()?.options||[]].find(option=>option.value===choice.dataset.value));
 // Select2 4.0 renders the raw title; 4.1 renders a separate display span.
 const title=choice.getAttribute('title');if(world_names.includes(title))return title;
 const display=choice.querySelector('.select2-selection__choice__display')||choice;
 const copy=display.cloneNode(true);copy.querySelectorAll(removeSelector+',.awm-worldbook-owner-note').forEach(node=>node.remove());
 const text=copy.textContent.trim();return world_names.includes(text)?text:null;
}
function appendNote(node,name){
 const note=ownerNote(owners.get(name));let span=node.querySelector(':scope > .awm-worldbook-owner-note');
 if(!note){span?.remove();return;}
 if(!span){span=document.createElement('span');span.className='awm-worldbook-owner-note';node.append(span);}
 const text=' · '+note;if(span.textContent!==text)span.textContent=text;
}
function observeRoot(root){if(!root||knownRoots.has(root))return;knownRoots.add(root);new MutationObserver(scheduleRender).observe(root,{childList:true,subtree:true});}
async function openLoadedWorldbook(name, category) {
 const revision=++openRevision;
 try {
  if(!world_names?.includes(name))throw Error('世界书已不存在');
  const data=await loadWorldInfo(name);
  if(revision!==openRevision)return;
  if(!data?.entries)throw Error('无法读取世界书条目');
  openWorldInfoEditor(name);
  if(nameForOption(document.getElementById('world_editor_select')?.selectedOptions[0])!==name){
   throw Error('酒馆没有打开对应的世界书');
  }
  console.debug('[鱼板面] 已加载世界书：打开成功',{category});
 } catch(error) {
  if(revision!==openRevision)return;
  console.error('[鱼板面] 已加载世界书：打开失败',{category,error});
  globalThis.toastr?.error?.(error.message||'世界书编辑器打开失败');
 }
}
function renderLoadedWorldbooks() {
 const drawer=document.getElementById('WorldInfo');
 if(!drawer)return;
 const holder=drawer.querySelector('#wi-holder')||drawer;
 if(!loadedPanel||loadedPanel.parentNode!==holder){
  loadedPanel=document.createElement('section');
  loadedPanel.className='awm-loaded-worldbooks';
  loadedPanel.setAttribute('aria-labelledby','awm-loaded-worldbooks-title');
  const popup=holder.querySelector(':scope > #world_popup');
  holder.insertBefore(loadedPanel,popup);
  loadedSignature='';
 }
 const rows=getLoadedWorldbooks({
  context:ctx(),powerUser:power_user,chatWorldKey:METADATA_KEY,globalBooks:selected_world_info,
  charLore:world_info?.charLore,cache:settings.worldbookBindingCache||{},worldNames:world_names||[],
 });
 const signature=JSON.stringify(rows);
 if(signature===loadedSignature)return;
 loadedSignature=signature;
 const title=document.createElement('h4');title.id='awm-loaded-worldbooks-title';title.textContent='已加载世界书';
 const list=document.createElement('dl');
 for(const [category,names] of rows){
  const row=document.createElement('div'), label=document.createElement('dt'), books=document.createElement('dd');
  label.textContent=category+'：';
  if(!names.length)books.textContent='无';
  for(const name of names){
   const button=document.createElement('button');button.type='button';button.textContent=name;
   button.addEventListener('click',()=>void openLoadedWorldbook(name,category));
   books.append(button);
  }
  row.append(label,books);list.append(row);
 }
 loadedPanel.replaceChildren(title,list);
 console.debug('[鱼板面] 已加载世界书：读取绑定',Object.fromEntries(rows.map(([category,names])=>[category,names.length])));
}
function render(){
 if(!world_names)return;
 renderLoadedWorldbooks();
 for(const select of document.querySelectorAll(selects)){
  observeRoot(select.parentElement);
  for(const option of select.options){
   const name=nameForOption(option);if(!name)continue;
   if(!optionLabels.has(option))optionLabels.set(option,option.getAttribute('label'));
   const note=ownerNote(owners.get(name)),original=optionLabels.get(option),label=note?name+' · '+note:original;
   if(label===null){if(option.hasAttribute('label'))option.removeAttribute('label');}else if(option.getAttribute('label')!==label)option.setAttribute('label',label);
  }
 }
 for(const choice of document.querySelectorAll(choiceSelector)){
  const name=nameForChoice(choice);if(!name)continue;
  const label=choice.querySelector('.select2-selection__choice__display,.awm-compat-wi-global-selector-chip-label,.bai-bai-wi-global-selector-chip-label')||choice;
  appendNote(label,name);
 }
 // Annotate an existing plugin's chips/options; never create or replace its selector.
 for(const option of document.querySelectorAll('.awm-compat-wi-global-selector-option,.bai-bai-wi-global-selector-option')){
  const name=nameForOption([...globalSelect()?.options||[]].find(item=>item.value===option.dataset.value));if(name)appendNote(option,name);
 }
 if(openSelect?.matches?.(selects))for(const result of document.querySelectorAll('.select2-results__option')){
  const data=globalThis.jQuery?.(result).data?.('data');
  const copy=result.cloneNode(true);copy.querySelectorAll('.awm-worldbook-owner-note').forEach(node=>node.remove());
  const name=nameForOption(data?.element)||nativeName(data?.id)||(world_names.includes(copy.textContent.trim())?copy.textContent.trim():null);
  if(name)appendNote(result,name);
 }
 const editorSelect=document.getElementById('world_editor_select'),editorDisplay=document.getElementById('select2-world_editor_select-container');
 if(editorDisplay){const name=nameForOption(editorSelect?.selectedOptions?.[0]);if(name)appendNote(editorDisplay,name);}
 if(settings.worldInfoSearchReplaceEnabled===true)installWorldInfoSearchReplacePanel(panelState);else removeWorldInfoSearchReplacePanel(panelState);
 refreshMobileWorldbook();
}
function scheduleRender(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;render();});}
function rebuild(){
 const context=ctx();owners=buildWorldbookOwners({characters:context.characters||[],charLore:world_info?.charLore,personas:power_user?.personas,descriptions:power_user?.persona_descriptions,cache:settings.worldbookBindingCache||{},worldNames:world_names});scheduleRender();
}
async function refresh(){
 dirty=true;if(loading)return loading;
 loading=(async()=>{while(dirty){
  dirty=false;const cards=ctx().characters||[],cache=settings.worldbookBindingCache??={},avatars=new Set(cards.map(card=>card?.avatar));let changed=false;
  for(const key of Object.keys(cache))if(!avatars.has(key)){delete cache[key];changed=true;}
  for(const card of cards){
   if(!card?.avatar)continue;const avatar=card.avatar,revision=revisions.get(avatar)||0;
   if(!card.shallow){const next=characterBinding(card);if(JSON.stringify(cache[avatar])!==JSON.stringify(next)){cache[avatar]=next;changed=true;}continue;}
   if(fetched.get(avatar)===revision)continue;
   try{
    const response=await fetch('/api/characters/get',{method:'POST',headers:getRequestHeaders(),body:JSON.stringify({avatar_url:avatar})});
    if(!response.ok)throw Error('HTTP '+response.status);
    const full=await response.json();if((revisions.get(avatar)||0)!==revision){dirty=true;continue;}
    if(!(ctx().characters||[]).some(item=>item?.avatar===avatar))continue;
    const next=characterBinding(full);if(JSON.stringify(cache[avatar])!==JSON.stringify(next)){cache[avatar]=next;changed=true;}fetched.set(avatar,revision);
   }catch(error){console.warn('[鱼板面] 世界书绑定备注暂未读全',avatar,error);fetched.set(avatar,revision);}
  }
  if(changed)saveExtensionSettings();rebuild();
 }})();try{await loading;}finally{loading=null;}
}
export function refreshNativeWorldbookTools(){if(started){rebuild();void refresh();}}
export function startNativeWorldbookTools(){
 if(started)return;started=true;
 startMobileWorldbook();
 const style=document.createElement('style');style.id='awm-worldbook-owner-note-style';style.textContent=`
 .awm-worldbook-owner-note{opacity:.7;font-size:.86em;white-space:normal}
 #WIMultiSelector .select2-selection__choice__display,.awm-compat-wi-global-selector-chip-label,.bai-bai-wi-global-selector-chip-label{cursor:pointer}
 .awm-loaded-worldbooks{min-width:0;max-width:100%;margin-block:8px;padding:7px;border:1px solid var(--SmartThemeBorderColor,currentColor);border-radius:6px}
 .awm-loaded-worldbooks h4{margin:0 0 4px}
 .awm-loaded-worldbooks dl,.awm-loaded-worldbooks dd{margin:0}
 .awm-loaded-worldbooks dl>div{display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:baseline;gap:4px 8px;padding-block:3px}
 .awm-loaded-worldbooks dd{display:flex;flex-wrap:wrap;gap:3px 10px;min-width:0}
 .awm-loaded-worldbooks button{width:auto;min-width:0;max-width:100%;height:auto;padding:0;border:0;background:none;color:inherit;text-align:start;font:inherit;white-space:normal;overflow-wrap:anywhere;text-overflow:clip;overflow:visible;text-decoration:underline;cursor:pointer}
 @media(max-width:600px){.awm-loaded-worldbooks dl>div{grid-template-columns:minmax(0,1fr)}}
 `;document.head.append(style);
 const findChoice=event=>{const target=event.target instanceof Element?event.target:null;if(!target||target.closest(removeSelector))return null;const choice=target.closest(choiceSelector);return choice&&nameForChoice(choice)?choice:null;};
 // The external selector handles pointerdown on document in capture phase.
 // Window capture wins regardless of extension load order, while × remains native.
 globalThis.addEventListener('pointerdown',event=>{if(findChoice(event)){event.stopImmediatePropagation();}},true);
 globalThis.addEventListener('click',event=>{const choice=findChoice(event);if(!choice)return;const name=nameForChoice(choice);event.preventDefault();event.stopImmediatePropagation();Promise.resolve(openWorldInfoEditor(name)).catch(error=>globalThis.toastr?.error?.(error.message||'世界书编辑器打开失败'));},true);
 document.addEventListener('change',event=>{if(event.target?.matches?.(selects))scheduleRender();});
 const jq=globalThis.jQuery;if(jq)jq(document).on('select2:open.awmWorldbookNotes',event=>{openSelect=event.target;observeRoot(document.querySelector('.select2-container--open .select2-results'));scheduleRender();}).on('select2:close.awmWorldbookNotes',()=>{openSelect=null;}).on('change.awmWorldbookNotes',selects,scheduleRender);
 // Observe only native worldbook surfaces and direct popup insertion, not chat text.
 new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1){if(node.matches?.('.select2-container,.awm-compat-wi-global-selector-dropdown,.bai-bai-wi-global-selector-dropdown'))observeRoot(node);scheduleRender();}}).observe(document.body,{childList:true});
 const dataChanged=()=>{rebuild();void refresh();};
 const characterChanged=payload=>{const context=ctx(),detail=payload?.detail||payload||{},card=detail.character||context.characters?.[detail.id??detail.chid];if(card?.avatar)revisions.set(card.avatar,(revisions.get(card.avatar)||0)+1);else for(const current of context.characters||[])if(current?.shallow)revisions.set(current.avatar,(revisions.get(current.avatar)||0)+1);dataChanged();};
 for(const key of ['CHARACTER_EDITED','CHARACTER_IMPORTED','CHARACTER_DUPLICATED','CHARACTER_RENAMED','CHARACTER_DELETED'])if(event_types[key])eventSource.on(event_types[key],characterChanged);
 for(const key of ['WORLDINFO_SETTINGS_UPDATED','WORLDINFO_UPDATED','PERSONA_CHANGED','PERSONA_UPDATED','PERSONA_RENAMED','PERSONA_DELETED','PERSONA_CREATED','SETTINGS_UPDATED','CHARACTER_PAGE_LOADED'])if(event_types[key])eventSource.on(event_types[key],dataChanged);
 for(const key of ['CHAT_CHANGED','CHAT_LOADED','GROUP_UPDATED'])if(event_types[key])eventSource.on(event_types[key],()=>{openRevision++;scheduleRender();});
 rebuild();void refresh();
}

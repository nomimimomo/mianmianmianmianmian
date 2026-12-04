let api=null,pending=null,enabled=false,host=null,generation=0,layerObserver=null;
const css=`
#wbo-manager-overlay.awm-worldbook-embedded{position:relative!important;inset:auto!important;z-index:auto!important;display:flex!important;align-items:stretch!important;justify-content:stretch!important;width:100%!important;height:100%!important;min-height:0!important;padding:0!important;pointer-events:auto!important;overflow:hidden;background:transparent!important}
#wbo-manager-overlay.awm-worldbook-embedded>.wbo-manager-modal{position:relative!important;inset:auto!important;transform:none!important;display:flex!important;flex:1 1 auto!important;width:100%!important;max-width:100%!important;min-width:0!important;height:100%!important;max-height:100%!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:hidden!important}
#wbo-manager-overlay.awm-worldbook-embedded .wbo-modal-close,#wbo-manager-overlay.awm-worldbook-embedded [data-wbo-minimize-btn],#wbo-manager-overlay.awm-worldbook-embedded [data-wbo-fullscreen-btn],#wbo-manager-overlay.awm-worldbook-embedded .wbo-resize-edge{display:none!important}
#wbo-manager-overlay.awm-worldbook-embedded .wbo-draggable-header{cursor:default!important;touch-action:auto!important}
#wbo-manager-overlay.awm-worldbook-embedded .wbo-mgr-window-scroll{flex:1;min-height:0;min-width:0;width:100%;overflow:hidden;display:flex;flex-direction:column}
#wbo-manager-overlay.awm-worldbook-embedded .wbo-mgr-list{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}
#wbo-manager-overlay.awm-worldbook-embedded .wbo-modal-header,#wbo-manager-overlay.awm-worldbook-embedded .wbo-mgr-subbar{flex:none}
#awm-worldbook-parking{display:none!important}
`;
function ensureStyle(){if(document.getElementById('awm-worldbook-embedded-style'))return;const style=document.createElement('style');style.id='awm-worldbook-embedded-style';style.textContent=css;document.head.append(style);}
function watchDialogLayers(){
 if(layerObserver)return;
 layerObserver=new MutationObserver(records=>{
  for(const record of records)for(const node of record.addedNodes){
   if(!host?.isConnected||node.nodeType!==1||!node.matches('.wbo-modal-overlay,.wbo-vis-backdrop,.weg-modal-backdrop')||node.id==='wbo-manager-overlay')continue;
   let layer=0;for(let parent=host;parent;parent=parent.parentElement)layer=Math.max(layer,parseInt(getComputedStyle(parent).zIndex,10)||0);
   for(const other of document.querySelectorAll('.wbo-modal-overlay,.wbo-vis-backdrop,.weg-modal-backdrop'))if(other!==node&&other.getClientRects().length)layer=Math.max(layer,parseInt(getComputedStyle(other).zIndex,10)||0);
   node.style.zIndex=String(Math.max(parseInt(getComputedStyle(node).zIndex,10)||0,layer+1));
  }
 });layerObserver.observe(document.body,{childList:true});
}
export async function applyWorldbookOrganizer(value){
 enabled=value===true;const operation=++generation;
 if(!enabled){layerObserver?.disconnect();layerObserver=null;api?.onDisable();api?.resetManagerIntegration?.();document.getElementById('awm-worldbook-parking')?.remove();document.getElementById('awm-worldbook-embedded-style')?.remove();return;}
 if(!api&&!pending&&document.getElementById('wbo-wand-entry'))throw Error('世界书整理独立版已启用，请先关闭独立版，避免重复加载');
 if(!pending)pending=import(new URL('../vendor/worldbook-organizer/index.js',import.meta.url).href).catch(error=>{pending=null;throw error;});
 const module=await pending;if(operation!==generation||!enabled)return;api=module;
 api.configureManagerIntegration(()=>{globalThis.__awmOpenWorldbookPage?.();});
 ensureStyle();watchDialogLayers();await api.onEnable();if(operation!==generation||!enabled)return;
 document.getElementById('wbo-wand-entry')?.remove();if(host?.isConnected)api.mountManagerPanel(host);
}
export function mountWorldbookOrganizer(value){host=value||null;if(!host)return;ensureStyle();if(enabled&&api)api.mountManagerPanel(host);}
export function parkWorldbookOrganizer(){api?.parkManagerPanel();host=null;}
globalThis.__awmMountWorldbook=mountWorldbookOrganizer;
globalThis.__awmParkWorldbook=parkWorldbookOrganizer;

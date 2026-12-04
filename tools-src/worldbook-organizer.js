let api=null,pending=null;
export async function applyWorldbookOrganizer(enabled){
 if(enabled){if(!api&&!pending&&document.getElementById('wbo-wand-entry'))throw Error('世界书整理独立版已启用，请使用其现有入口，避免重复加载');if(!pending)pending=import(new URL('../vendor/worldbook-organizer/index.js',import.meta.url).href).catch(error=>{pending=null;throw error;});api=await pending;await api.onEnable();}
 else api?.onDisable();
}

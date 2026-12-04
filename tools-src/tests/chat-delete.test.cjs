const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
async function setup(mode){
 const rows=[{mes:'a'},{mes:'b'},{mes:'c'}];let prints=0,saves=0,calls=0,identity='one';
 const context=vm.createContext({console:{warn(){},error(){}},document:{querySelectorAll:()=>[]}});
 context.TavernHelper={marker:true,async deleteChatMessages(ids,options){calls++;assert.equal(this.marker,true);assert.equal(options.refresh,'none');if(mode==='before')throw Error('before');for(const id of [...ids].sort((a,b)=>b-a))rows.splice(id,1);if(mode==='switch')identity='two';if(mode==='after')throw Error('after');}};
 context.SillyTavern={getContext:()=>({chat:rows})};
 const module=new vm.SourceTextModule(fs.readFileSync(path.join(root,'chat-delete.js'),'utf8'),{context});
 await module.link(()=>new vm.SyntheticModule(['chat','getCurrentChatId','printMessages','saveChatConditional'],function(){this.setExport('chat',[]);this.setExport('getCurrentChatId',()=>identity);this.setExport('printMessages',async()=>{prints++;if(mode==='render')throw Error('render');});this.setExport('saveChatConditional',async()=>{saves++;});},{context}));await module.evaluate();
 return {api:module.namespace,rows,counts:()=>({prints,saves,calls})};
}
(async()=>{
 const first=await setup();await first.api.deleteSelectedMessages([1]);assert.deepEqual(first.rows.map(m=>m.mes),['a','c']);assert.deepEqual(first.counts(),{prints:1,saves:0,calls:1});
 const after=await setup('after');await after.api.deleteSelectedMessages([1]);assert.deepEqual(after.rows.map(m=>m.mes),['a','c']);assert.deepEqual(after.counts(),{prints:1,saves:1,calls:1});
 const before=await setup('before');await assert.rejects(before.api.deleteSelectedMessages([1]),/before/);assert.equal(before.rows.length,3);assert.equal(before.counts().calls,1);
 const render=await setup('render');assert.ok((await render.api.deleteSelectedMessages([1])).refreshError);assert.equal(render.rows.length,2);assert.equal(render.counts().calls,1);
 const switched=await setup('switch');assert.equal((await switched.api.deleteSelectedMessages([1])).switched,true);assert.equal(switched.counts().prints,0);
 const invalid=await setup();await assert.rejects(invalid.api.deleteSelectedMessages([-1]),/所选楼层/);assert.equal(invalid.counts().calls,0);
 console.log('PASS: first delete, receiver/options, live chat source, post-delete exception recovery without retry, pre-delete failure, refresh failure, chat-switch guard, invalid selection');
})().catch(e=>{console.error(e);process.exitCode=1;});

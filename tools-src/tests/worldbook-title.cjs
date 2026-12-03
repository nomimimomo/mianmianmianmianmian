const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const indexPath=process.argv[2]||path.resolve(__dirname,'../../index.js');
const source=fs.readFileSync(indexPath,'utf8');
const body=source.slice(source.indexOf('    async function mmStoreBook('),source.indexOf('    function mmBoundCharBook(')).replace("await import('/scripts/world-info.js')",'nativeWorld');
async function run(side,title,tamper){
 let disk={entries:{1:{uid:1,comment:'旧标题',content:'旧正文',key:['old'],disable:false,position:4,extensions:{custom:true}},2:{uid:2,comment:'保留条目',content:'不变',key:[],disable:true,position:2}}};
 const original=structuredClone(disk);
 const runtime={loadedWorldbooks:{[side]:{name:'原世界书',entries:Object.values(disk.entries).map(e=>({_mmRaw:{uid:e.uid}}))}},bookClaims:new Set()};
 const context=vm.createContext({structuredClone,mmRuntime:runtime,mmPendingBookRenames:new Map(),mmLog:()=>{},
  mmSettingsFetch:async()=>({json:async()=>structuredClone(disk)}),
  mmApi:name=>name==='getWorldbookNames'?()=>['原世界书']:name==='getWorldbook'?async()=>structuredClone(Object.values(disk.entries)):()=>{throw Error('unexpected API '+name);},
  nativeWorld:{createWorldInfoEntry:(_,data)=>data.entries[3]={uid:3,comment:'',content:'',key:[],disable:false,position:1},saveWorldInfo:async(_,data)=>{disk=structuredClone(data);if(tamper==='title')disk.entries[1].comment='错误标题';if(tamper==='metadata')disk.entries[1].position=99;}}
 });
 vm.runInContext(body+'\nglobalThis.store=mmStoreBook;',context);
 const book={name:'原世界书',entries:[{id:'wb_1',comment:title,content:'新正文',keys:['new'],_mmRaw:{uid:1}},{id:'wb_2',comment:'保留条目',content:'不变',keys:[],_mmRaw:{uid:2}},{id:'new',comment:'新条目',content:'新建正文',keys:[]}]};
 const operation=context.store(side,book,{id:'test',name:'User'},'原世界书');
 if(tamper){await assert.rejects(operation,tamper==='title'?/回读不一致/:/参数核对不一致/);return;}
 assert.equal(await operation,'原世界书');
 assert.equal(disk.entries[1].comment,title);assert.equal(disk.entries[1].content,'新正文');
 assert.equal(disk.entries[1].position,original.entries[1].position);assert.deepEqual(disk.entries[1].extensions,original.entries[1].extensions);
 assert.deepEqual(disk.entries[2],original.entries[2]);assert.equal(disk.entries[3].comment,'新条目');
 assert.equal(book.entries[0]._mmRaw.comment,title);
}
(async()=>{await run('user','新标题');await run('char','C 的新标题');await run('user','');await run('user','标题','title');await run('user','标题','metadata');console.log('PASS: C/U existing and new entry titles, empty title, unrelated metadata preservation, readback title/metadata mismatch rejection');})().catch(e=>{console.error(e);process.exitCode=1;});

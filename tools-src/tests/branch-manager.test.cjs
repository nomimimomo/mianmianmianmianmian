const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
async function setup(mode=''){
 const original=[{name:'角色',mes:'开场白',is_user:false},{name:'我',mes:'接着聊',is_user:true},{name:'角色',mes:'原路线',is_user:false}];
 const state={chat:structuredClone(original),file:'主线',avatar:'c.png',ext:{},metadata:{integrity:'source-integrity'},opens:[],saves:0,posts:[],generating:false};
 const disk=new Map([['主线',[{chat_metadata:structuredClone(state.metadata)},...structuredClone(original)]],['旧分支',[{chat_metadata:{main_chat:'主线',awmBranchV1:{version:1,parentName:'主线',greetingIndex:2,worldbookPlan:{include:[3],exclude:[4]}}}},{name:'角色',mes:'另一条路线',is_user:false}]]]);
 const ctx=()=>({characterId:0,characters:[{avatar:state.avatar,name:'角色',chat:state.file}],chat:state.chat,extensionSettings:state.ext,chatMetadata:state.metadata,getRequestHeaders:()=>({'Content-Type':'application/json'}),saveSettingsDebounced:()=>state.saves++});
 const sandbox=vm.createContext({console,structuredClone,Date,Math,crypto:{randomUUID:()=> 'new-integrity'},SillyTavern:{getContext:ctx},fetch:async(url,options)=>{
  const body=JSON.parse(options.body);state.posts.push({url,body});let value;
  if(url==='/api/characters/chats')value=[...disk.keys()].map(file_name=>({file_name:file_name+'.jsonl'}));
  else if(url==='/api/chats/get'){value=disk.get(body.file_name)||[];if(mode==='corrupt-branch'&&body.file_name==='主线 - Branch #1')value=[{chat_metadata:{integrity:'wrong'}}];}
  else if(url==='/api/chats/save'){disk.set(body.file_name,structuredClone(body.chat));value={result:'ok'};}
  else throw Error('unexpected endpoint '+url);
  if(mode==='switch-on-list'&&url==='/api/characters/chats')state.avatar='other.png';
  return {ok:true,status:200,text:async()=>JSON.stringify(value)};
 }});
 const mocks={getCurrentChatId:()=>state.file,isGenerating:()=>state.generating,saveChatConditional:async()=>{state.saves++;if(mode!=='silent-source-failure')disk.set(state.file,[{chat_metadata:state.metadata},...structuredClone(state.chat)]);},openCharacterChat:async file=>{state.opens.push(file);state.file=file;state.chat=structuredClone(disk.get(file).slice(1));state.metadata=structuredClone(disk.get(file)[0].chat_metadata);}};
 const module=new vm.SourceTextModule(fs.readFileSync(path.join(root,'branch-manager.js'),'utf8'),{context:sandbox});
 await module.link(()=>new vm.SyntheticModule(Object.keys(mocks),function(){for(const [key,value]of Object.entries(mocks))this.setExport(key,value);},{context:sandbox}));await module.evaluate();
 return {api:module.namespace,state,disk,original};
}
(async()=>{
 const first=await setup();const before=JSON.stringify(first.state.chat);const made=await first.api.createBranchFromGreeting('新的开场白',{greetingIndex:3,worldbookPlan:{include:[1],exclude:[2]}});
 assert.equal(made.name,'主线 - Branch #1');assert.equal(made.greetingIndex,3);assert.deepEqual(first.state.opens,['主线 - Branch #1']);assert.equal(JSON.stringify(first.disk.get('主线').slice(1)),before,'original route content preserved');assert.equal(first.disk.get('主线')[0].chat_metadata.integrity,'source-integrity');assert.equal(first.disk.get(made.name)[0].chat_metadata.integrity,'new-integrity');assert.equal(first.state.chat.length,1);assert.equal(first.state.chat[0].mes,'新的开场白');
 const list=await first.api.listSavedBranches();assert.equal(list.find(x=>x.name===made.name).greetingIndex,3);assert.equal(list.find(x=>x.name===made.name).parentName,'主线');assert.ok(list.find(x=>x.name===made.name).isCurrent);
 const switcher=await setup();const opened=await switcher.api.openSavedBranch({name:'旧分支',avatar:'c.png'});assert.deepEqual(JSON.parse(JSON.stringify(opened.worldbookPlan)),{include:[3],exclude:[4]});assert.equal(switcher.state.file,'旧分支');assert.equal((await switcher.api.listSavedBranches()).find(x=>x.name==='旧分支').greetingIndex,2,'legacy recorded origin learned from actual target header');
 const fail=await setup('silent-source-failure');fail.state.chat.push({mes:'尚未保存'});await assert.rejects(()=>fail.api.createBranchFromGreeting('新开场白'),/尚未保存完整/);assert.deepEqual(fail.state.opens,[]);assert.equal(fail.disk.size,2);
 const corrupt=await setup('corrupt-branch');await assert.rejects(()=>corrupt.api.createBranchFromGreeting('新开场白'),/回读不一致/);assert.deepEqual(corrupt.state.opens,[]);assert.equal(corrupt.state.file,'主线');
 const mismatch=await setup('switch-on-list');await assert.rejects(()=>mismatch.api.listSavedBranches(),/聊天已切换/);
 const active=await setup();active.state.generating=true;await assert.rejects(()=>active.api.createBranchFromGreeting('新开场白'),/生成结束/);assert.deepEqual(active.state.opens,[]);
 const missing=await setup();await assert.rejects(()=>missing.api.openSavedBranch({name:'已删除分支',avatar:'c.png'}),/未能读取/);assert.deepEqual(missing.state.opens,[]);await assert.rejects(()=>missing.api.openSavedBranch({name:'主线',avatar:'wrong.png'}),/所选分支/);
 const double=await setup();const one=double.api.createBranchFromGreeting('新开场白');await assert.rejects(()=>double.api.createBranchFromGreeting('再来一次'),/正在切换/);await one;assert.equal(double.state.posts.filter(x=>x.url==='/api/chats/save').length,1);
 console.log('PASS: original route and integrity preserved, independent greeting branch, persisted lineage, saved branch navigation, source save verification, corrupt-readback refusal, generation/chat-owner guard, stale/missing branch protection, duplicate creation guard');
})().catch(error=>{console.error(error);process.exitCode=1;});

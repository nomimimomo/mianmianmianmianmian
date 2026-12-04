const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const sourceRoot=process.argv[2]||path.resolve(__dirname,'..');
const backup=[{user_name:'User',character_name:'角色',chat_metadata:{integrity:'old',custom:{kept:true}}},{name:'角色',mes:'开场白',is_user:false,swipes:['开场白','另一个版本'],swipe_info:[{extra:{model:'A'}},{extra:{model:'B'}}]},{name:'User',mes:'后续正文',is_user:true,extra:{custom:1}}];
async function fixture(mode=''){
 const character={avatar:'c.png',name:'角色',chat:'当前聊天'},existing=structuredClone(backup),disk=new Map([['当前聊天',existing],['恢复测试',structuredClone(backup)]]),calls=[];
 const ctx={characters:[character],characterId:0,getRequestHeaders:()=>({'Content-Type':'application/json'})};
 const sandbox=vm.createContext({console,Date,Math,crypto:{randomUUID:()=> 'fresh-integrity'},SillyTavern:{getContext:()=>ctx},fetch:async(url,options)=>{
  const body=JSON.parse(options.body);calls.push({url,body});let result;
  if(url==='/api/characters/chats'){if(mode==='bad-list')result=null;else result=[...disk.keys()].map(file_name=>({file_name:file_name+'.jsonl'}));if(mode==='character-changed')ctx.characters=[{...character}];}
  else if(url==='/api/chats/save'){if(mode==='save-failed')return {ok:false,status:500};disk.set(body.file_name,structuredClone(body.chat));result={result:'ok'};}
  else if(url==='/api/chats/get'){result=structuredClone(disk.get(body.file_name));if(mode==='verify-corrupt')result[1].mes='changed';}
  else throw Error('unexpected '+url);
  return {ok:true,status:200,json:async()=>result};
 }});
 const api=new vm.SourceTextModule(fs.readFileSync(path.join(sourceRoot,'backup-restore.js'),'utf8'),{context:sandbox});await api.link(()=>new vm.SyntheticModule([],function(){},{context:sandbox}));await api.evaluate();
 return {api:api.namespace,ctx,disk,calls,existing};
}
(async()=>{
 const first=await fixture();const text=backup.map(row=>JSON.stringify(row)).join('\n');
 const parsed=first.api.parseBackupChat('\uFEFF'+text);assert.equal(parsed.messages.length,2);assert.equal(parsed.messages[0].swipes[1],'另一个版本');
 const result=await first.api.restoreBackupToChat({text,avatar:'c.png',name:'恢复测试',sourceName:'backup.jsonl'});assert.equal(result.name,'恢复测试 (2)');assert.equal(result.count,2);assert.equal(first.ctx.characters[0].chat,'当前聊天');assert.equal(first.disk.get('当前聊天'),first.existing,'does not replace current chat');assert.equal(first.disk.get('恢复测试 (2)')[0].chat_metadata.integrity,'fresh-integrity');assert.deepEqual(first.disk.get('恢复测试 (2)').slice(1),backup.slice(1));assert.deepEqual(first.disk.get('恢复测试 (2)')[0].chat_metadata.custom,{kept:true});assert.equal(first.calls.find(call=>call.url==='/api/chats/save').body.force,false);
 const json=await fixture();assert.equal(json.api.parseBackupChat(JSON.stringify({messages:backup.slice(1)})).messages.length,2);
 for(const bad of ['',JSON.stringify(backup[0]),text+'\n{bad',JSON.stringify([{random:'not a chat'}]),JSON.stringify([backup[0],{mes:1}])]){const f=await fixture();await assert.rejects(()=>f.api.restoreBackupToChat({text:bad,avatar:'c.png',name:'新文件'}));assert.equal(f.calls.length,0);}
 const invalid=await fixture();await assert.rejects(()=>invalid.api.restoreBackupToChat({text,avatar:'c.png',name:'../overwrite'}));await assert.rejects(()=>invalid.api.restoreBackupToChat({text,avatar:'missing',name:'新'}));assert.equal(invalid.calls.length,0);
 for(const mode of ['bad-list','character-changed','save-failed','verify-corrupt']){const f=await fixture(mode);await assert.rejects(()=>f.api.restoreBackupToChat({text,avatar:'c.png',name:'新聊天'}));assert.equal(f.disk.get('当前聊天'),f.existing);assert.equal(f.ctx.characters[0].chat,'当前聊天');if(mode==='bad-list'||mode==='character-changed')assert.equal(f.calls.filter(call=>call.url==='/api/chats/save').length,0);}
 const double=await fixture();const one=double.api.restoreBackupToChat({text,avatar:'c.png',name:'新'});await assert.rejects(()=>double.api.restoreBackupToChat({text,avatar:'c.png',name:'新'}),/正在恢复/);await one;assert.equal(double.calls.filter(call=>call.url==='/api/chats/save').length,1);
 console.log('PASS: backup JSONL/JSON validation, complete messages/swipes/metadata, collision-free new chat save/readback, current chat preserved, malformed backup refusal, owner change/save/readback errors, duplicate recovery guard');
})().catch(error=>{console.error(error);process.exitCode=1;});

const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
(async()=>{
 let chatId='one';const rows=[{mes:'a',name:'角色'},{mes:'b',name:'角色'},{mes:'c',name:'角色'}],events={};
 const context=vm.createContext({console,$:()=>{},document:{createElement:()=>({}),getElementById:()=>null,head:{append(){}},querySelectorAll:()=>[]}});
 const file=path.resolve(__dirname,'../history-manager.js'),code=fs.readFileSync(file,'utf8')+'\nexport {historySelectionSnapshot,requireHistorySelection};';
 const module=new vm.SourceTextModule(code,{context});
 const mocks={'/script.js':{getCurrentChatId:()=>chatId,eventSource:{on:(name,fn)=>events[name]=fn},event_types:{CHAT_CHANGED:'changed'}},'./chat-delete.js':{liveChat:()=>rows}};
 await module.link(source=>{const names=new Set(Object.keys(mocks[source]||{}));for(const m of code.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gm))if(m[2]===source)for(const part of m[1].split(','))names.add(part.trim().split(/\s+as\s+/)[0]);return new vm.SyntheticModule([...names],function(){for(const name of names)this.setExport(name,mocks[source]?.[name]);},{context});});await module.evaluate();
 const {historySelectionSnapshot:capture,requireHistorySelection:valid}=module.namespace;
 const selected=capture([1]);rows.push({mes:'new'});assert.doesNotThrow(()=>valid(selected),'append keeps selected floor identity');
 rows.unshift({mes:'shift'});assert.throws(()=>valid(selected),/楼层已变化/,'shifting same IDs cannot act on wrong messages');rows.shift();assert.doesNotThrow(()=>valid(selected));
 rows[1].mes='edited';assert.throws(()=>valid(selected),/楼层已变化/,'editing invalidates a pending selection');rows[1].mes='b';rows[1]={mes:'b',name:'角色'};assert.throws(()=>valid(selected),/楼层已变化/,'identical-looking replacement still changes identity');
 const latest=capture([0]);chatId='two';assert.throws(()=>valid(latest),/楼层已变化/,'chat switch invalidates pending confirmations');
 console.log('PASS: chat history selection identity across append, shifted floors, edited/replaced messages and chat changes');
})().catch(error=>{console.error(error);process.exitCode=1;});

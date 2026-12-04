const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const repo=process.argv[2]||path.resolve(__dirname,'../..');
(async()=>{
 const {buildWorldbookOwners,ownerNote}=await import(pathToFileURL(path.join(repo,'tools-src/worldbook-binding-index.js')).href);
 const data={worldNames:['甲主书','甲附加一','甲附加二','乙主书','共用书','用户甲书','用户乙书','普通书','内嵌名字'],characters:[{avatar:'a.png',name:'甲',data:{extensions:{world:'甲主书'},character_book:{name:'内嵌名字'}}},{avatar:'b.png',name:'乙',data:{extensions:{world:'乙主书'}}},{avatar:'c.png',name:'丙',shallow:true}],charLore:[{name:'a',extraBooks:['甲附加一','共用书']},{name:'a.png',extraBooks:['甲附加二']},{name:'乙',extraBooks:['共用书']},{name:'已删除角色',extraBooks:['普通书']}],cache:{'c.png':{primary:'共用书'}},personas:{u:'用户甲',v:'用户乙',w:'用户丙'},descriptions:{u:{lorebook:'用户甲书'},v:{lorebook:'用户乙书'},w:{lorebook:'共用书'}}};
 const before=JSON.stringify(data),map=buildWorldbookOwners(data);
 for(const book of ['甲主书','甲附加一','甲附加二'])assert.equal(ownerNote(map.get(book)),'角色：甲');
 assert.equal(ownerNote(map.get('乙主书')),'角色：乙');assert.equal(ownerNote(map.get('用户甲书')),'User：用户甲');assert.equal(ownerNote(map.get('用户乙书')),'User：用户乙');
 assert.equal(ownerNote(map.get('共用书')),'角色：丙、甲、乙 · User：用户丙');
 assert.equal(ownerNote(map.get('普通书')),'','deleted characters are not an actual binding');
 assert.equal(ownerNote(map.get('内嵌名字')),'','matching embedded-book titles are not proof of a disk-book binding');
 assert.equal(JSON.stringify(data),before,'display metadata must not change original titles, card data or bindings');
 console.log('PASS: native worldbook owners: all character primary/extra/cache and User bindings, shared owners, no inferred bindings or mutations');
})().catch(error=>{console.error(error);process.exitCode=1;});

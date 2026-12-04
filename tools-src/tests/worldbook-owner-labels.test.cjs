const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const repo=process.argv[2]||path.resolve(__dirname,'../..');
(async()=>{
 const api=await import(pathToFileURL(path.join(repo,'vendor/worldbook-organizer/src/core.js')).href);
 const books=['甲主书','甲附加一','甲附加二','乙主书','共用书','用户甲书','用户乙书','普通书'];
 const bindingMap=api.buildCharacterBindingIndex({
  characters:[
   {avatar:'a.png',name:'甲',data:{extensions:{world:'甲主书'}}},
   {avatar:'b.png',name:'乙',data:{extensions:{world:'乙主书'}}},
   {avatar:'c.png',name:'丙',shallow:true},
  ],
  charLore:[{name:'a',extraBooks:['甲附加一','共用书']},{name:'a.png',extraBooks:['甲附加二']},{name:'乙',extraBooks:['共用书']}],
  cachedCharBindings:{'c.png':{name:'丙',primary:'共用书'}},
  worldNamesSet:new Set(books),
 });
 const personaMap=api.buildPersonaBindingIndex({personas:{u:'用户甲',v:'用户乙',w:'用户丙'},persona_descriptions:{u:{lorebook:'用户甲书'},v:{lorebook:'用户乙书'},w:{lorebook:'共用书'}}});
 const before=JSON.stringify({books,bindingMap:[...bindingMap],personaMap:[...personaMap]});
 const cls=api.classifyWorldbooks({worldNames:books,bindingMap,personaMap,settings:{charBookTitleMode:'char_only',aliases:{'甲附加一':'我的显示名'}}});
 for(const book of books)assert.equal(cls.byName.get(book).primaryTitle,book,'original title: '+book);
 for(const book of ['甲主书','甲附加一','甲附加二'])assert.match(cls.byName.get(book).subtitle,/角色：甲/);
 assert.equal(cls.byName.get('乙主书').subtitle,'角色：乙');
 assert.equal(cls.byName.get('用户甲书').subtitle,'人设：用户甲');
 assert.equal(cls.byName.get('用户乙书').subtitle,'人设：用户乙');
 assert.equal(cls.byName.get('共用书').subtitle,'角色：丙、甲、乙 · 人设：用户丙');
 assert.equal(cls.byName.get('普通书').subtitle,'');
 assert.match(cls.byName.get('甲附加一').subtitle,/我的显示名/);
 assert.ok(api.matchesSearch(cls.byName.get('用户乙书'),'用户乙'));
 assert.equal(JSON.stringify({books,bindingMap:[...bindingMap],personaMap:[...personaMap]}),before,'classification never changes book identity or bindings');
 const original=api.classifyWorldbooks({worldNames:books,bindingMap,personaMap,settings:{charBookTitleMode:'original'}});
 assert.equal(original.byName.get('共用书').primaryTitle,'共用书');assert.equal(original.byName.get('共用书').subtitle,'');
 console.log('PASS: original worldbook titles, all character primary/extra/cache bindings, all persona books, shared owners, alias annotation, searchable owners, stable identities');
})().catch(e=>{console.error(e);process.exitCode=1;});

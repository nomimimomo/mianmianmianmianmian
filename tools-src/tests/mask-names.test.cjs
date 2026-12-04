const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 const extensionSettings={};const context=vm.createContext({SillyTavern:{getContext:()=>({extensionSettings})}});
 const mod=new vm.SourceTextModule(fs.readFileSync(path.join(__dirname,'../mask-bindings.js'),'utf8'),{context});
 await mod.link(()=>new vm.SyntheticModule(['user_avatar'],function(){this.setExport('user_avatar','u.png');},{context}));await mod.evaluate();
 const names=(description,name='江君在')=>Array.from(mod.namespace.extractProfileNames({name},{data:{name,description}}));
 assert.deepEqual(names('name: 江君在 (Jiang Junzai)\n昵称：岁岁、在在\naliases:\n - 阿在\n - 君君\n好友姓名:叶知微'),['江君在','岁岁','在在','阿在','君君']);
 assert.deepEqual(names('| 姓名 | 花照影 |\n| 别名 | 小花、知微 |','花照影'),['花照影','小花','知微']);
 assert.deepEqual(names('<nickname>小花</nickname>\nName("Hua Zhaoying")\n昵称:小花（亲昵称呼）','花照影'),['花照影','小花','Hua Zhaoying']);
 assert.deepEqual(names('{"name":"江君在","aliases":["岁岁","在在"]}'),['江君在','岁岁','在在']);
 assert.deepEqual(names('name: Alice Smith\nEnglish Name: Mary Jane\n昵称: May','Alice Smith'),['Alice Smith','Mary Jane','May']);
 assert.deepEqual(names('昵称：无\n称呼:暂无\n正文:叶知微也是角色\n世界书内容:花照影'),['江君在']);
 extensionSettings.awmMaskBindingsV1={entries:{'user:u.png':{name:'江君在',enabled:true,custom:'U',aliases:['岁岁']},'char:c.png':{excluded:['已删除旧名'],words:[{word:'花照影',on:true,style:'text',custom:'C'},{word:'小花',on:true,style:'text',custom:'C泡'},{word:'知微',on:false,style:'emoji',custom:'🌸'}]}}};
 assert.ok(mod.namespace.boundMaskTargets().some(t=>t.word==='岁岁'&&t.custom==='U'));
 assert.ok(mod.namespace.boundMaskTargets().some(t=>t.word==='小花'&&t.custom==='C泡'));
 assert.ok(mod.namespace.blockedMaskWords().has('知微'));
 assert.ok(mod.namespace.blockedMaskWords().has('已删除旧名'),'excluded words also block the legacy manual mask fallback');
 console.log('PASS: explicit profile names and aliases in Markdown/YAML/XML/JSON, explicit English names without parenthetical romanization, no prose guessing, legacy mappings, independent mask variants');
})().catch(error=>{console.error(error);process.exitCode=1;});

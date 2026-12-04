const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
async function setup(failVerify=false){
 const card={avatar:'c.png',first_mes:'new',data:{alternate_greetings:['other'],extensions:{regex_scripts:[{id:'r',replaceString:'new'}]}}};
 let disk={data:{first_mes:'old',alternate_greetings:[],extensions:{untouched:{value:7},regex_scripts:[]}}},writes=0,removed=0;
 const context={characterId:0,characters:[card],extensionSettings:{},eventSource:{on(){},removeListener(){removed++;}},getRequestHeaders:()=>({'Content-Type':'application/json'})};
 const sandbox=vm.createContext({console,structuredClone,Proxy,Map,Set,Promise,JSON,document:{addEventListener(){},removeEventListener(){}},MutationObserver:class{disconnect(){}},ResizeObserver:class{disconnect(){}},setTimeout,clearTimeout,setInterval,clearInterval,confirm:()=>true,addEventListener(){},removeEventListener(){},localStorage:{},SillyTavern:{getContext:()=>context},fetch:async(url,options)=>{
  const body=JSON.parse(options.body);
  if(url.endsWith('/merge-attributes')){writes++;assert.equal(body.avatar,'c.png');disk.data={...disk.data,...body.data};if(failVerify)disk.data.first_mes='wrong';return {ok:true};}
  return {ok:true,json:async()=>structuredClone(disk)};
 }});
 const source=fs.readFileSync(path.join(root,'script-scope.js'),'utf8');const module=new vm.SourceTextModule(source,{context:sandbox});
 await module.link(source=>new vm.SyntheticModule(source==='/script.js'?[]:['Popup','POPUP_TYPE','POPUP_RESULT','callGenericPopup'],function(){if(source!=='/script.js'){this.setExport('Popup',class{});this.setExport('POPUP_TYPE',{});this.setExport('POPUP_RESULT',{CANCELLED:0});this.setExport('callGenericPopup',()=>{});}},{context:sandbox}));await module.evaluate();
 return {scope:module.namespace.createScriptScope(),context,counts:()=>({writes,removed}),disk:()=>disk};
}
(async()=>{
 const test=await setup();await test.scope.env.SillyTavern.saveCharacter(0);assert.equal(test.counts().writes,1);assert.equal(test.disk().data.first_mes,'new');assert.deepEqual(test.disk().data.alternate_greetings,['other']);assert.deepEqual(test.disk().data.extensions.untouched,{value:7});assert.equal(test.disk().data.extensions.regex_scripts[0].replaceString,'new');
 test.scope.env.eventOn('x',()=>{});test.scope.dispose();assert.equal(test.counts().removed,1);
 const wrong=await setup(true);await assert.rejects(wrong.scope.env.SillyTavern.saveCharacter(0),/回读不一致/);wrong.scope.dispose();
 const switched=await setup();switched.context.characterId=1;await assert.rejects(switched.scope.env.SillyTavern.saveCharacter(0),/角色已切换/);assert.equal(switched.counts().writes,0);switched.scope.dispose();
 console.log('PASS: greeting character patch/readback, alternate greetings, regex patch preserves unrelated metadata, save failure rejection, changed-character protection, event cleanup');
})().catch(error=>{console.error(error);process.exitCode=1;});

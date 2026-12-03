const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
async function load(file,mocks={}){
 const code=fs.readFileSync(file,'utf8'),context=vm.createContext({console,setTimeout,clearTimeout});
 const mod=new vm.SourceTextModule(code,{context});
 await mod.link(source=>{const names=new Set(Object.keys(mocks[source]||{}));for(const hit of code.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gm)){if(hit[2]===source)for(const n of hit[1].split(','))names.add(n.trim().split(/\s+as\s+/)[0]);}return new vm.SyntheticModule([...names],function(){for(const name of names)this.setExport(name,mocks[source]?.[name]);},{context});});
 await mod.evaluate();return mod.namespace;
}
(async()=>{
let model='model-a';const queue={};const counts={a:12,b:99,c:30,chatHistory:100};
const manager={serviceSettings:{prompts:[{identifier:'a',content:'alpha'},{identifier:'b',content:'beta'},{identifier:'c',content:'gamma'},{identifier:'chatHistory',marker:true}]},tokenHandler:{getCounts:()=>counts},getPromptOrderForCharacter:()=>[{identifier:'a',enabled:true},{identifier:'b',enabled:false},{identifier:'c',enabled:true},{identifier:'chatHistory',enabled:true}]};
const m=await load(require('path').join(__dirname,'../upstream/preset/switchFast.js'),{
 '@sillytavern/scripts/openai':{promptManager:manager},
 '@sillytavern/scripts/tokenizers':{getTokenizerModel:()=>model},
 '@sillytavern/scripts/utils':{getStringHash:s=>s},
 './constants.js':{PRESET_CONTEXT_INJECTION_PROMPT_IDS:new Set(['chatHistory']),PRESET_EFFECTIVE_TOKEN_HEADER_PENDING_TEXT:'预设总Token: 计算中'},
 './state.js':{extensionState:{},settings:{}},
 './tokenizer.js':{getPromptManagerTokenRefreshQueueState:()=>queue},
 './groupState.js':{getPresetPromptGroupState:()=>({groups:[{id:'off',enabled:false}],prompts:{c:{groupId:'off'}}})},
 './util.js':{isPresetGroupingEnabled:()=>true},
});
assert.equal(m.calculatePresetEffectivePromptTokenTotal(),null);
queue.lastEffectiveTokenCountSignature=m.getPresetEffectiveTokenCountSignature();
assert.equal(m.calculatePresetEffectivePromptTokenTotal(),12);
assert.equal(m.formatPresetEffectiveTokenHeaderText(12),'预设总Token: 12');
model='model-b';assert.equal(m.calculatePresetEffectivePromptTokenTotal(),null);
assert.match(m.formatPresetEffectiveTokenHeaderText(null),/计算中/);
const w=await load(require('path').join(__dirname,'../upstream/worldinfo/searchReplace.js'));
const regex=w.createWorldInfoSearchReplaceRegex('a.b',false);
assert.equal(w.replaceWorldInfoSearchReplaceValue('A.B a-b a.b',regex,'$&').value,'$& a-b $&');
console.log('PASS: effective preset tokens exclude disabled/group-disabled/context prompts; stale model counts pending; literal worldbook find/replace');
})().catch(e=>{console.error(e);process.exitCode=1;});

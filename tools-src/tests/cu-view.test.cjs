const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||path.resolve(__dirname,'../../index.js'),'utf8');
const code=source.slice(source.indexOf('    const MM_CU_VIEW_KEY='),source.indexOf('    function renderMian(main)'));
const stored=new Map(),legacy=new Map();const runtime={};
const ctx=vm.createContext({mmRuntime:runtime,hostWindow:{SillyTavern:{getContext:()=>({accountStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}})},localStorage:{getItem:k=>legacy.get(k)??null}}});
vm.runInContext(code+'\nglobalThis.api={get:mmSavedCuFocus,remember:mmRememberCuFocus};',ctx);
assert.equal(ctx.api.get(),'');ctx.api.remember({dataset:{mmFocus:'user'}});assert.equal(runtime.cuFocus,'user');assert.equal(ctx.api.get(),'user');delete runtime.cuFocus;assert.equal(ctx.api.get(),'user');
legacy.set('鲜虾鱼板面.cuView.v1','user');ctx.api.remember({dataset:{mmFocus:''}});assert.equal(ctx.api.get(),'','saved dual view must override stale fallback');ctx.api.remember({dataset:{mmFocus:'char'}});assert.equal(ctx.api.get(),'char');
console.log('PASS: U-only and C-only view persistence, reopen restoration, dual view clears old focus');
